"""AuraStay recommendation API.

The legacy/sample Random Forest uses synthetic data and the recommender adds
rule-based re-ranking; the preferred v2 Random Forest uses the Sri Lanka
attraction dataset. Booking-style boosts are rule-based unless taste-model
metadata reports ``learned_taste: true``. V2 also consumes real distance as a
model feature. The displayed relevance score is a ranking score, not a
calibrated probability. Hotel FAQ intents and HOTEL_FACTS remain a separate,
hand-written knowledge base.
"""

from flask import Flask, request, jsonify
from flask_cors import CORS
import pandas as pd
import joblib
import difflib
import json
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # lets app.py import local feature modules
from features_v2 import (
    FEATURES as V2_FEATURES, build_serving_feature_row, find_attraction, haversine_km,
)

app = Flask(__name__)
CORS(app)  # Allow cross-origin requests from mobile and web apps

# ---------------------------------------------------------------------------
# Configuration â€” paths to model and data files
# ---------------------------------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")

MODEL_PATH = os.path.join(DATA_DIR, "random_forest_model.joblib")
GUEST_DF_PATH = os.path.join(DATA_DIR, "guest_profiles.csv")
INTERACTION_DF_PATH = os.path.join(DATA_DIR, "training_interactions.csv")
PLACE_DF_PATH = os.path.join(DATA_DIR, "tourism_places.csv")
ACTIVITIES_DF_PATH = os.path.join(os.path.dirname(BASE_DIR), "Dataset", "sri_lanka_tourism_dataset", "02_activities.csv")
MODEL_META_PATH = os.path.join(DATA_DIR, "model_meta.json")
# Model trained by train_taste_model.py: it learns booking style and distance itself.
# When both files exist the API uses it. If training showed that it really learned booking style
# and distance, the hand-written boosts for those two things switch off.
TASTE_MODEL_PATH = os.path.join(DATA_DIR, "random_forest_taste.joblib")
TASTE_META_PATH = os.path.join(DATA_DIR, "taste_model_meta.json")
V2_MODEL_PATH = os.path.join(DATA_DIR, "recommender_v2.joblib")
V2_META_PATH = os.path.join(DATA_DIR, "model_meta_v2.json")
TOURISM_DATA_DIR = os.path.join(os.path.dirname(BASE_DIR), "Dataset", "sri_lanka_tourism_dataset")
ATTRACTIONS_V2_PATH = os.path.join(TOURISM_DATA_DIR, "01_attractions.csv")
INTERACTIONS_V2_PATH = os.path.join(TOURISM_DATA_DIR, "10_guest_interactions.csv")

# ---------------------------------------------------------------------------
# Global state â€” loaded once at startup
# ---------------------------------------------------------------------------
loaded_rf_model = None
place_df_loaded = None
final_df = None
X_train_columns = None
categorical_cols = None
taste_meta = None  # filled when the taste model is active
active_model = "unavailable"
v2_feature_columns = V2_FEATURES
v2_attractions = None
v2_training_interactions = None
v2_meta = None

# ---------------------------------------------------------------------------
# Hotel knowledge base â€” keep in sync with the apps:
#   room types/prices: AuraStay/app/booking.tsx (roomMultipliers, 10% tax)
#   default menu:      AuraStay/app/menu.tsx (DEFAULT_FOOD_ITEMS); staff add more in Menu Management
#   facility hours:    Admin_panel/src/pages/Facilities.js
# ---------------------------------------------------------------------------
HOTEL_FACTS = {
    "check_in": "2:00 PM",
    "check_out": "11:00 AM",
    "support_email": "support@aurastay.com",
    "room_types": [
        ("Standard", "1.0 Ã— the hotel's base nightly price"),
        ("Deluxe", "1.4 Ã— the base price"),
        ("Suite", "2.2 Ã— the base price"),
    ],
    "facilities": {
        "pool": ("Swimming Pool", "6:00 AM â€“ 10:00 PM", 50),
        "gym": ("Gym", "open 24/7", 30),
        "spa": ("Spa", "9:00 AM â€“ 9:00 PM", 20),
        "business": ("Business Center", "8:00 AM â€“ 8:00 PM", 15),
        "restaurant": ("Restaurant", "7:00 AM â€“ 11:00 PM", 100),
        "parking": ("Parking", "open 24/7", 200),
    },
    "menu": [
        ("Sri Lankan Rice & Curry Feast", 1600),
        ("Seafood Kottu Roti", 1850),
        ("Egg & Plain Hopper Set", 950),
        ("Fresh King Coconut (Thambili)", 450),
        ("Ceylon Black Tea & Curd Treacle", 750),
    ],
}


def _facility(key):
    name, hours, capacity = HOTEL_FACTS["facilities"][key]
    unit = "vehicles" if key == "parking" else "guests"
    return f"The {name} is {hours}" + ("." if "open" in hours else " daily.") + f" Capacity: {capacity} {unit}."


def _room_types():
    lines = "\n".join(f"â€¢ {name}: {price}" for name, price in HOTEL_FACTS["room_types"])
    return (
        "We offer three room types:\n" + lines + "\n"
        "Base prices differ by hotel, and 10% taxes are added at checkout. "
        "Open a hotel and tap Book Now to see exact prices and live availability."
    )


def _menu():
    items = "\n".join(f"â€¢ {name} â€” Rs. {price:,}" for name, price in HOTEL_FACTS["menu"])
    return (
        "Here are some favourites from our menu:\n" + items + "\n"
        "Open Food Menu in the app for the full, up-to-date menu with food type and allergens. "
        "A 10% service charge applies."
    )


def _facilities_all():
    lines = "\n".join(
        f"â€¢ {name}: {hours} (capacity {cap})" for name, hours, cap in HOTEL_FACTS["facilities"].values()
    )
    return "Our facilities and opening hours:\n" + lines


HELP_TEXT = (
    "I can help you with:\n"
    "â€¢ Rooms, prices & booking\n"
    "â€¢ Check-in / check-out times\n"
    "â€¢ Food menu, ordering & order status\n"
    "â€¢ Pool, gym, spa & other facility hours\n"
    "â€¢ Wi-Fi, housekeeping & maintenance requests\n"
    "â€¢ Places to visit â€” try 'recommend places in Kandy'"
)

