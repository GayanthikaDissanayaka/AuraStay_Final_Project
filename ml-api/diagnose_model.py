"""Compare raw model ordering, rule ordering, and combined ordering for sample profiles."""
import pandas as pd

import app

PROFILES = [
    ("Adventure / Budget", {"preferred_activity": "Adventure", "preferred_budget": "Budget"}),
    ("Beach / Premium", {"preferred_activity": "Beach", "preferred_budget": "Premium"}),
    ("Culture / Mid-range", {"preferred_activity": "Culture", "preferred_budget": "Mid-range"}),
    ("Wildlife / Mid-range", {"preferred_activity": "Wildlife", "preferred_budget": "Mid-range"}),
]
RULES = ["boost_chat_activity", "boost_profile_activity", "boost_region", "boost_taste", "boost_near"]


def main():
    if app.loaded_rf_model is None or app.place_df_loaded is None:
        raise RuntimeError("API model or place data did not load")
    for label, profile in PROFILES:
        ranked = app.explain_recommendations(profile, len(app.place_df_loaded)).copy()
        ranked["rules_only_score"] = ranked[RULES].sum(axis=1)
        raw = ranked.sort_values("raw_model_score", ascending=False, kind="stable").reset_index(drop=True)
        rules = ranked.sort_values("rules_only_score", ascending=False, kind="stable").reset_index(drop=True)
        combined = ranked.reset_index(drop=True)  # get_guest_recommendations already returns final ranking order
        raw_rank = raw.reset_index().set_index("place_name")["index"]
        combined_rank = combined.reset_index().set_index("place_name")["index"]
        aligned = pd.concat([raw_rank.rename("raw"), combined_rank.rename("combined")], axis=1)
        spearman = aligned.corr(method="spearman").iloc[0, 1]
        overlap = len(set(raw.head(5)["place_name"]) & set(combined.head(5)["place_name"]))
        fields = ["place_name", "location", "activity", "raw_model_score", "rules_only_score", "relevance_score"]
        print(f"\n=== {label} ===")
        print(f"Spearman(raw, combined): {spearman:.3f}; final top-5 also in raw top-5: {overlap}/5")
        for title, frame, score in [("RAW MODEL ONLY", raw, "raw_model_score"), ("RULES ONLY", rules, "rules_only_score"), ("COMBINED", combined, "relevance_score")]:
            print(f"\n{title}")
            print(frame[fields].head(10).to_string(index=False))


if __name__ == "__main__":
    main()
