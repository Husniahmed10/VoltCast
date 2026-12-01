"""HTTP interface for the trained household electricity usage model."""

import json
from contextlib import asynccontextmanager
from typing import Annotated

import pandas as pd
from catboost import CatBoostRegressor
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from scripts.train_electricity_model import FEATURES, MODEL_DIR, predict_usage


MODEL_NAME = "CatBoost"
Usage = Annotated[
    float, Field(ge=0, le=3.4028234663852886e38, allow_inf_nan=False, strict=True)
]


class Readings(BaseModel):
    model_config = ConfigDict(extra="forbid")

    usage_lag_1: Usage
    usage_lag_2: Usage
    usage_lag_3: Usage


class Forecast(BaseModel):
    forecast: float
    last_month: float


class Metrics(BaseModel):
    mae: float
    rmse: float
    r2: float | None


class Comparison(BaseModel):
    baseline: Metrics
    catboost: Metrics


class MonthlyComparison(Comparison):
    rows: int


class EvaluationWindow(BaseModel):
    start_month: str
    end_month: str
    rows: int


class ModelInfo(BaseModel):
    name: str
    features: list[str]
    test_window: EvaluationWindow
    scores: Comparison
    monthly_scores: dict[str, MonthlyComparison]
    dataset_url: str


@asynccontextmanager
async def lifespan(app: FastAPI):
    model = CatBoostRegressor()
    model.load_model(str(MODEL_DIR / "electricity_catboost.cbm"))
    if model.feature_names_ != FEATURES:
        raise RuntimeError("Saved model features do not match the forecast inputs.")

    evaluation = json.loads((MODEL_DIR / "evaluation.json").read_text(encoding="utf-8"))
    app.state.model = model
    app.state.info = ModelInfo(
        name=MODEL_NAME,
        features=FEATURES,
        test_window=evaluation["splits"]["test"],
        scores=evaluation["test_metrics"],
        monthly_scores=evaluation["test_metrics_by_month"],
        dataset_url="https://www.kaggle.com/datasets/husniahmed/sl-monthly-household-electricity-forecasting",
    )
    yield


app = FastAPI(
    title="VoltCast Forecast API",
    description="One-month-ahead electricity usage forecasts for Sri Lankan households.",
    version="1.0.0",
    lifespan=lifespan,
)


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, error: RequestValidationError):
    details = [
        {"loc": issue["loc"], "msg": issue["msg"], "type": issue["type"]}
        for issue in error.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": details})


@app.get("/api/health")
def health():
    return {"status": "ready"}


@app.get("/api/model", response_model=ModelInfo)
def model_info(request: Request):
    return request.app.state.info


@app.post("/api/predict", response_model=Forecast)
def forecast(readings: Readings, request: Request):
    features = pd.DataFrame([readings.model_dump()], columns=FEATURES)
    estimate = predict_usage(request.app.state.model, features)[0]
    return Forecast(forecast=float(estimate), last_month=readings.usage_lag_1)
