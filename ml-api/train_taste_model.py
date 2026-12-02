"""
Train the AuraStay place recommender so the MODEL ITSELF learns
  - the guest's booking style  (beach side / village side / city), and
  - how far a place is from the guest's hotel.

Run from the ml-api folder:

    python train_taste_model.py

It reads   data/guest_profiles.csv, data/training_interactions.csv, data/tourism_places.csv
It writes  data/random_forest_taste.joblib and data/taste_model_meta.json
Your old model (random_forest_model.joblib) is not touched. app.py uses the new model when both
files exist (delete them to go back to the old one). If the report says the model did not learn
booking style and distance, the API keeps its simple rules for those two things.

What is different from the old training:
  1. guest_rating_after_visit is NOT used. It is only known after the guest visited, so a real
     guest can never provide it, and it makes the scores look better than they are.
  2. taste_match is a new input: how well the guest's booking style fits the place
     (1 = fits, 0 = does not). Training reads the booking style from the guest's room view
     (Sea = beach side, Mountain = village side, City = city); the app fills it from real bookings.
  3. distance_km is a real input: the app sends the true distance from the guest's hotel.

The report at the end says whether the model really learned taste and distance from your data.
"""
import json
import os
import sys
from datetime import datetime, timezone

import joblib
import pandas as pd
import sklearn
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import GroupShuffleSplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from taste_rules import VIEW_TO_SETTING, place_setting  # noqa: E402

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")
OUT_MODEL = os.path.join(DATA_DIR, "random_forest_taste.joblib")
OUT_META = os.path.join(DATA_DIR, "taste_model_meta.json")

ID_COLS = ["interaction_id", "guest_id", "place_id"]
TARGET = "recommended"
LEAKY = ["guest_rating_after_visit"]  # known only after the visit
TASTE_FEATURES = ["taste_match", "distance_km", "preferred_room_view"]  # what the report tests


def load_table():
    guests = pd.read_csv(os.path.join(DATA_DIR, "guest_profiles.csv"))
    interactions = pd.read_csv(os.path.join(DATA_DIR, "training_interactions.csv"))
    places = pd.read_csv(os.path.join(DATA_DIR, "tourism_places.csv"))

    merged = interactions.merge(guests, on="guest_id", how="left", suffixes=("_interaction", "_guest"))
    df = merged.merge(places, on="place_id", how="left", suffixes=("_merged", "_place"))
    df["dietary_restriction"] = df["dietary_restriction"].fillna("Unknown")
    df["mobility_requirement"] = df["mobility_requirement"].fillna("Unknown")

    # How well does the guest's booking style fit the place? 1 or 0 in the training data.
    settings = [place_setting(loc, act) for loc, act in zip(df["location"], df["activity"])]
    guest_style = df["preferred_room_view"].map(VIEW_TO_SETTING)
    df["taste_match"] = [1.0 if (g is not None and g == s) else 0.0 for g, s in zip(guest_style, settings)]
    return df


def encode(df):
    """One-hot encode the text columns. Returns X (inputs) and y (answer)."""
    drop = ID_COLS + [TARGET] + [c for c in LEAKY if c in df.columns]
    X = df.drop(columns=drop)
    text_cols = [c for c in X.columns if not pd.api.types.is_numeric_dtype(X[c])]
    X = pd.get_dummies(X, columns=text_cols, dtype=int)
    return X, df[TARGET].astype(int)


def make_model(n_estimators=300):
    return RandomForestClassifier(
        n_estimators=n_estimators, min_samples_leaf=3, class_weight="balanced_subsample",
        random_state=42, n_jobs=-1,
    )


def score(model, X, y):
    proba = model.predict_proba(X)[:, 1]
    pred = (proba >= 0.5).astype(int)
    return {
        "accuracy": accuracy_score(y, pred), "precision": precision_score(y, pred, zero_division=0),
        "recall": recall_score(y, pred, zero_division=0), "f1": f1_score(y, pred, zero_division=0),
        "auc": roc_auc_score(y, proba),
    }


def main():
    df = load_table()
    X, y = encode(df)
    groups = df["guest_id"]
    print(f"Training rows: {len(df)}   guests: {groups.nunique()}   inputs: {X.shape[1]}   share recommended: {y.mean():.2f}")

    # Test on guests the model has never seen (the same guest never sits in both parts)
    train_idx, test_idx = next(GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42).split(X, y, groups))
    X_tr, X_te, y_tr, y_te = X.iloc[train_idx], X.iloc[test_idx], y.iloc[train_idx], y.iloc[test_idx]

    full = make_model().fit(X_tr, y_tr)
    m_full = score(full, X_te, y_te)

    # Same model but blind to booking style and distance: how much do those inputs really add?
    blind_cols = [c for c in X.columns if not (c in ("taste_match", "distance_km") or c.startswith("preferred_room_view_"))]
    blind = make_model().fit(X_tr[blind_cols], y_tr)
    m_blind = score(blind, X_te[blind_cols], y_te)

    print("\n=== Test on unseen guests ===")
    print(f"  majority-class guess accuracy : {max(y_te.mean(), 1 - y_te.mean()):.3f}")
    for k in ("accuracy", "precision", "recall", "f1", "auc"):
        print(f"  {k:<9}: {m_full[k]:.3f}")

    lift = m_full["auc"] - m_blind["auc"]
    print("\n=== Did the model learn booking style and distance? ===")
    print(f"  AUC with those inputs   : {m_full['auc']:.3f}")
    print(f"  AUC without those inputs: {m_blind['auc']:.3f}")
    print(f"  difference              : {lift:+.3f}")

    print("\n  Share of places marked 'recommended', by how well the place fits the guest's booking style:")
    print(df.groupby("taste_match")[TARGET].agg(["mean", "count"]).rename(columns={"mean": "recommended_rate"}).round(3).to_string())
    bands = pd.qcut(df["distance_km"], 4, duplicates="drop")
    print("\n  ...and by distance from the hotel (km):")
    print(df.groupby(bands, observed=True)[TARGET].agg(["mean", "count"]).rename(columns={"mean": "recommended_rate"}).round(3).to_string())

    if lift < 0.01:
        print("\n  RESULT: the model did NOT learn booking style or distance from this data (difference below 0.01).")
        print("          The 'recommended' labels in training_interactions.csv do not depend on them, so there is nothing to learn.")
        print("          The API keeps its simple rules for taste and nearby places until you add data where")
        print("          'recommended' really reflects them. Then run this script again.")
    else:
        print("\n  RESULT: the model learned from booking style and distance (it is better with them than without).")

    # Final model for the app: learn from ALL guests
    final = make_model().fit(X, y)
    joblib.dump(final, OUT_MODEL)
    meta = {
        "trained_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "rows": int(len(df)), "guests": int(groups.nunique()), "inputs": int(X.shape[1]),
        "sklearn_version": sklearn.__version__,
        "left_out_inputs": LEAKY,
        "taste_inputs": TASTE_FEATURES,
        "test_unseen_guests": {k: round(float(v), 4) for k, v in m_full.items()},
        "auc_without_taste_inputs": round(float(m_blind["auc"]), 4),
        "auc_gain_from_taste_inputs": round(float(lift), 4),
        "learned_taste": bool(lift >= 0.01),
    }
    with open(OUT_META, "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    print(f"\nSaved {OUT_MODEL}\nSaved {OUT_META}\nRestart the API (python app.py) to use the new model.")


if __name__ == "__main__":
    main()