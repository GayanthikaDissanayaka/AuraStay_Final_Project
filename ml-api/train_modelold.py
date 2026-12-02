import argparse
import json
import random
import shutil
import sys
import traceback
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score
from sklearn.model_selection import train_test_split

DATA_DIR = Path(__file__).resolve().parent / "data"
MODEL_PATH = DATA_DIR / "random_forest_model.joblib"
META_PATH = DATA_DIR / "model_meta.json"
DATA_FILES = ["guest_profiles.csv", "training_interactions.csv", "tourism_places.csv"]



def generate_synthetic_data():
    """Same generator as the notebook's section 1 (seed 42 -> identical CSVs)."""
    random.seed(42)
    np.random.seed(42)

    places = [
        {"place_id": "P001", "place_name": "Nine Arches Bridge", "location": "Ella", "activity": "Nature", "latitude": 6.8758, "longitude": 81.0607, "budget": "Budget", "rating": 4.9},
        {"place_id": "P002", "place_name": "Little Adams Peak", "location": "Ella", "activity": "Adventure", "latitude": 6.8700, "longitude": 81.0550, "budget": "Budget", "rating": 4.8},
        {"place_id": "P003", "place_name": "Mirissa Beach", "location": "Mirissa", "activity": "Beach", "latitude": 5.9485, "longitude": 80.4716, "budget": "Budget", "rating": 4.7},
        {"place_id": "P004", "place_name": "Whale Watching Mirissa", "location": "Mirissa", "activity": "Wildlife", "latitude": 5.9465, "longitude": 80.4560, "budget": "Mid-range", "rating": 4.8},
        {"place_id": "P005", "place_name": "Galle Fort", "location": "Galle", "activity": "Culture", "latitude": 6.0260, "longitude": 80.2170, "budget": "Budget", "rating": 4.8},
        {"place_id": "P006", "place_name": "Temple of Tooth Relic", "location": "Kandy", "activity": "Culture", "latitude": 7.2936, "longitude": 80.6413, "budget": "Budget", "rating": 4.7},
        {"place_id": "P007", "place_name": "Yala Safari", "location": "Yala", "activity": "Wildlife", "latitude": 6.3725, "longitude": 81.5190, "budget": "Premium", "rating": 4.9},
        {"place_id": "P008", "place_name": "Sigiriya Rock Fortress", "location": "Sigiriya", "activity": "Culture", "latitude": 7.9570, "longitude": 80.7603, "budget": "Mid-range", "rating": 4.9},
        {"place_id": "P009", "place_name": "Arugam Bay Surfing", "location": "Arugam Bay", "activity": "Adventure", "latitude": 6.8417, "longitude": 81.8358, "budget": "Budget", "rating": 4.8},
        {"place_id": "P010", "place_name": "Horton Plains", "location": "Nuwara Eliya", "activity": "Nature", "latitude": 6.8028, "longitude": 80.8108, "budget": "Budget", "rating": 4.8},
    ]
    place_df = pd.DataFrame(places)

    nationalities = ["Sri Lanka", "India", "UK", "Germany", "USA", "China"]
    purposes = ["Leisure", "Business"]
    companions = ["Solo", "Couple", "Family"]
    activities = ["Beach", "Adventure", "Nature", "Culture", "Food", "Wildlife"]
    budgets = ["Budget", "Mid-range", "Premium"]
    transports = ["Tuk Tuk", "Public Transport", "Car", "Taxi"]
    views = ["Sea", "City", "Mountain", "Garden"]
    months = ["January", "February", "March", "April", "May", "June", "July",
              "August", "September", "October", "November", "December"]

    guest_rows = []
    for i in range(1, 501):
        guest_rows.append({
            "guest_id": f"G{i:05d}",
            "age": random.randint(18, 70),
            "gender": random.choice(["Male", "Female"]),
            "nationality": random.choice(nationalities),
            "trip_purpose": random.choice(purposes),
            "travel_companion": random.choice(companions),
            "preferred_activity": random.choice(activities),
            "secondary_interest": random.choice(activities),
            "food_preference": random.choice(["Local Food", "Vegetarian", "Seafood", "International Food"]),
            "dietary_restriction": random.choice(["Vegan", "None", np.nan]),
            "preferred_budget": random.choice(budgets),
            "stay_duration": random.randint(1, 14),
            "preferred_region": random.choice(["Kandy", "Ella", "Mirissa", "Galle", "Nuwara Eliya"]),
            "preferred_hotel_type": random.choice(["Luxury Hotel", "Medium Range Hotel", "Eco Lodge"]),
            "mobility_requirement": random.choice(["Low Assistance", np.nan]),
            "past_visits": random.randint(0, 10),
            "preferred_transport": random.choice(transports),
            "preferred_room_view": random.choice(views),
            "travel_month": random.choice(months),
        })
    guest_df = pd.DataFrame(guest_rows)

    interaction_rows = []
    for i in range(1, 10001):
        g = guest_df.sample(1).iloc[0]
        p = place_df.sample(1).iloc[0]
        match = 1 if g["preferred_activity"] == p["activity"] else random.choice([0, 1])
        interaction_rows.append({
            "interaction_id": f"I{i:06d}",
            "guest_id": g["guest_id"],
            "place_id": p["place_id"],
            "guest_age": g["age"],
            "nationality": g["nationality"],
            "trip_purpose": g["trip_purpose"],
            "travel_companion": g["travel_companion"],
            "preferred_activity": g["preferred_activity"],
            "place_activity": p["activity"],
            "budget": p["budget"],
            "distance_km": round(random.uniform(2.0, 30.0), 2),
            "weather": random.choice(["Sunny", "Cloudy", "Rainy"]),
            "rating": p["rating"],
            "popularity_score": random.randint(50, 100),
            "recommended": match,
            "guest_rating_after_visit": random.randint(1, 5),
        })
    interaction_df = pd.DataFrame(interaction_rows)

    return {
        "guest_profiles.csv": guest_df,
        "training_interactions.csv": interaction_df,
        "tourism_places.csv": place_df,
    }


