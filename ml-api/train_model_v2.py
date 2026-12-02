"""
train_model_v2.py: train the AuraStay recommender on the Sri Lanka tourism dataset.

Run:   python train_model_v2.py --data ./dataset
Needs: 01_attractions.csv and 10_guest_interactions.csv in --data

What is different from the old script
  * no leakage: guest_rating_after_visit is NOT a feature (it only exists after the visit)
  * split by GUEST, so the same guest is never in both train and test
  * a Pipeline (one-hot encoder + forest) is saved: serving needs no get_dummies/reindex
  * evaluation = ROC-AUC + precision@5 (what the app really does: top 5 per guest)
  * 5-fold CV is also grouped by guest
"""
import argparse
import json
import sys
import shutil
from datetime import datetime
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score, classification_report, roc_auc_score
from sklearn.model_selection import GroupKFold, GroupShuffleSplit, cross_val_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

OUT_DIR = Path(__file__).resolve().parent / "data"

# Known BEFORE the guest visits: these are the only things the model may use.
from features_v2 import CATEGORICAL, FEATURES, NUMERIC, build_table


def precision_at_k(df, score, k=5):
    """Average share of positives among each guest's top-k scored rows."""
    tmp = df[["guest_id", "recommended"]].copy()
    tmp["s"] = score
    vals = []
    for _, g in tmp.groupby("guest_id"):
        if g["recommended"].sum() == 0 or len(g) < k:
            continue
        vals.append(g.nlargest(k, "s")["recommended"].mean())
    return float(np.mean(vals)) if vals else float("nan")


def make_model():
    pre = ColumnTransformer(
        [("cat", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL)],
        remainder="passthrough",
    )
    rf = RandomForestClassifier(
        n_estimators=200, max_depth=10, min_samples_leaf=5,
        class_weight="balanced", n_jobs=-1, random_state=42,
    )
    return Pipeline([("prep", pre), ("rf", rf)])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="./dataset")
    args = ap.parse_args()

    df = build_table(Path(args.data))
    X, y, groups = df[FEATURES], df["recommended"], df["guest_id"]
    print(f"Rows: {len(df)}, guests: {groups.nunique()}, positive rate: {y.mean():.1%}")

    # 1) split by guest
    gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
    tr, te = next(gss.split(X, y, groups))
    model = make_model().fit(X.iloc[tr], y.iloc[tr])

    # 2) evaluate: train vs test (a big gap = overfitting)
    p_tr = model.predict_proba(X.iloc[tr])[:, 1]
    p_te = model.predict_proba(X.iloc[te])[:, 1]
    majority_label = int(y.iloc[tr].mode().iloc[0])
    majority_accuracy = accuracy_score(y.iloc[te], np.full(len(te), majority_label))
    popular_score = df.iloc[te]["popularity_score"].astype(float) * 10 + df.iloc[te]["attraction_rating"].astype(float)
    res = {
        "train_accuracy": accuracy_score(y.iloc[tr], p_tr > 0.5),
        "test_accuracy": accuracy_score(y.iloc[te], p_te > 0.5),
        "majority_baseline_accuracy": majority_accuracy,
        "test_accuracy_minus_majority": accuracy_score(y.iloc[te], p_te > 0.5) - majority_accuracy,
        "train_auc": roc_auc_score(y.iloc[tr], p_tr),
        "test_auc": roc_auc_score(y.iloc[te], p_te),
        "test_precision_at_5": precision_at_k(df.iloc[te], p_te, 5),
        "baseline_precision_at_5": precision_at_k(df.iloc[te], np.random.RandomState(0).rand(len(te)), 5),
        "most_popular_precision_at_5": precision_at_k(df.iloc[te], popular_score, 5),
    }
    for k, v in res.items():
        print(f"{k:26s}{v:.3f}")
    print(classification_report(y.iloc[te], p_te > 0.5, digits=3))

    # 3) grouped 5-fold CV
    cv = cross_val_score(make_model(), X, y, groups=groups, cv=GroupKFold(5), scoring="roc_auc")
    print(f"5-fold grouped CV AUC: {cv.mean():.3f} +/- {cv.std():.3f}")

    # 4) which features matter?
    names = model.named_steps["prep"].get_feature_names_out()
    imp = pd.Series(model.named_steps["rf"].feature_importances_, index=names).sort_values(ascending=False)
    print("\nTop features:\n", imp.head(10).round(3))

    # 5) save (model + feature list + meta)
    OUT_DIR.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y-%m-%d_%H%M%S")
    existing = [OUT_DIR / name for name in ("recommender_v2.joblib", "model_meta_v2.json") if (OUT_DIR / name).exists()]
    if existing:
        backup_dir = OUT_DIR / "backups" / f"v2_before_retrain_{stamp}"
        backup_dir.mkdir(parents=True, exist_ok=True)
        for source in existing:
            shutil.copy2(source, backup_dir / source.name)
        print("Backed up existing v2 artifacts:", backup_dir)
    joblib.dump({"model": model, "features": FEATURES}, OUT_DIR / "recommender_v2.joblib")
    meta = {"trained_at": datetime.now().isoformat(timespec="seconds"), "rows": int(len(df)),
            "metrics": {k: round(float(v), 4) for k, v in res.items()},
            "cv_auc_mean": round(float(cv.mean()), 4), "cv_auc_std": round(float(cv.std()), 4),
            "sklearn": sklearn.__version__, "features": FEATURES,
            "evaluation": {"split": "guest-grouped", "majority_class_label": majority_label,
                           "popular_baseline_order": "popularity_score descending; attraction_rating breaks ties"}}
    (OUT_DIR / "model_meta_v2.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print("Saved:", OUT_DIR / "recommender_v2.joblib")


if __name__ == "__main__":
    sys.exit(main())