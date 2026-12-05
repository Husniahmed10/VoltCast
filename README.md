# VoltCast

VoltCast estimates a Sri Lankan household's electricity use one month ahead from its last three monthly readings. The Next.js dashboard calls a FastAPI service that loads the trained CatBoost model.

[Published Kaggle dataset](https://www.kaggle.com/datasets/husniahmed/sl-monthly-household-electricity-forecasting) · [Original RECON-SL dataset and license](https://zenodo.org/records/15023048)

## Run locally

Install Python 3.10 and Node.js 22 from your preferred package manager. From the project root, create the virtual environment and start FastAPI.

```powershell
py -3.10 -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
& .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

In a second terminal, start Next.js.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open [the dashboard](http://localhost:3000) or [the interactive API documentation](http://127.0.0.1:8000/docs). The dashboard can load example readings, run a forecast, and show the input trend and difference from last month. Submitted scenarios are stored in the current browser and can be reopened or exported as CSV. The initial example is for demonstration.

The Next.js server forwards forecast requests to FastAPI. Set `FASTAPI_URL` in the Next.js environment to use a different backend URL. It defaults to `http://127.0.0.1:8000`.

## Deployment

[VoltCast dashboard on Netlify](https://voltcast-husniahmed.netlify.app) · [FastAPI documentation on Railway](https://voltcast-production.up.railway.app/docs)

Railway runs FastAPI and loads the saved CatBoost model on startup. The root `Dockerfile` packages the API and model. `railway.toml` configures the `/api/health` check and enables sleeping when idle.

Netlify builds the Next.js dashboard from `frontend` using the root `netlify.toml`. Set `FASTAPI_URL` to the public Railway HTTPS origin in the Netlify production environment with the Functions scope. The dashboard waits for the model during a cold start.

## Training and evaluation

Open `train_electricity_model.ipynb` with the project Python kernel or run `python scripts/train_electricity_model.py` from the project root. Both use the local copy of the published Kaggle CSV and save the CatBoost model and the evaluation under `models/`.

To rebuild the prepared CSV from scratch, download the [original monthly CSV](https://lirneasia.github.io/d3-visualizations/resources/lacuna_dataset/consumption/non_smart_meter_data.csv) to `data/raw/non_smart_meter_data.csv` and run `python scripts/prepare_electricity_dataset.py`.

The evaluation compares CatBoost with the most recent reading on 12,056 forecasts from August through October 2024. CatBoost achieved an MAE of 17.94 electricity units, versus 18.21 for the baseline. The dataset describes participating LECO households and the forecast is a point estimate.

## View training runs in MLflow

Run the training notebook through its MLflow section to log the eight tuning trials and the final test evaluation. The selected run includes the CatBoost model, evaluation JSON, and global and local SHAP charts.

Start the local tracking UI from the project root.

```powershell
& .\.venv\Scripts\mlflow.exe server --backend-store-uri 'sqlite:///.mlflow/voltcast.db' --host 127.0.0.1 --port 5000 --workers 1
```

Open [MLflow on localhost](http://127.0.0.1:5000) and select the **VoltCast electricity forecasting** experiment.