def build_features(guest_df, interaction_df, place_df):
    """Same merge + one-hot encoding as the notebook and app.py."""
    merged = pd.merge(interaction_df, guest_df, on="guest_id", how="left", suffixes=("_interaction", "_guest"))
    final_df = pd.merge(merged, place_df, on="place_id", how="left", suffixes=("_merged", "_place"))
    final_df["dietary_restriction"] = final_df["dietary_restriction"].fillna("Unknown")
    final_df["mobility_requirement"] = final_df["mobility_requirement"].fillna("Unknown")

    categorical_cols = final_df.select_dtypes(include=["object", "str"]).columns.tolist()
    categorical_cols = [c for c in categorical_cols if c not in ["interaction_id", "guest_id", "place_id"]]
    encoded = pd.get_dummies(final_df, columns=categorical_cols, drop_first=True)

    X = encoded.drop(columns=["interaction_id", "guest_id", "place_id", "recommended"])
    y = encoded["recommended"]
    return X, y


def backup_current(timestamp):
    files = [MODEL_PATH.name, *DATA_FILES]
    present = [f for f in files if (DATA_DIR / f).exists()]
    if not present:
        return None
    backup_dir = DATA_DIR / "backups" / timestamp
    backup_dir.mkdir(parents=True, exist_ok=True)
    for f in present:
        shutil.copy2(DATA_DIR / f, backup_dir / f)
    return backup_dir


def write_meta(meta):
    META_PATH.write_text(json.dumps(meta, indent=2), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--generate", action="store_true", help="regenerate the synthetic CSVs before training")
    args = parser.parse_args()

    started = datetime.now()
    timestamp = started.strftime("%Y-%m-%d_%H%M%S")
    previous = json.loads(META_PATH.read_text(encoding="utf-8")) if META_PATH.exists() else {}
    attempt = {"at": started.isoformat(timespec="seconds"), "status": "failed"}

    try:
        missing = [f for f in DATA_FILES if not (DATA_DIR / f).exists()]
        if missing and not args.generate:
            raise FileNotFoundError(f"Missing {missing} in {DATA_DIR}. Run with --generate to create them.")

        backup_dir = backup_current(timestamp)
        print(f"Backup of current model/data: {backup_dir or 'nothing to back up'}")

        if args.generate:
            for name, df in generate_synthetic_data().items():
                df.to_csv(DATA_DIR / name, index=False)
            print("Synthetic CSVs regenerated (seed 42).")

        guest_df = pd.read_csv(DATA_DIR / "guest_profiles.csv")
        interaction_df = pd.read_csv(DATA_DIR / "training_interactions.csv")
        place_df = pd.read_csv(DATA_DIR / "tourism_places.csv")
        X, y = build_features(guest_df, interaction_df, place_df)

        X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
        model = RandomForestClassifier(n_estimators=100, max_depth=12, random_state=42)
        model.fit(X_train, y_train)
        accuracy = accuracy_score(y_test, model.predict(X_test))
        majority_label = y_train.mode().iloc[0]
        majority_accuracy = accuracy_score(y_test, np.full(len(y_test), majority_label))
        print(f"Examples: {len(X)} (train {len(X_train)}, test {len(X_test)}), features: {X.shape[1]}")
        print(f"Test accuracy: {accuracy:.1%}; majority-class baseline: {majority_accuracy:.1%}")

        if accuracy < majority_accuracy:
            raise ValueError(
                f"Accuracy {accuracy:.1%} is below majority-class baseline {majority_accuracy:.1%}; keeping the existing model."
            )

        # Write to a temp file first so a crash mid-save never leaves a broken model
        tmp_path = MODEL_PATH.with_suffix(".joblib.tmp")
        joblib.dump(model, tmp_path)
        tmp_path.replace(MODEL_PATH)

        model_info = {
            "trained_at": started.isoformat(timespec="seconds"),
            "examples": int(len(X)),
            "train_examples": int(len(X_train)),
            "test_examples": int(len(X_test)),
            "features": int(X.shape[1]),
            "accuracy": round(float(accuracy), 4),
            "majority_baseline_accuracy": round(float(majority_accuracy), 4),
            "sklearn_version": sklearn.__version__,
            "pandas_version": pd.__version__,
            "python_version": sys.version.split()[0],
            "backup": str(backup_dir) if backup_dir else None,
        }
        attempt.update(status="success")
        write_meta({"model": model_info, "last_attempt": attempt})
        print(f"Model saved to {MODEL_PATH}")
        print("Restart the API (python app.py) to load the new model.")
        return 0

    except Exception as e:
        attempt.update(error=f"{type(e).__name__}: {e}")
        write_meta({"model": previous.get("model"), "last_attempt": attempt})
        traceback.print_exc()
        print("TRAINING FAILED - the existing model was not changed.")
        return 1


if __name__ == "__main__":
    sys.exit(main())
