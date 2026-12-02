"""
Booking-style vocabulary shared by app.py (serving) and train_taste_model.py (training).

Keeping it in one file means the model is trained and used with the SAME meaning of
"beach", "village" and "city". To teach it a new town, add it to SETTING_BY_TOWN
(lower case) and train again.
"""
import re

SETTINGS = ("beach", "village", "city")
SETTING_LABEL = {"beach": "beachside", "village": "village / countryside", "city": "city"}

SETTING_BY_TOWN = {
    # beach / coast
    "negombo": "beach", "mirissa": "beach", "galle": "beach", "arugam bay": "beach", "bentota": "beach",
    "hikkaduwa": "beach", "unawatuna": "beach", "weligama": "beach", "tangalle": "beach", "matara": "beach",
    "trincomalee": "beach", "nilaveli": "beach", "pasikuda": "beach", "passikudah": "beach", "beruwala": "beach",
    "kalutara": "beach", "induruwa": "beach", "ahangama": "beach", "dickwella": "beach", "kalpitiya": "beach",
    "mount lavinia": "beach",
    # village / hills / countryside / nature
    "ella": "village", "nuwara eliya": "village", "haputale": "village", "bandarawela": "village", "hatton": "village",
    "sigiriya": "village", "dambulla": "village", "habarana": "village", "polonnaruwa": "village", "yala": "village",
    "tissamaharama": "village", "udawalawe": "village", "wilpattu": "village", "kitulgala": "village",
    "belihuloya": "village", "sinharaja": "village", "knuckles": "village", "horton plains": "village",
    "adams peak": "village", "matale": "village",
    # city
    "colombo": "city", "kandy": "city", "jaffna": "city", "kurunegala": "city", "anuradhapura": "city",
    "ratnapura": "city", "badulla": "city",
}

# Setting of a place when its town is not in SETTING_BY_TOWN
ACTIVITY_SETTING = {"Beach": "beach", "Nature": "village", "Wildlife": "village", "Adventure": "village",
                    "Culture": "city", "Food": "city"}

# The training data records each guest's favourite room view. That is the booking style it knows about.
VIEW_TO_SETTING = {"Sea": "beach", "Mountain": "village", "City": "city"}  # "Garden" says nothing
SETTING_TO_VIEW = {"beach": "Sea", "village": "Mountain", "city": "City"}


def find_town(text: str):
    """Longest known town name inside the text ("Mount Lavinia, Colombo" -> mount lavinia)."""
    text = str(text).lower()
    hits = [t for t in SETTING_BY_TOWN if re.search(rf"\b{re.escape(t)}\b", text)]
    return max(hits, key=len) if hits else None


def place_setting(location, activity):
    """beach / village / city for a tourism place (town first, then its activity), or None."""
    town = find_town(location)
    if town:
        return SETTING_BY_TOWN[town]
    return ACTIVITY_SETTING.get(str(activity).strip().title())