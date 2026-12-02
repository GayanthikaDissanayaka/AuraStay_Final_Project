# AuraStay ML API — Data & Model Directory

This directory stores the trained machine learning model and CSV datasets required by the Flask ML API.

## Required Files

1. `random_forest_model.joblib` — Trained Random Forest Classifier model
2. `guest_profiles.csv` — Synthetic guest profile dataset
3. `training_interactions.csv` — Guest-place interaction training dataset
4. `tourism_places.csv` — Tourism places dataset for Sri Lanka

---

## How to Generate/Update Files

### Option 1: Local Jupyter Notebook (Recommended)
1. Open Jupyter Notebook from the project root (`c:\Github\AuraStay_AI`):
   ```bash
   jupyter notebook
   ```
2. Open `AuraStay_Chatbot_Local.ipynb`.
3. Select **Kernel -> Restart & Run All**.
4. The notebook will automatically generate all datasets, train the Random Forest model, and save all 4 files directly into this `ml-api/data/` folder!

### Option 2: Google Colab
If running in Google Colab, add and run this cell at the end of `AuraStay_Chatbot.ipynb`:

```python
from google.colab import files

files.download('/mnt/data/random_forest_model.joblib')
files.download('/mnt/data/guest_profiles.csv')
files.download('/mnt/data/training_interactions.csv')
files.download('/mnt/data/tourism_places.csv')
```
Then copy the downloaded files into this `data/` directory.