# Each intent: phrases (matched as whole words after normalisation; longer
# phrases score higher), optional regex patterns (score 3), and a response.
# On a tie the intent listed first wins, so specific intents come first.
INTENTS = [
    {"name": "order_status", "patterns": [r"\b(where|status|track|tracking|how long|ready)\b.*\border\b", r"\border\b.*\b(status|ready|late|arrive|coming)\b", r"\bmy order\b"],
     "phrases": ["order status", "track order"],
     "response": "Let me check the status of your latest food orderâ€¦ You can also follow it live in Food Menu â†’ your order tracker."},
    {"name": "my_booking", "patterns": [r"\bmy (booking|reservation|stay|room pass)\b", r"\bbooking (status|reference|ref|details)\b"],
     "phrases": [],
     "response": "Let me look up your bookingâ€¦ Your booking reference, room number and QR room pass are also on your Home screen."},
    {"name": "maintenance_issue",
     "phrases": ["not working", "doesnt work", "broken", "leak", "leaking", "ac", "air conditioning", "aircon", "no hot water", "no water", "plumbing", "light", "lights", "power", "tv"],
     "response": "Sorry about that! Please open In-Stay Services â†’ Maintenance and raise a request (AC, TV & Wi-Fi, plumbing, lighting). "
                 "Our maintenance team is notified immediately â€” mark it Urgent if it can't wait."},
    {"name": "housekeeping_issue",
     "phrases": ["dirty", "not clean", "clean", "cleaning", "messy", "smell", "smells", "towel", "towels", "sheets", "linen", "pillow", "pillows", "blanket", "toiletries", "housekeeping"],
     "response": "Sorry about that! Please open In-Stay Services â†’ Housekeeping and request Room Cleaning, Fresh Towels & Linens or a Toiletries Restock. "
                 "Our housekeeping team will attend to it shortly."},
    {"name": "policy",
     "phrases": ["cancel", "cancellation", "refund", "policy", "policies", "pet", "pets", "dog", "dogs", "cat", "cats", "smoking", "smoke", "deposit"],
     "response": "I don't have the details of that policy. Please ask the Front Desk (In-Stay Services â†’ Front Desk) "
                 f"or email {HOTEL_FACTS['support_email']} and the team will confirm for your hotel."},
    {"name": "support",
     "phrases": ["manager", "complain", "complaint", "speak to", "talk to", "human", "real person", "staff", "front desk", "reception", "support", "emergency", "contact"],
     "response": f"Our Front Desk is available 24/7 â€” open In-Stay Services â†’ Front Desk, or email {HOTEL_FACTS['support_email']}. "
                 "For emergencies, call the Front Desk directly from your room phone."},
    {"name": "check_out", "phrases": ["check out", "late check out", "departure", "leave", "leaving"],
     "response": f"Check-out is at {HOTEL_FACTS['check_out']}. Need more time? Request a late check-out in In-Stay Services â†’ Front Desk â†’ "
                 "Late Check-out Request (subject to availability)."},
    {"name": "check_in", "phrases": ["check in", "early check in", "arrival", "arrive", "arriving"],
     "response": f"Check-in is from {HOTEL_FACTS['check_in']}. Show the QR room pass from your Home screen at reception for a quick digital check-in."},
    {"name": "wifi", "phrases": ["wifi", "internet", "network", "password", "online"],
     "response": "Complimentary high-speed Wi-Fi is available in all rooms and public areas. "
                 "For the network name and password, please ask the Front Desk. If it isn't working, raise a TV & Wi-Fi Help request in In-Stay Services."},
    {"name": "pool", "phrases": ["pool", "swimming", "swim"], "response": _facility("pool")},
    {"name": "gym", "phrases": ["gym", "fitness", "workout", "exercise"], "response": _facility("gym")},
    {"name": "spa", "phrases": ["spa", "massage", "wellness"], "response": _facility("spa")},
    {"name": "business_center", "phrases": ["business center", "business", "meeting room", "printer", "printing"], "response": _facility("business")},
    {"name": "parking", "phrases": ["parking", "car park", "park my car", "park"], "response": _facility("parking")},
    {"name": "restaurant_hours",
     "patterns": [r"\b(when|what time|hours|open|start|starts|served|serving)\b.*\b(breakfast|lunch|dinner)\b",
                  r"\b(breakfast|lunch|dinner)\b.*\b(time|hours|start|starts|served|serving|open)\b"],
     "phrases": ["restaurant", "dining room", "restaurant hours"], "response": _facility("restaurant")},
    {"name": "transport", "phrases": ["taxi", "cab", "tuk tuk", "airport", "transfer", "pickup", "pick up", "drop off", "transport", "driver"],
     "response": "Open In-Stay Services â†’ Transport to book an Airport Transfer or a City Taxi / Tuk-Tuk. The Front Desk will confirm your pickup time."},
    {"name": "wake_up", "phrases": ["wake up", "wake me", "wakeup", "alarm", "morning call"],
     "response": "Open In-Stay Services â†’ Front Desk â†’ Wake-Up Call and add the time in the notes. The Front Desk will call your room."},
    {"name": "facilities", "phrases": ["facilities", "facility", "amenities", "amenity"], "response": _facilities_all()},
    {"name": "room_service", "phrases": ["room service"],
     "response": "Room service is available 24/7. Order food from Food Menu (choose Room Delivery), "
                 "or request housekeeping items in In-Stay Services."},
    {"name": "food_order", "phrases": ["order", "deliver", "delivery", "to my room", "room delivery"],
     "response": "To order: open Food Menu â†’ pick a dish â†’ choose Room Delivery (or a restaurant table) â†’ enter your room number â†’ Confirm. "
                 "You can follow the order status live: received â†’ preparing â†’ ready â†’ delivered."},
    {"name": "food_menu", "phrases": ["menu", "food", "eat", "dish", "dishes", "vegetarian", "vegan", "halal", "cuisine", "hungry", "breakfast", "lunch", "dinner", "drinks"],
     "response": _menu()},
    {"name": "availability", "phrases": ["available", "availability", "vacancy", "vacant", "free room", "any rooms"],
     "response": "Room availability is checked live when you book: open a hotel, tap Book Now and pick your dates â€” "
                 "only rooms that are free for those dates are shown."},
    {"name": "rooms", "phrases": ["room types", "room type", "types of rooms", "rooms", "suite", "deluxe", "standard", "price", "prices", "cost", "how much", "rate", "rates"],
     "response": _room_types()},
    {"name": "booking", "phrases": ["book", "booking", "reserve", "reservation"],
     "response": "To book: open Browse Hotels â†’ choose a hotel â†’ tap Book Now â†’ pick your dates and room type (Standard, Deluxe or Suite). "
                 "Availability is checked live, and you'll get a booking reference and QR room pass."},
    {"name": "qr", "phrases": ["qr", "room key", "key", "key card", "digital key"],
     "response": "Your QR room pass is created when you book and is on your Home screen. Show it at reception and for hotel services."},
    {"name": "compare", "phrases": ["compare", "comparison"],
     "response": "Use Compare Hotels to see amenities, ratings and room prices side by side for hotels in the same destination."},
    {"name": "activity",
     "phrases": ["surfing", "surf", "whale watching", "coastal watching", "dolphin watching", "hiking", "hike", "trekking",
                 "snorkeling", "snorkelling", "scuba diving", "diving", "kayaking", "rafting", "zipline", "cycling",
                 "boat safari", "fishing", "activity near", "activities near"],
     "response": None},  # handled by the activity catalogue
    {"name": "recommendation",
     "phrases": ["recommend", "recommendation", "suggest", "places", "place to visit", "visit", "tourism", "things to do", "what to do",
                 "attractions", "sightseeing", "explore", "tour", "trip", "travel plan", "beach", "nature", "culture", "wildlife", "adventure", "activities"],
     "response": None},  # handled by the ML model
    {"name": "greeting", "phrases": ["hi", "hello", "hey", "good morning", "good afternoon", "good evening", "ayubowan"],
     "response": "Ayubowan! Hello and welcome to AuraStay ðŸ‘‹ How can I help you today?\n\n" + HELP_TEXT},
    {"name": "thanks", "phrases": ["thanks", "thank you", "thx", "thank"],
     "response": "You're welcome! Let me know if there's anything else I can help with."},
]

# City names make a recommendation more likely but never outrank a hotel intent
RECOMMENDATION_CITIES = ["ella", "galle", "kandy", "mirissa", "colombo", "nuwara eliya", "sigiriya", "yala", "arugam bay"]

_SPELLING = [
    (r"\bwi\s?fi\b", "wifi"),
    (r"\bcheck\s?in\b", "check in"),
    (r"\bcheck\s?out\b", "check out"),
    (r"\bcentre\b", "center"),
    (r"\bdoesn\s?t\b|\bdoes not\b|\bisn\s?t working\b", "doesnt work"),
    (r"\bair\s?con\b", "aircon"),
]

_VOCAB = sorted({w for intent in INTENTS for p in intent["phrases"] for w in p.split()} | {"check", "swimming"})
# Everyday words that must never be "corrected" into a keyword (room -> rooms)
_NO_FUZZ = {"room", "time", "times", "open", "opens", "when", "what", "where", "have", "there", "your", "with", "this",
            "that", "hotel", "hours", "night", "today", "want", "need", "please", "would", "could", "does", "next", "week"}


def normalize_message(message: str) -> str:
    """Lowercase, strip punctuation, unify spellings and fix close misspellings."""
    text = re.sub(r"[^a-z0-9&\s]", " ", message.lower().replace("-", " ").replace("'", ""))
    # Known variants first ("checkin" must not be fuzzed into "check"), and again after fuzzing ("chek in")
    for pattern, replacement in _SPELLING:
        text = re.sub(pattern, replacement, text)
    words = []
    for word in text.split():
        if len(word) >= 4 and word not in _VOCAB and word not in _NO_FUZZ:
            close = difflib.get_close_matches(word, _VOCAB, n=1, cutoff=0.8)
            word = close[0] if close else word
        words.append(word)
    text = " ".join(words)
    for pattern, replacement in _SPELLING:
        text = re.sub(pattern, replacement, text)
    return text

