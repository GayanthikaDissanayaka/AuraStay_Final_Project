# Retraining the AuraStay recommendation API

## What the recommender learns

The recommender is a Random Forest trained on synthetic data plus rule-based re-ranking. The bundled `data/*.csv` examples are synthetic; their labels mostly reflect preferred-activity matching and do not represent real guest choices. A displayed `relevance_score` is a ranking score, not a probability.

Booking-style and nearby-place boosts are handled by rules unless the active taste-model metadata says `learned_taste: true`. The `train_taste_model.py` metadata currently reports `learned_taste: false`, so those taste rules remain active. V2 additionally uses real `distance_km` as a model feature and still applies the capped nearby-place rule. The v2 model uses the Sri Lanka tourism dataset and has its own grouped evaluation; the API only serves it when it has been trained and saved successfully.

Hotel questions are separate from recommendation training. Do not change hotel FAQ intents or `HOTEL_FACTS` when retraining the recommender.

## Training and evaluation

From PowerShell:

```powershell
cd "D:\My Project\AuraStay_Project\ml-api"
..\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:PYTHONIOENCODING = "utf-8"
..\.venv\Scripts\python.exe train_model_v2.py --data ..\Dataset\sri_lanka_tourism_dataset
```

`PYTHONIOENCODING=utf-8` keeps Unicode punctuation readable in the Windows console. Garbled em dashes and arrows in older console output were an encoding display issue; the source file itself was correct.

The v2 trainer evaluates by guest, reports train/test accuracy and AUC, precision@5 against a random baseline and a most-popular-places baseline, and grouped cross-validation AUC. Review `data/model_meta_v2.json` before serving the result. The trainer writes `data/recommender_v2.joblib`; existing model artifacts should be backed up before replacing them.

The API model priority is v2, then the taste model, then the legacy synthetic model. It reports the selected model in the startup log and `GET /` as `active_model`. To retrain the synthetic legacy model, run:

```powershell
..\.venv\Scripts\python.exe train_model.py
```

To retrain the taste model, run:

```powershell
..\.venv\Scripts\python.exe train_taste_model.py
```

The legacy synthetic trainer backs up its model and CSV files before saving. Keep those backups when comparing experiments. Do not use `guest_rating_after_visit` as a training or serving feature because it is only known after the visit.

## Run the API

```powershell
$env:FLASK_HOST = "0.0.0.0"
$env:FLASK_PORT = "5000"
$env:FLASK_DEBUG = "0"
..\.venv\Scripts\python.exe app.py
```

For the Expo app, set `EXPO_PUBLIC_API_URL=http://192.168.1.5:5000` in `AuraStay/.env` when that is the PC's current Wi-Fi IPv4 address. The phone and PC must be able to reach each other over the same network.

Check the API and active model:

```powershell
Invoke-RestMethod http://localhost:5000/ | ConvertTo-Json -Depth 4
```

`POST /recommend?debug=1` includes raw model scores and separate rule contributions. `recommendation_probability` remains as a deprecated response alias for one release; use `relevance_score` in new clients.
