import pandas as pd, joblib
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score, classification_report

df = pd.read_csv("10_guest_interactions.csv")
y = df["recommended"]

DROP = ["interaction_id", "guest_id", "hotel_id", "attraction_id", "activity_id",
        "restaurant_id", "recommended", "guest_rating_after_visit", "attraction_tags"]
X = df.drop(columns=DROP)

cat_cols = [c for c in X if not pd.api.types.is_numeric_dtype(X[c]) or X[c].dtype == bool]
for c in cat_cols:
    X[c] = X[c].astype("category")

X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)

model = HistGradientBoostingClassifier(
    categorical_features="from_dtype", max_iter=400, learning_rate=0.08,
    early_stopping=True, validation_fraction=0.1, random_state=42,
).fit(X_tr, y_tr)

pred = model.predict(X_te)
print(f"Accuracy {accuracy_score(y_te, pred):.4f} | F1 {f1_score(y_te, pred):.4f} | "
      f"AUC {roc_auc_score(y_te, model.predict_proba(X_te)[:, 1]):.4f}")
print(classification_report(y_te, pred, digits=3))

joblib.dump({"model": model, "columns": list(X.columns), "cat_cols": cat_cols}, "recommender.joblib")
print("saved recommender.joblib")