DEFAULT_GUEST_PROFILE = {
    "guest_id": "DEMO_GUEST",
    "age": 28,
    "gender": "Male",
    "nationality": "International",
    "trip_purpose": "Leisure",
    "travel_companion": "Solo",
    "preferred_activity": "Adventure",
    "secondary_interest": "Nature",
    "food_preference": "Local Food",
    "dietary_restriction": "Unknown",
    "preferred_budget": "Mid-range",
    "stay_duration": 5,
    "preferred_region": "Ella",
    "preferred_hotel_type": "Medium Range Hotel",
    "mobility_requirement": "Unknown",
    "past_visits": 1,
    "preferred_transport": "Tuk Tuk",
    "preferred_room_view": "Mountain",
    "travel_month": "March",
}


# The app and the training data use different words for the same thing.
# Without this the model silently ignores the guest's choice ("Hiking" and
# "Luxury" never appear in the training data).
ACTIVITY_ALIASES = {
    "adventure": "Adventure", "hiking": "Adventure", "trekking": "Adventure", "surfing": "Adventure",
    "beach": "Beach", "nature": "Nature", "culture": "Culture", "heritage": "Culture", "history": "Culture",
    "wildlife": "Wildlife", "safari": "Wildlife", "food": "Food",
    "relaxation": "Relaxation", "relax": "Relaxation",
}
BUDGET_ALIASES = {
    "budget": "Budget", "cheap": "Budget",
    "mid-range": "Mid-range", "midrange": "Mid-range", "mid range": "Mid-range", "medium": "Mid-range",
    "premium": "Premium", "luxury": "Premium",
}


def _lookup(table: dict, value, default):
    return table.get(str(value).strip().lower(), default)


# ---------------------------------------------------------------------------
# Booking style: does this guest book BEACH side, VILLAGE side or CITY hotels?
# The taste is read from the guest's past bookings and used to rank places.
# To teach the API a new town, add it to SETTING_BY_TOWN (lower case).
# ---------------------------------------------------------------------------
from taste_rules import (  # shared with train_taste_model.py, so training and serving agree
    SETTINGS, SETTING_LABEL, SETTING_BY_TOWN, ACTIVITY_SETTING, VIEW_TO_SETTING, SETTING_TO_VIEW,
    find_town as _find_town, place_setting,
)

# Words in a hotel name / address that give the setting away when the town is unknown
SETTING_WORDS = {
    "beach": ["beach", "beachfront", "seaside", "ocean", "bay", "coast", "coastal", "surf", "lagoon", "marina", "shore", "sea"],
    "village": ["village", "hill", "hills", "hillside", "mount", "mountain", "estate", "farm", "jungle", "forest", "valley",
                "countryside", "rural", "paddy"],
    "city": ["city", "downtown", "urban", "metropolitan", "capital"],
}
# A hotel can also carry its own label (admin panel field), which wins over everything else
SETTING_SYNONYMS = {
    "beach": "beach", "beachside": "beach", "beach side": "beach", "coastal": "beach", "seaside": "beach",
    "village": "village", "village side": "village", "countryside": "village", "rural": "village", "hill": "village", "mountain": "village",
    "city": "city", "urban": "city", "town": "city",
}
# What a taste means for the model's own "preferred_activity" input
SETTING_TO_ACTIVITY = {"beach": "Beach", "village": "Nature", "city": "Culture"}
# How hard the booking style pushes places up (times the share of that style, times the strength).
TASTE_BOOST = 0.25          # guest named no area: the booking style leads
TASTE_BOOST_IN_AREA = 0.05  # guest named an area (e.g. "places in Kandy"): that choice comes first,
                            # the booking style only orders the places


def booking_setting(booking: dict):
    """beach / village / city for one booking, or None when it cannot be told."""
    for key in ["setting", "hotelSetting", "hotel_setting", "settingType", "locationType"]:
        label = _lookup(SETTING_SYNONYMS, booking.get(key, ""), None)
        if label:
            return label

    place_text = " ".join(str(booking.get(k) or "") for k in ["hotelLocation", "location", "city", "hotelCity", "address"])
    name_text = str(booking.get("hotelName") or "")

    town = _find_town(place_text)
    if town:
        return SETTING_BY_TOWN[town]

    # Unknown town: look for giveaway words, but only when they agree
    text = f"{place_text} {name_text}".lower()
    hits = {s: sum(1 for w in words if re.search(rf"\b{w}\b", text)) for s, words in SETTING_WORDS.items()}
    best = max(hits.values())
    winners = [s for s, n in hits.items() if n == best]
    if best > 0 and len(winners) == 1:
        return winners[0]

    town = _find_town(name_text)  # e.g. "Kandy City Hotel" with no address
    return SETTING_BY_TOWN[town] if town else None


def taste_from_bookings(bookings):
    """Summarise what the guest's bookings say about their taste, or None when there is nothing to go on.

    Every booking that was not cancelled counts once. The result looks like
    {"based_on": 3, "shares": {"beach": 0.67, "village": 0.0, "city": 0.33}, "top": "beach", ...}.
    """
    if not isinstance(bookings, (list, tuple)):
        return None

    counts = {s: 0 for s in SETTINGS}
    cancelled = unknown = 0
    for b in bookings:
        if not isinstance(b, dict):
            continue
        if str(b.get("status", "")).strip().lower() in ("cancelled", "canceled"):
            cancelled += 1
            continue
        setting = booking_setting(b)
        if setting is None:
            unknown += 1
        else:
            counts[setting] += 1

    used = sum(counts.values())
    if used == 0:
        return None

    shares = {s: counts[s] / used for s in SETTINGS}
    ranked = sorted(SETTINGS, key=lambda s: shares[s], reverse=True)
    top = ranked[0] if shares[ranked[0]] > shares[ranked[1]] else None  # None = a tie, the guest is "mixed"
    parts = [f"{round(shares[s] * 100)}% {SETTING_LABEL[s]}" for s in ranked if shares[s] > 0]
    return {
        "based_on": used,
        "shares": {s: round(v, 2) for s, v in shares.items()},
        "top": top,
        # one booking says little, ten say a lot: 1 -> 0.50, 3 -> 0.75, 10 -> 0.91
        "strength": round(used / (used + 1), 2),
        "summary": f"Based on {used} booking{'s' if used != 1 else ''}: " + ", ".join(parts),
        "ignored": {"cancelled": cancelled, "unknown_location": unknown},
    }


# ---------------------------------------------------------------------------
# Where is the guest? The hotel of their current / next booking tells us, so
# places near that hotel are suggested first.
# ---------------------------------------------------------------------------
NEARBY_KM = 40     # "near the hotel" radius (straight line)
NEAR_BOOST = 0.20  # extra score for a place right at the hotel, fading to 0 at NEARBY_KM

