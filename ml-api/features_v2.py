"""Feature construction shared by v2 training and recommendation serving."""
from difflib import SequenceMatcher
import math
import re
from pathlib import Path

import pandas as pd

CATEGORICAL = ["nationality", "trip_purpose", "travel_companion", "preferred_activity", "budget",
               "weather", "season", "attraction_type", "difficulty_level"]
NUMERIC = ["guest_age", "distance_km", "attraction_rating", "popularity_score", "estimated_cost_lkr",
           "family_friendly", "wheelchair_accessible", "average_visit_duration_hours",
           "same_region", "tag_match"]
FEATURES = CATEGORICAL + NUMERIC


def tag_match(preferred_activity, preferred_activity_tags):
    """Match the first word of a preference to the attraction's semicolon tags."""
    pref = str(preferred_activity or "").lower().split()
    return int(bool(pref) and pref[0] in str(preferred_activity_tags or "").lower())


def same_region(hotel_location, attraction_location):
    """Use the same exact-location rule used for training interactions."""
    return int(str(hotel_location) == str(attraction_location))


def build_table(data_dir: Path) -> pd.DataFrame:
    inter = pd.read_csv(Path(data_dir) / "10_guest_interactions.csv")
    att = pd.read_csv(Path(data_dir) / "01_attractions.csv")
    att = att[["attraction_id", "attraction_type", "difficulty_level", "wheelchair_accessible",
               "average_visit_duration_hours", "preferred_activity_tags"]]
    df = inter.merge(att, on="attraction_id", how="left")
    df["same_region"] = [same_region(hotel, attraction) for hotel, attraction in
                         zip(df["hotel_location"], df["attraction_location"])]
    df["tag_match"] = [tag_match(pref, tags) for pref, tags in
                       zip(df["preferred_activity"], df["preferred_activity_tags"])]
    for column in ["family_friendly", "wheelchair_accessible"]:
        df[column] = df[column].astype(int)
    return df


def haversine_km(lat1, lon1, lat2, lon2):
    radius = 6371.0
    phi1, phi2 = math.radians(float(lat1)), math.radians(float(lat2))
    d_phi = math.radians(float(lat2) - float(lat1))
    d_lambda = math.radians(float(lon2) - float(lon1))
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return radius * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def find_attraction(place, attractions):
    """Resolve a demo place to its closest named attraction, then geographic fallback."""
    def norm(value):
        return re.sub(r"[^a-z0-9]+", " ", str(value or "").lower()).strip()

    name = norm(place.get("place_name", ""))
    candidates = attractions.copy()
    candidates["_name_score"] = candidates["attraction_name"].map(
        lambda value: SequenceMatcher(None, name, norm(value)).ratio())
    location = norm(place.get("location", ""))
    candidates["_name_score"] += candidates["location"].map(lambda value: 0.12 if norm(value) == location else 0.0)
    best = candidates.sort_values("_name_score", ascending=False, kind="stable").iloc[0]
    if best["_name_score"] >= 0.34:
        return best
    valid = attractions.dropna(subset=["latitude", "longitude"])
    if valid.empty or pd.isna(place.get("latitude")) or pd.isna(place.get("longitude")):
        return best
    distances = valid.apply(lambda row: haversine_km(place["latitude"], place["longitude"],
                                                       row["latitude"], row["longitude"]), axis=1)
    return valid.loc[distances.idxmin()]


def build_serving_feature_row(profile, attraction, *, hotel_location, distance_km, weather, season):
    """Build one model row with the same columns and derived features as build_table."""
    return {
        "nationality": profile.get("nationality", "Unknown"),
        "trip_purpose": profile.get("trip_purpose", "Leisure"),
        "travel_companion": profile.get("travel_companion", "Solo"),
        "preferred_activity": profile.get("preferred_activity", "Nature"),
        "budget": profile.get("preferred_budget", "Medium"),
        "weather": weather,
        "season": season,
        "attraction_type": attraction.get("attraction_type", "Unknown"),
        "difficulty_level": attraction.get("difficulty_level", "Unknown"),
        "guest_age": int(profile.get("age", 30)),
        "distance_km": float(distance_km),
        "attraction_rating": float(attraction.get("average_rating", 0) or 0),
        "popularity_score": float(attraction.get("popularity_score", 0) or 0),
        "estimated_cost_lkr": float(attraction.get("estimated_cost_lkr", 0) or 0),
        "family_friendly": int(bool(attraction.get("family_friendly", False))),
        "wheelchair_accessible": int(bool(attraction.get("wheelchair_accessible", False))),
        "average_visit_duration_hours": float(attraction.get("average_visit_duration_hours", 0) or 0),
        "same_region": same_region(hotel_location, attraction.get("location", "")),
        "tag_match": tag_match(profile.get("preferred_activity", ""), attraction.get("preferred_activity_tags", "")),
    }
