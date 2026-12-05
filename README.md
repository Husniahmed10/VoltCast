# VoltCast

**One-month-ahead household electricity forecasts for Sri Lanka**

Enter your three most recent monthly electricity readings to estimate next month's usage. The dashboard compares the forecast with your last bill and lets you revisit or export scenarios as CSV.

[Open the dashboard](https://voltcast-husniahmed.netlify.app/) · [Browse the API](https://voltcast-production.up.railway.app/docs) · [Get the dataset on Kaggle](https://www.kaggle.com/datasets/husniahmed/sl-monthly-household-electricity-forecasting) · [Open the training notebook](train_electricity_model.ipynb)

| Forecast horizon | Dataset | Held-out MAE |
| :---: | :---: | :---: |
| **1 month** | **88,518 examples** | **17.94 electricity units** |

## How it works

```mermaid
flowchart LR
    A["Three monthly readings"] --> B["Next.js dashboard · Netlify"]
    B --> C["FastAPI · Railway"]
    C --> D["Saved CatBoost model"]
    D --> E["Next month's forecast"]
```

Try **128, 142, and 116 units** in order from newest to oldest. VoltCast forecasts approximately **129.6 units** for the following month. The dashboard supports light and dark themes and stores scenario history in the current browser.

## Dataset

The prepared dataset contains **88,518 examples** from billing records for **4,063 LECO households**. The source records span **October 2022 to October 2024**. Forecast targets span **January 2023 to October 2024**. Each row matches three consecutive readings to the following month's actual usage for the same household. Preparation excluded incomplete four-month windows and removed household identifiers from the published data.

| Field | Role |
| --- | --- |
| `usage_lag_1`, `usage_lag_2`, `usage_lag_3` | Model inputs, from most recent to oldest |
| `target_usage` | Actual electricity use in the month being forecast |
| `target_month` | Calendar month used for chronological splitting |

The data is adapted from LIRNEasia and Lanka Electricity Company's RECON-SL dataset under CC BY 4.0. [Data card](data/kaggle/DATA_CARD.txt) · [Original dataset and attribution](https://zenodo.org/records/15023048)

## Model and evaluation

The baseline repeats the most recent reading. CatBoost learns how the three inputs jointly relate to future consumption. Eight configurations were compared using validation MAE. The selected model used **265 trees**, depth **6**, learning rate **0.10**, and L2 leaf regularization **10**. Training used January 2023–April 2024, validation used May–July 2024, and the selected configuration was refit on both periods before testing.

The test set contains **12,056 forecasts** from **August–October 2024**. Lower MAE and RMSE and higher R² indicate better performance.

| Test metric | Last-month baseline | CatBoost |
| --- | ---: | ---: |
| MAE (units) | 18.21 | **17.94** |
| RMSE (units) | 49.28 | **47.38** |
| R² | 0.8618 | **0.8723** |

CatBoost reduced overall MAE by **1.49%**. The gain was modest, and its RMSE was higher than the baseline in August and September individually. [Full evaluation results](models/evaluation.json)

![CatBoost held-out regression diagnostics showing actual versus predicted usage and the distribution of errors](report_figures/01-regression-diagnostics.png)

### High-usage evaluation and SHAP

The notebook also evaluates forecasts as high-usage flags at **147 units or more**. On the held-out months, CatBoost reached **94.18% accuracy**, **0.8963 high-usage F1**, and **0.9769 ROC-AUC**. The baseline reached **0.8918 F1** and **0.9745 ROC-AUC**. [Classification report in the notebook](train_electricity_model.ipynb) · [Confusion matrices](report_figures/02-confusion-matrices.png) · [ROC curve](report_figures/03-roc-curve.png)

SHAP shows how the readings contribute to forecasts. The most recent reading had the largest average absolute contribution across the test set. The example plot shows how the three individual readings move the forecast for a single household scenario. [Global SHAP chart](report_figures/04-global-shap-importance.png) · [Example forecast explanation](report_figures/05-example-shap-contributions.png)

## Run locally

Use **Python 3.10** and **Node.js 22**. The commands below use Windows PowerShell. The saved model is included, so you can start forecasting immediately after installing the dependencies.

**1. Start FastAPI from the repository root**

```powershell
py -3.10 -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
& .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

**2. Start Next.js in a second terminal**

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

[Open the local dashboard](http://localhost:3000) · [Open the local API docs](http://127.0.0.1:8000/docs)

### API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check service readiness |
| GET | `/api/model` | Get model details and test metrics |
| POST | `/api/predict` | Forecast next month's electricity usage |

Send the three readings as JSON to `POST /api/predict`.

```json
{
  "usage_lag_1": 128,
  "usage_lag_2": 142,
  "usage_lag_3": 116
}
```

## Training and MLflow

Open the notebook using the project Python kernel, or run the training script from the repository root. Both use the prepared CSV and write the model and evaluation to `models/`. [Training notebook](train_electricity_model.ipynb) · [Training script](scripts/train_electricity_model.py)

```powershell
& .\.venv\Scripts\python.exe scripts/train_electricity_model.py
```

To recreate the prepared CSV, save the source CSV as `data/raw/non_smart_meter_data.csv`, then run `& .\.venv\Scripts\python.exe scripts/prepare_electricity_dataset.py`. [Original monthly CSV](https://lirneasia.github.io/d3-visualizations/resources/lacuna_dataset/consumption/non_smart_meter_data.csv)

Run the notebook's MLflow section to log the eight tuning trials, held-out metrics, model, evaluation JSON, and SHAP charts. Then start the tracking UI from the repository root.

```powershell
& .\.venv\Scripts\mlflow.exe server --backend-store-uri 'sqlite:///.mlflow/voltcast.db' --host 127.0.0.1 --port 5000 --workers 1
```

Select **VoltCast electricity forecasting** in the [local MLflow UI](http://127.0.0.1:5000).

## Deployment

| Service | What it runs | Configuration |
| --- | --- | --- |
| Netlify | Next.js dashboard and server-side API proxy | [netlify.toml](netlify.toml) |
| Railway | FastAPI and the saved CatBoost model, loaded on startup | [Dockerfile](Dockerfile) · [railway.toml](railway.toml) |

Set `FASTAPI_URL` to the public Railway HTTPS origin in Netlify's production environment with the **Functions** scope. The local default is `http://127.0.0.1:8000`. Railway checks `/api/health`, and the first request after an idle period can take longer while the service starts.

## Limitations

The test set measures performance on later months for participating LECO households. It does not establish how well the model works across all regions or for households outside the source dataset. The app gives a point forecast. Broader geographic testing and prediction intervals are natural next steps.