# (latitude, longitude) of the town centres. A town that is missing here is still found
# when it appears as a place location in tourism_places.csv (average of those places).
TOWN_COORDS = {
    # beach / coast
    "negombo": (7.2083, 79.8358), "mirissa": (5.9483, 80.4589), "galle": (6.0329, 80.2168),
    "arugam bay": (6.8400, 81.8358), "bentota": (6.4210, 79.9950), "hikkaduwa": (6.1395, 80.1063),
    "unawatuna": (6.0100, 80.2500), "weligama": (5.9750, 80.4290), "tangalle": (6.0240, 80.7970),
    "matara": (5.9549, 80.5550), "trincomalee": (8.5874, 81.2152), "nilaveli": (8.6980, 81.1860),
    "pasikuda": (7.9232, 81.5614), "passikudah": (7.9232, 81.5614), "beruwala": (6.4788, 79.9828),
    "kalutara": (6.5854, 79.9607), "induruwa": (6.3200, 80.0000), "ahangama": (5.9733, 80.3633),
    "dickwella": (5.9667, 80.6833), "kalpitiya": (8.2333, 79.7667), "mount lavinia": (6.8387, 79.8636),
    # village / hills / nature
    "ella": (6.8667, 81.0466), "nuwara eliya": (6.9497, 80.7891), "haputale": (6.7667, 80.9500),
    "bandarawela": (6.8300, 80.9900), "hatton": (6.8917, 80.5953), "sigiriya": (7.9570, 80.7603),
    "dambulla": (7.8731, 80.6511), "habarana": (8.0400, 80.7500), "polonnaruwa": (7.9403, 81.0188),
    "yala": (6.3667, 81.5167), "tissamaharama": (6.2833, 81.2833), "udawalawe": (6.4333, 80.8833),
    "wilpattu": (8.4500, 80.0000), "kitulgala": (6.9886, 80.4165), "belihuloya": (6.7167, 80.7833),
    "sinharaja": (6.4000, 80.4000), "knuckles": (7.4000, 80.8000), "horton plains": (6.8028, 80.8003),
    "adams peak": (6.8096, 80.4994), "matale": (7.4675, 80.6234),
    # city
    "colombo": (6.9271, 79.8612), "kandy": (7.2906, 80.6337), "jaffna": (9.6615, 80.0255),
    "kurunegala": (7.4863, 80.3647), "anuradhapura": (8.3114, 80.4037), "ratnapura": (6.6828, 80.3992),
    "badulla": (6.9934, 81.0550),
}
# A booking only tells us where the guest is while it is current or still to come
CURRENT_STATUSES = ("checked_in", "checkedin", "checked in")
UPCOMING_STATUSES = ("confirmed", "upcoming", "booked")


def distance_km(lat1, lon1, lat2, lon2):
    """Straight-line distance in km between two map points (haversine)."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def _town_coords(town: str):
    if town in TOWN_COORDS:
        return TOWN_COORDS[town]
    if place_df_loaded is not None:
        rows = place_df_loaded[place_df_loaded["location"].astype(str).str.lower() == town]
        if len(rows):
            return float(rows["latitude"].mean()), float(rows["longitude"].mean())
    return None


def _find_stay_town(text: str):
    """Longest town name (from our table or the places file) found in the text."""
    towns = set(TOWN_COORDS)
    if place_df_loaded is not None:
        towns |= {str(t).strip().lower() for t in place_df_loaded["location"].dropna().unique()}
    text = text.lower()
    hits = [t for t in towns if t and re.search(rf"\b{re.escape(t)}\b", text)]
    return max(hits, key=len) if hits else None


def stay_location(bookings):
    """The town of the hotel where the guest is staying now, or will stay next. None when unknown.

    Cancelled and finished bookings are ignored: they do not say where the guest is.
    """
    if not isinstance(bookings, (list, tuple)):
        return None
    candidates = []
    for b in bookings:
        if not isinstance(b, dict):
            continue
        status = str(b.get("status", "")).strip().lower()
        if status not in CURRENT_STATUSES + UPCOMING_STATUSES:
            continue
        place_text = " ".join(str(b.get(k) or "") for k in ["hotelLocation", "location", "city", "hotelCity", "address"])
        town = _find_stay_town(place_text) or _find_stay_town(str(b.get("hotelName") or ""))
        coords = _town_coords(town) if town else None
        if not coords:
            continue
        check_in = b.get("checkIn")
        date = check_in[:10] if isinstance(check_in, str) else "9999"  # ISO dates sort in time order
        current = status in CURRENT_STATUSES
        candidates.append(((0 if current else 1, date), town, coords, b, current))
    if not candidates:
        return None
    _, town, (lat, lon), b, current = min(candidates, key=lambda c: c[0])  # staying now first, then the earliest upcoming
    return {"town": town.title(), "hotel": str(b.get("hotelName") or ""), "status": "staying now" if current else "upcoming",
            "lat": lat, "lon": lon, "nearby_km": NEARBY_KM}


def stay_summary(raw_profile):
    """The stay info the API sends back (no coordinates), or None."""
    stay = normalize_profile(raw_profile).get("_stay")
    return {k: stay[k] for k in ("town", "hotel", "status", "nearby_km")} if stay else None


def normalize_profile(raw_profile: dict) -> dict:
    """Normalize input profile dict mapping varied camelCase/PascalCase/snake_case keys."""
    p = dict(DEFAULT_GUEST_PROFILE)
    if not isinstance(raw_profile, dict):
        return p

    # Age
    for k in ["age", "Age", "guest_age", "guestAge"]:
        if k in raw_profile and raw_profile[k] is not None:
            try:
                p["age"] = int(raw_profile[k])
                break
            except Exception:
                pass

    # Gender
    for k in ["gender", "Gender"]:
        if k in raw_profile and raw_profile[k]:
            p["gender"] = str(raw_profile[k])
            break

    # Nationality
    for k in ["nationality", "Nationality", "country", "Country"]:
        if k in raw_profile and raw_profile[k]:
            p["nationality"] = str(raw_profile[k])
            break

    # Activity
    activity_given = False
    for k in ["preferred_activity", "preferredActivity", "Preferred_Activity", "activity", "Activity"]:
        if k in raw_profile and raw_profile[k]:
            p["preferred_activity"] = _lookup(ACTIVITY_ALIASES, raw_profile[k], str(raw_profile[k]))
            activity_given = True
            break

    # Budget
    for k in ["preferred_budget", "preferredBudget", "budget", "Budget"]:
        if k in raw_profile and raw_profile[k]:
            p["preferred_budget"] = _lookup(BUDGET_ALIASES, raw_profile[k], p["preferred_budget"])
            break

    # Region / Location
    # (the default region is only a value the model can read; it must not boost
    # places for a guest who never chose an area, so remember whether one was given)
    p["_region_given"] = False
    for k in ["preferred_region", "preferredRegion", "location", "Location", "city", "City", "destination"]:
        if k in raw_profile and raw_profile[k]:
            p["preferred_region"] = str(raw_profile[k])
            p["_region_given"] = True
            break

    # Trip purpose: the training data only knows Leisure / Business
    for k in ["trip_purpose", "tripPurpose"]:
        if k in raw_profile and raw_profile[k]:
            purpose = str(raw_profile[k]).strip().title()
            if purpose in ("Leisure", "Business"):
                p["trip_purpose"] = purpose
            break

    # Travel style (e.g. "Adventure", "Relaxation") is an interest, not a trip
    # purpose, so it goes into secondary_interest instead of trip_purpose
    for k in ["travel_style", "travelStyle", "Travel_Style"]:
        if k in raw_profile and raw_profile[k]:
            style = ACTIVITY_ALIASES.get(str(raw_profile[k]).strip().lower())
            if style and style != p["preferred_activity"]:
                p["secondary_interest"] = style
            break

    # Stay duration
    for k in ["stay_duration", "stayDuration", "length_of_stay", "Length_of_Stay", "nights"]:
        if k in raw_profile and raw_profile[k] is not None:
            try:
                p["stay_duration"] = int(raw_profile[k])
                break
            except Exception:
                pass

    # Booking style (beach / village / city) from the guest's past bookings.
    # Send them as "bookings": [{hotelName, hotelLocation, status, ...}, ...]
    p["_taste"] = taste_from_bookings(raw_profile.get("bookings"))
    explicit_activities = raw_profile.get("_explicit_activities_from_chat", [])
    p["_explicit_activities_from_chat"] = explicit_activities if isinstance(explicit_activities, list) else []
    p["_activity_from_taste"] = False
    taste = p["_taste"]
    if taste and taste["top"] and not activity_given:
        # The guest named no favourite activity, so let the booking style fill it in.
        # This is what the Random Forest sees as "preferred_activity".
        p["preferred_activity"] = SETTING_TO_ACTIVITY[taste["top"]]
        p["_activity_from_taste"] = True

    # Where the guest is staying (hotel of a current or upcoming booking) -> suggest places near it.
    # A city named in the chat ("places in Kandy") comes first, so the chat route marks it _area_from_chat.
    stay = None if raw_profile.get("_area_from_chat") else stay_location(raw_profile.get("bookings"))
    p["_stay"] = stay
    if stay:
        p["preferred_region"] = stay["town"]  # what the model reads
        p["_region_given"] = False            # the distance boost replaces the flat "preferred area" boost

    return p


def taste_summary(raw_profile):
    """The booking-style summary the API sends back, so the app can show "Because you like beach stays"."""
    return normalize_profile(raw_profile).get("_taste")


# ---------------------------------------------------------------------------
# Startup â€” load model and data
# ---------------------------------------------------------------------------
def load_resources():
    """Load the trained model and CSV data files into memory."""
    global loaded_rf_model, place_df_loaded, final_df
    global X_train_columns, categorical_cols, taste_meta

    global X_train_columns, categorical_cols, taste_meta, active_model
    global v2_feature_columns, v2_attractions, v2_training_interactions, v2_meta

    print("Loading resources...")

    try:
        taste_meta = None
        active_model = "unavailable"
        v2_meta = None
        if os.path.exists(V2_MODEL_PATH):
            try:
                bundle = joblib.load(V2_MODEL_PATH)
                if not isinstance(bundle, dict) or "model" not in bundle or "features" not in bundle:
                    raise ValueError("v2 model artifact must contain model and features")
                if not os.path.exists(ATTRACTIONS_V2_PATH) or not os.path.exists(INTERACTIONS_V2_PATH):
                    raise FileNotFoundError("v2 attraction and interaction data are required for serving")
                loaded_rf_model = bundle["model"]
                v2_feature_columns = list(bundle["features"])
                v2_attractions = pd.read_csv(ATTRACTIONS_V2_PATH)
                v2_training_interactions = pd.read_csv(INTERACTIONS_V2_PATH)
                try:
                    with open(V2_META_PATH, encoding="utf-8") as f:
                        v2_meta = json.load(f)
                except (OSError, ValueError):
                    v2_meta = None
                active_model = "v2"
                print("  [OK] V2 model loaded with shared attraction features.")
            except Exception as e:
                active_model = "unavailable"
                print(f"  [WARN] Could not load the v2 model ({e}); checking fallback models.")

        if active_model == "unavailable" and os.path.exists(TASTE_MODEL_PATH) and os.path.exists(TASTE_META_PATH):
            try:
                loaded_rf_model = joblib.load(TASTE_MODEL_PATH)
                with open(TASTE_META_PATH, encoding="utf-8") as f:
                    taste_meta = json.load(f)
                active_model = "taste"
                print("  [OK] Taste model loaded.")
            except Exception as e:
                taste_meta = None
                print(f"  [WARN] Could not load the taste model ({e}); checking legacy model.")
        if active_model == "unavailable":
            loaded_rf_model = joblib.load(MODEL_PATH)
            active_model = "legacy"
            print("  [OK] Legacy model loaded.")
        guest_df = pd.read_csv(GUEST_DF_PATH)
        interaction_df = pd.read_csv(INTERACTION_DF_PATH)
        place_df_loaded = pd.read_csv(PLACE_DF_PATH)
        print("  [OK] DataFrames loaded successfully.")

        merged_df = pd.merge(
            interaction_df, guest_df,
            on="guest_id", how="left",
            suffixes=("_interaction", "_guest"),
        )
        final_df = pd.merge(
            merged_df, place_df_loaded,
            on="place_id", how="left",
            suffixes=("_merged", "_place"),
        )

        final_df["dietary_restriction"] = final_df["dietary_restriction"].fillna("Unknown")
        final_df["mobility_requirement"] = final_df["mobility_requirement"].fillna("Unknown")

        categorical_cols = final_df.select_dtypes(include="object").columns.tolist()
        categorical_cols = [
            col for col in categorical_cols
            if col not in ["interaction_id", "guest_id", "place_id"]
        ]

        if hasattr(loaded_rf_model, "feature_names_in_"):
            X_train_columns = loaded_rf_model.feature_names_in_.tolist()
        else:
            final_df_encoded = pd.get_dummies(final_df, columns=categorical_cols, drop_first=True)
            X_train_columns = final_df_encoded.drop(
                columns=["interaction_id", "guest_id", "place_id", "recommended"]
            ).columns.tolist()

        print("  [OK] Preprocessing complete. API is ready.")

    except Exception as e:
        print(f"  [ERROR] Error loading resources: {e}")


# ---------------------------------------------------------------------------
# Core ML function â€” generate recommendations
# ---------------------------------------------------------------------------
def get_guest_recommendations(
    new_guest_profile: dict,
    num_recommendations: int = 5,
) -> pd.DataFrame:
    """
    Generate tourism place recommendations for a guest profile.
    Uses Random Forest scoring calibrated with explicit guest preference boosts.
    """
    profile = normalize_profile(new_guest_profile)
    predict_rows = []
    taste = profile.get("_taste")
    stay = profile.get("_stay")
    # The taste model has taste_match / distance_km as inputs, so we always feed them to it.
    # Only when training showed that it really learned them (learned_taste) do the hand-written boosts switch off.
    uses_taste_inputs = active_model == "taste"
    trained = uses_taste_inputs and bool(taste_meta and taste_meta.get("learned_taste"))

    # Distance is measured from the hotel where the guest stays, or else from the area they asked about
    anchor = None
    if active_model in {"taste", "v2"}:
        if stay:
            anchor = (stay["lat"], stay["lon"])
        elif profile.get("_region_given"):
            area = _find_stay_town(str(profile["preferred_region"]))
            anchor = _town_coords(area) if area else None

    for idx, place_row in place_df_loaded.iterrows():
        row = {}

        # IDs
        row["interaction_id"] = f"I_NEW_{idx:04d}"
        row["guest_id"] = profile["guest_id"]
        row["place_id"] = place_row["place_id"]

        # Guest profile fields
        row["age"] = profile["age"]
        row["gender"] = profile["gender"]
        row["secondary_interest"] = profile["secondary_interest"]
        row["food_preference"] = profile["food_preference"]
        row["dietary_restriction"] = profile["dietary_restriction"]
        row["stay_duration"] = profile["stay_duration"]
        row["preferred_region"] = profile["preferred_region"]
        row["preferred_hotel_type"] = profile["preferred_hotel_type"]
        row["mobility_requirement"] = profile["mobility_requirement"]
        row["past_visits"] = profile["past_visits"]
        row["preferred_transport"] = profile["preferred_transport"]
        row["preferred_room_view"] = profile["preferred_room_view"]
        row["travel_month"] = profile["travel_month"]

        # Interaction duplicates
        row["guest_age"] = profile["age"]
        row["nationality_interaction"] = profile["nationality"]
        row["trip_purpose_interaction"] = profile["trip_purpose"]
        row["travel_companion_interaction"] = profile["travel_companion"]
        row["preferred_activity_interaction"] = profile["preferred_activity"]
        row["budget_merged"] = profile["preferred_budget"]

        row["nationality_guest"] = profile["nationality"]
        row["trip_purpose_guest"] = profile["trip_purpose"]
        row["travel_companion_guest"] = profile["travel_companion"]
        row["preferred_activity_guest"] = profile["preferred_activity"]
        row["preferred_budget"] = profile["preferred_budget"]

        # Place fields
        row["place_name"] = place_row["place_name"]
        row["location"] = place_row["location"]
        row["activity"] = place_row["activity"]
        row["place_activity"] = place_row["activity"]
        row["latitude"] = place_row["latitude"]
        row["longitude"] = place_row["longitude"]
        row["budget_place"] = place_row["budget"]
        row["rating_place"] = place_row["rating"]

        # What the trained taste model reads: how well this place fits the guest's booking style,
        # and how far it is from the hotel where they stay
        if uses_taste_inputs:
            setting = place_setting(place_row["location"], place_row["activity"])
            if taste:
                row["taste_match"] = float(taste["shares"].get(setting, 0.0)) if setting else 0.0
                if taste["top"]:
                    row["preferred_room_view"] = SETTING_TO_VIEW[taste["top"]]
            else:  # no bookings: read it from the profile's room view, the way the training data does
                row["taste_match"] = 1.0 if setting and VIEW_TO_SETTING.get(profile["preferred_room_view"]) == setting else 0.0

        # Averages for interactions (distance is real when we know the hotel and the model can use it)
        row["distance_km"] = final_df["distance_km"].mean()
        if anchor and pd.notna(place_row["latitude"]) and pd.notna(place_row["longitude"]):
            row["distance_km"] = distance_km(anchor[0], anchor[1], float(place_row["latitude"]), float(place_row["longitude"]))
        row["weather"] = final_df["weather"].mode()[0]
        row["rating_merged"] = final_df["rating_merged"].mean()
        row["popularity_score"] = final_df["popularity_score"].mean()
        row["guest_rating_after_visit"] = int(
            final_df["guest_rating_after_visit"].mean().round()
        )

        predict_rows.append(row)

    predict_df = pd.DataFrame(predict_rows)
    expected_cols = [c for c in final_df.columns if c != "recommended"]
    predict_df = predict_df[expected_cols + (["taste_match"] if uses_taste_inputs else [])]

    if active_model == "v2":
        feature_rows = []
        interaction = v2_training_interactions
        default_weather = interaction["weather"].mode().iloc[0]
        default_season = interaction["season"].mode().iloc[0]
        fallback_distance = float(interaction["distance_km"].median())
        hotel_location = (stay["town"] if stay else
                          str(profile.get("preferred_region", "")) if profile.get("_region_given") else "")
        for _, place in place_df_loaded.iterrows():
            attraction = find_attraction(place, v2_attractions)
            travel_distance = fallback_distance
            if anchor and pd.notna(attraction.get("latitude")) and pd.notna(attraction.get("longitude")):
                travel_distance = haversine_km(anchor[0], anchor[1], attraction["latitude"], attraction["longitude"])
            feature_rows.append(build_serving_feature_row(
                profile, attraction, hotel_location=hotel_location, distance_km=travel_distance,
                weather=default_weather, season=default_season,
            ))
        X_predict = pd.DataFrame(feature_rows, columns=v2_feature_columns)
        probabilities = loaded_rf_model.predict_proba(X_predict)[:, 1]
    else:
        predict_df_encoded = pd.get_dummies(predict_df, columns=categorical_cols)
        X_predict = predict_df_encoded.reindex(columns=X_train_columns, fill_value=0)
        probabilities = loaded_rf_model.predict_proba(X_predict)[:, 1]

    # Preference-based calibration boost
    boosted_probs = []
    raw_model_scores = []
    boost_chat_activities = []
    boost_profile_activities = []
    boost_regions = []
    boost_tastes = []
    boost_nears = []
    ranking_scores = []
    reasons = []
    pref_act = str(profile.get("preferred_activity", "")).lower()
    pref_reg = str(profile.get("preferred_region", "")).lower()

    for i, p in enumerate(probabilities):
        score = p
        boost_chat_activity = 0.0
        boost_profile_activity = 0.0
        boost_region = 0.0
        boost_taste = 0.0
        boost_near = 0.0
        reason_parts = []
        place_act = str(predict_df.iloc[i]["activity"]).lower()
        place_loc = str(predict_df.iloc[i]["location"]).lower()

        # Near the hotel the guest booked: closer = bigger boost, and nearby places are listed first
        near = False
        if stay:
            lat, lon = predict_df.iloc[i]["latitude"], predict_df.iloc[i]["longitude"]
            if pd.notna(lat) and pd.notna(lon):
                d = distance_km(stay["lat"], stay["lon"], float(lat), float(lon))
                if d <= NEARBY_KM:
                    explicit_activities = profile.get("_explicit_activities_from_chat", [])
                    near = not trained and not explicit_activities
                    if not trained and not explicit_activities:
                        boost_near = NEAR_BOOST * (1 - d / NEARBY_KM)  # the trained model reads distance_km itself
                        score += boost_near
                    reason_parts.append(f"In {stay['town']}, where you're staying" if d <= 5
                                        else f"{round(d)} km from your hotel in {stay['town']}")

        # When the activity came from the booking style it is counted once, in the taste boost below
        explicit_activities = [str(activity).lower() for activity in profile.get("_explicit_activities_from_chat", [])]
        explicit_match = any(activity in place_act or place_act in activity for activity in explicit_activities)
        if explicit_match:
            boost_chat_activity = 0.50
            score += boost_chat_activity
            reason_parts.append(f"Matches your requested '{predict_df.iloc[i]['activity']}' activity")
        elif pref_act and not profile.get("_activity_from_taste") and (pref_act in place_act or place_act in pref_act):
            boost_profile_activity = 0.15
            score += boost_profile_activity
            reason_parts.append(f"Matches your '{profile['preferred_activity']}' preference")
        if pref_reg and profile.get("_region_given") and (pref_reg in place_loc or place_loc in pref_reg):
            boost_region = 0.12
            score += boost_region
            reason_parts.append(f"Located in your preferred area ({predict_df.iloc[i]['location']})")

        # Booking style: a guest who books 2 beach stays out of 3 gets beach places pushed up
        # in proportion (2/3), a little less when there are only a few bookings to go on.
        if taste and not explicit_activities:
            setting = place_setting(place_loc, place_act)
            share = taste["shares"].get(setting, 0) if setting else 0
            if share > 0:
                if not trained:  # the trained model reads taste_match itself
                    boost = TASTE_BOOST_IN_AREA if profile.get("_region_given") else TASTE_BOOST
                    boost_taste = boost * share * taste["strength"]
                    score += boost_taste
                reason_parts.append(f"Fits your booking style ({round(share * 100)}% of your stays are {SETTING_LABEL[setting]})")

        # before the clamp, so small boosts still change the order; +1 puts places near the hotel first
        total_rule_boost = (boost_chat_activity + boost_profile_activity + boost_region + boost_taste + boost_near)
        if not explicit_match and total_rule_boost > 0.30:
            scale = 0.30 / total_rule_boost
            boost_chat_activity *= scale
            boost_profile_activity *= scale
            boost_region *= scale
            boost_taste *= scale
            boost_near *= scale
        score = float(p) + boost_chat_activity + boost_profile_activity + boost_region + boost_taste + boost_near
        ranking_scores.append(score)
        boosted_probs.append(min(0.99, max(0.40, score)))
        raw_model_scores.append(float(p))
        boost_chat_activities.append(boost_chat_activity)
        boost_profile_activities.append(boost_profile_activity)
        boost_regions.append(boost_region)
        boost_tastes.append(boost_taste)
        boost_nears.append(boost_near)
        reasons.append(" â€¢ ".join(reason_parts) if reason_parts else "Top rated general attraction")

    predict_df["raw_model_score"] = raw_model_scores
    predict_df["boost_chat_activity"] = boost_chat_activities
    predict_df["boost_profile_activity"] = boost_profile_activities
    predict_df["boost_region"] = boost_regions
    predict_df["boost_taste"] = boost_tastes
    predict_df["boost_near"] = boost_nears
    predict_df["relevance_score"] = boosted_probs
    predict_df["recommendation_probability"] = boosted_probs  # deprecated alias; remove after one app release
    predict_df["match_reason"] = reasons
    predict_df["_ranking_score"] = ranking_scores

    top = predict_df.sort_values(
        by="_ranking_score", ascending=False, kind="stable"
    ).head(num_recommendations)

    return top[[
        "place_name", "location", "activity", "raw_model_score", "boost_chat_activity",
        "boost_profile_activity", "boost_region", "boost_taste", "boost_near",
        "relevance_score", "recommendation_probability", "match_reason",
    ]]


def explain_recommendations(profile: dict, num_recommendations: int = 5) -> pd.DataFrame:
    """Return ranked recommendations with raw scores and each rule contribution."""
    return get_guest_recommendations(profile, num_recommendations)


SMALL_TALK = {"greeting", "thanks"}


def detect_intent(message: str):
    """Return the best-matching intent dict, or None when nothing matches.

    Greetings and thanks only win when nothing else matches, so
    "Hello, what time is check-in?" answers the question.
    """
    text = normalize_message(message)
    best, best_score = None, 0.0
    best_talk, best_talk_score = None, 0.0
    for intent in INTENTS:
        score = sum(3 for p in intent.get("patterns", []) if re.search(p, text))
        score += sum(len(p.split()) for p in intent["phrases"] if re.search(rf"\b{re.escape(p)}\b", text))
        if intent["name"] == "recommendation":
            score += sum(0.5 for c in RECOMMENDATION_CITIES if re.search(rf"\b{c}\b", text))
        if intent["name"] in SMALL_TALK:
            if score > best_talk_score:
                best_talk, best_talk_score = intent, score
        elif score > best_score:
            best, best_score = intent, score
    return best or best_talk


ACTIVITY_TERM_MAP = {
    "coastal watching": "whale watching", "whale watching": "whale watching", "whale": "whale watching",
    "dolphin watching": "dolphin watching", "dolphin": "dolphin watching",
    "surfing": "surfing", "surf": "surfing", "hiking": "hiking", "hike": "hiking", "trekking": "hiking",
    "snorkeling": "snorkeling", "snorkelling": "snorkeling", "scuba diving": "scuba diving", "diving": "scuba diving",
    "kayaking": "kayaking", "rafting": "rafting", "zipline": "zipline", "cycling": "cycling",
    "boat safari": "boat safari", "fishing": "fishing",
}


def supplement_activity_places(exact_matches, requested_activities, requested_city=None, limit=5):
    """Pad a short demo-place activity list with matching real tourism catalogue entries."""
    results = exact_matches.copy()
    if len(results) >= limit:
        results = results.head(limit).copy()
        results["match_type"] = "exact_match"
        return results, False

    canonical = [str(name).lower() for name in requested_activities]
    equivalences = {
        "beach": ["beach", "surf", "snorkel", "coast", "water sports"],
        "hiking": ["hiking", "hike", "trek", "climb"],
        "wildlife": ["wildlife", "whale", "dolphin", "safari", "bird"],
        "culture": ["culture", "heritage", "history", "temple", "religion"],
        "nature": ["nature", "garden", "waterfall", "viewpoint", "walking"],
    }
    terms = set(canonical)
    for name in canonical:
        terms.update(equivalences.get(name, []))
    city = str(requested_city or "").lower()
    seen = set(results.get("place_name", pd.Series(dtype=str)).astype(str).str.lower())
    extras = []

    def city_matches(*values):
        return not city or any(city in str(value).lower() for value in values if pd.notna(value))

    attractions_path = ATTRACTIONS_V2_PATH
    if os.path.exists(attractions_path):
        attractions = pd.read_csv(attractions_path)
        for row in attractions.itertuples(index=False):
            name = str(row.attraction_name)
            tags = str(row.preferred_activity_tags).lower()
            if not city_matches(row.location, row.district, row.province):
                continue
            matched = [term for term in terms if term in tags]
            if not matched or name.lower() in seen:
                continue
            rating = float(getattr(row, "average_rating", 0) or 0)
            extras.append({
                "place_name": name, "location": str(row.location), "activity": canonical[0].title(),
                "relevance_score": rating / 5.0,
                "recommendation_probability": rating / 5.0,
                "match_reason": f"Exact activity tag from the attractions catalogue ({', '.join(matched)}).",
                "match_type": "catalogue_exact_match",
                "_source_rank": 0, "_rating": rating,
            })
            seen.add(name.lower())

    if os.path.exists(ACTIVITIES_DF_PATH):
        activities = pd.read_csv(ACTIVITIES_DF_PATH)
        for row in activities.itertuples(index=False):
            name = str(row.activity_name)
            category = str(row.activity_category)
            if not city_matches(row.location):
                continue
            searchable = f"{name} {category}".lower()
            matched = [term for term in terms if term in searchable]
            if not matched or name.lower() in seen:
                continue
            rating = float(getattr(row, "rating", 0) or 0)
            exact = any(term in name.lower() for term in canonical)
            extras.append({
                "place_name": name, "location": str(row.location), "activity": canonical[0].title(),
                "relevance_score": rating / 5.0,
                "recommendation_probability": rating / 5.0,
                "match_reason": "Exact activity from the activity catalogue." if exact else
                                "Related option from the activity catalogue.",
                "match_type": "catalogue_exact_match" if exact else "catalogue_related",
                "_source_rank": 0 if exact else 1, "_rating": rating,
            })
            seen.add(name.lower())

    if not results.empty:
        results = results.copy()
        results["match_type"] = "exact_match"
    if extras:
        extra_df = pd.DataFrame(extras).sort_values(
            ["_source_rank", "_rating"], ascending=[True, False], kind="stable"
        ).drop(columns=["_source_rank", "_rating"])
        results = pd.concat([results, extra_df], ignore_index=True, sort=False)
    return results.head(limit), len(extras) > 0


def get_activity_recommendations(message, bookings=None):
    """Find matching activities, scoped to a named town or the guest's current stay."""
    activities = pd.read_csv(ACTIVITIES_DF_PATH)
    text = normalize_message(message)
    matched_term = next(
        ((term, result) for term, result in sorted(ACTIVITY_TERM_MAP.items(), key=lambda item: len(item[0]), reverse=True)
         if re.search(rf"\b{re.escape(term)}\b", text)),
        None,
    )
    locations = sorted(activities["location"].dropna().astype(str).unique(), key=len, reverse=True)
    location = next((town for town in locations if re.search(rf"\b{re.escape(town.lower())}\b", text)), None)
    stay = None if location else stay_location(bookings)
    if matched_term:
        selected = activities[activities["activity_name"].astype(str).str.lower() == matched_term[1]]
    else:
        selected = activities
    if location:
        selected = selected[selected["location"].astype(str).str.lower() == location.lower()]
    elif stay:
        # Activity questions used to ignore the guest's booking and return options
        # from anywhere in Sri Lanka. Keep suggestions within the same nearby radius
        # used by the recommendation path when activity coordinates are available.
        if {"latitude", "longitude"}.issubset(selected.columns):
            selected = selected.copy()
            selected["_distance_km"] = selected.apply(
                lambda row: distance_km(stay["lat"], stay["lon"], float(row["latitude"]), float(row["longitude"]))
                if pd.notna(row["latitude"]) and pd.notna(row["longitude"]) else math.inf,
                axis=1,
            )
            selected = selected[selected["_distance_km"] <= stay["nearby_km"]].sort_values(
                by=["_distance_km", "rating"], ascending=[True, False], kind="stable"
            )
        else:
            selected = selected[selected["location"].astype(str).str.lower() == stay["town"].lower()]
        location = stay["town"]

    results = selected[["activity_id", "activity_name", "location", "activity_category", "rating",
                        "estimated_cost_lkr", "duration_hours", "best_season"]].head(12)
    items = [
        {
            "activity_id": str(row.activity_id),
            "activity_name": str(row.activity_name),
            "location": str(row.location),
            "activity_category": str(row.activity_category),
            "rating": float(row.rating),
            "estimated_cost_lkr": int(row.estimated_cost_lkr),
            "duration_hours": float(row.duration_hours),
            "best_season": str(row.best_season),
        }
        for row in results.itertuples(index=False)
    ]
    if items:
        label = items[0]["activity_name"]
        scope = f" near {location}" if stay and location == stay["town"] else (f" in {location}" if location else " around Sri Lanka")
        response = f"Here are {label.lower()} options{scope}:\n\n"
        response += "\n".join(
            f"{i}. {item['activity_name']} - {item['location']} | {float(item['rating']):.1f}/5 | "
            f"Rs. {int(item['estimated_cost_lkr']):,} | {item['duration_hours']} hours"
            for i, item in enumerate(items, 1)
        )
    elif location and matched_term:
        response = f"I couldn't find {matched_term[1]} activities in {location}. Try asking for options elsewhere in Sri Lanka."
    else:
        response = "I couldn't find matching activities in the activity catalogue."
    return response, items


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
def read_model_meta():
    """Training info written by train_model.py (last trained date, examples, outcome)."""
    try:
        with open(MODEL_META_PATH, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


@app.route("/", methods=["GET"])
def health_check():
    return jsonify({
        "status": "AuraStay ML API is online",
        "active_model": active_model,
        "model_loaded": loaded_rf_model is not None,
        "data_loaded": place_df_loaded is not None,
        "taste_model": taste_meta,  # null while the old model is in use
        "training": read_model_meta(),
        "v2_training": v2_meta,
    }), 200


@app.route("/recommend", methods=["POST"])
def recommend():
    if loaded_rf_model is None or place_df_loaded is None:
        return jsonify({
            "error": "Model or data not loaded."
        }), 503

    try:
        guest_profile = request.get_json() or {}
        recommendations = get_guest_recommendations(
            new_guest_profile=guest_profile,
            num_recommendations=5,
        )

        debug = request.args.get("debug", "").lower() in {"1", "true", "yes"}
        if not debug:
            recommendations = recommendations.drop(columns=[
                "raw_model_score", "boost_chat_activity", "boost_profile_activity",
                "boost_region", "boost_taste", "boost_near",
            ], errors="ignore")
        return jsonify({
            "recommendations": recommendations.to_dict(orient="records"),
            "taste": taste_summary(guest_profile),  # null when no usable bookings were sent
            "stay": stay_summary(guest_profile),    # null when no current / upcoming booking with a known town
        }), 200

    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route("/chat", methods=["POST"])
def chat():
    data = request.get_json() or {}
    message = data.get("message", "")
    intent = detect_intent(message)
    intent_name = intent["name"] if intent else "help"

    if intent_name == "activity":
        try:
            response_text, activities = get_activity_recommendations(message, data.get("bookings"))
            return jsonify({
                "response": response_text,
                "recommendations": None,
                "activities": activities,
                "taste": None,
                "stay": None,
                "intent": intent_name,
            }), 200
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if intent_name == "recommendation":
        if loaded_rf_model is None:
            # Say so instead of silently answering something else
            return jsonify({
                "response": "Sorry, the recommendation engine is offline right now. Please try again later.",
                "recommendations": None,
                "activities": None,
                "taste": None,
                "stay": None,
                "intent": intent_name,
            }), 200
        try:
            # Work on a copy: editing DEFAULT_GUEST_PROFILE itself would change
            # the destination for every guest who chats after this one
            # (an empty dict gives the same defaults, and lets the booking style fill in the activity)
            raw_profile = data.get("guest_profile")
            guest_profile = dict(raw_profile) if isinstance(raw_profile, dict) else {}
            # The app can send the guest's bookings next to the message or inside guest_profile
            if "bookings" not in guest_profile and "bookings" in data:
                guest_profile["bookings"] = data["bookings"]

            # A preference stated in this message takes priority over booking history and hotel proximity.
            normalized_query = normalize_message(message)
            requested_activities = []
            for phrase, activity in sorted(ACTIVITY_ALIASES.items(), key=lambda item: len(item[0]), reverse=True):
                if re.search(rf"\b{re.escape(phrase)}\b", normalized_query) and activity not in requested_activities:
                    requested_activities.append(activity)
            if requested_activities:
                guest_profile["preferred_activity"] = requested_activities[0]
                guest_profile["_explicit_activities_from_chat"] = requested_activities

            # Extract destination mentioned in chat message if any
            lower_msg = message.lower()
            requested_city = None
            for city in RECOMMENDATION_CITIES:
                if re.search(rf"\b{re.escape(city)}\b", lower_msg):  # whole word: "umbrella" is not "ella"
                    if isinstance(guest_profile, dict):
                        guest_profile["preferred_region"] = city.title()
                        guest_profile["_area_from_chat"] = True  # the guest named a city: it beats "near my hotel"
                    requested_city = city
                    break

            recommendations = get_guest_recommendations(
                new_guest_profile=guest_profile,
                num_recommendations=len(place_df_loaded) if (requested_city or requested_activities) else 5,
            )
            if requested_city:
                in_requested_area = recommendations[
                    recommendations["location"].astype(str).str.lower().str.contains(requested_city, regex=False)
                ]
                if not in_requested_area.empty:
                    # When the guest names a town, answer with places from that town only.
                    recommendations = in_requested_area
            if requested_activities:
                requested_activity_names = {activity.lower() for activity in requested_activities}
                matching_activities = recommendations[
                    recommendations["activity"].astype(str).str.lower().apply(
                        lambda activity: any(name in activity or activity in name for name in requested_activity_names)
                    )
                ]
                recommendations, catalogue_supplemented = supplement_activity_places(
                    matching_activities, requested_activities, requested_city=requested_city, limit=5
                )
                if catalogue_supplemented:
                    # The returned rows label exact demo matches and catalogue additions separately.
                    pass

            debug = request.args.get("debug", "").lower() in {"1", "true", "yes"} or bool(data.get("debug"))
            if not debug:
                recommendations = recommendations.drop(columns=[
                    "raw_model_score", "boost_chat_activity", "boost_profile_activity",
                    "boost_region", "boost_taste", "boost_near",
                ], errors="ignore")
            recs_list = recommendations.to_dict(orient="records")

            taste = taste_summary(guest_profile)
            stay = stay_summary(guest_profile)
            if requested_activities:
                requested_label = " and ".join(activity.lower() for activity in requested_activities)
                header = f"\U0001f31f Here are places matching your {requested_label} request:"
            else:
                header = "\U0001f31f Here are my personalized recommendations based on your preferences:"
                if taste:
                    header = f"\U0001f31f Here are places picked for your taste. {taste['summary']}."
            if stay:
                if requested_activities:
                    header += f"\n\U0001f4cd I prioritized your requested activities over proximity to your hotel in {stay['town']}."
                else:
                    header += (f"\n\U0001f4cd You're staying in {stay['town']}, so places near your hotel come first."
                               if stay["status"] == "staying now"
                               else f"\n\U0001f4cd You have a booking in {stay['town']}, so places near your hotel come first.")
            response_text = header + "\n\n"
            if requested_activities and any(rec.get("match_type", "") != "exact_match" for rec in recs_list):
                response_text += "Exact matches from the demo list appear first; additional suggestions come from the tourism catalogues.\n\n"
            for i, rec in enumerate(recs_list, 1):
                prob = int(rec["relevance_score"] * 100)
                match_type = rec.get("match_type", "exact_match")
                exact_label = "Exact match" if match_type in {"exact_match", "catalogue_exact_match"} else "Related suggestion"
                response_text += (
                    f"{i}. {rec['place_name']} ({rec['location']})\n"
                    f"   Activity: {rec['activity']} â€¢ Relevance: {prob}%\n"
                    f"   {exact_label}: {rec['match_reason']}\n\n"
                )
            response_text += "Would you like more details on any of these spots?"

            return jsonify({
                "response": response_text,
                "recommendations": recs_list,
                "activities": None,
                "taste": taste,
                "stay": stay,
                "intent": intent_name,
            }), 200
        except Exception as e:
            return jsonify({"error": str(e)}), 500

    if intent is None:
        text = normalize_message(message)
        response = (
            "Sorry, I can't help with that one. " + HELP_TEXT if text else "How can I help you?\n\n" + HELP_TEXT
        )
    else:
        response = intent["response"]

    return jsonify({
        "response": response,
        "recommendations": None,
        "activities": None,
        "taste": None,
        "stay": None,
        "intent": intent_name,
    }), 200


# Load at import time so the model is also available under gunicorn
# (`gunicorn app:app` never runs the __main__ block below)
load_resources()

if __name__ == "__main__":
    print("Starting AuraStay ML API on http://localhost:5000")
    host = os.getenv("FLASK_HOST", "0.0.0.0")
    port = int(os.getenv("FLASK_PORT", "5000"))
    debug = os.getenv("FLASK_DEBUG", "0").strip().lower() in {"1", "true", "yes", "on"}
    app.run(host=host, port=port, debug=debug)
