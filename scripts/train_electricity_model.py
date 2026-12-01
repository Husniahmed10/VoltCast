"""Tune, evaluate, and save the household electricity forecasting model."""

import json
from hashlib import sha256
from itertools import product
from pathlib import Path

import numpy as np
import pandas as pd
from catboost import CatBoostRegressor


ROOT = Path(__file__).resolve().parents[1]
DATASET = ROOT / "data" / "kaggle" / "sri_lanka_monthly_electricity_forecasting.csv"
MODEL_DIR = ROOT / "models"
FEATURES = ["usage_lag_1", "usage_lag_2", "usage_lag_3"]
TARGET = "target_usage"
VALIDATION_START = "2024-05"
TEST_START = "2024-08"
SEED = 42
MAX_TREES = 500
PATIENCE = 40


def predict_usage(model, features):
    """Predict usage from most recent, second most recent, and third most recent usage."""
    return np.maximum(model.predict(features[FEATURES]), 0)


def regression_metrics(actual, predicted):
    actual = np.asarray(actual)
    errors = actual - predicted
    squared_errors = np.square(errors)
    total_variation = np.square(actual - actual.mean()).sum()
    return {
        "mae": float(np.abs(errors).mean()),
        "rmse": float(np.sqrt(squared_errors.mean())),
        "r2": float(1 - squared_errors.sum() / total_variation) if total_variation else None,
    }


def split_summary(frame):
    return {
        "start_month": frame["target_month"].min(),
        "end_month": frame["target_month"].max(),
        "rows": len(frame),
    }


def build_model(parameters, iterations):
    return CatBoostRegressor(
        **parameters,
        iterations=iterations,
        loss_function="MAE",
        eval_metric="MAE",
        random_seed=SEED,
        thread_count=4,
        verbose=False,
        allow_writing_files=False,
    )


def tune_model(training, validation):
    trials = []
    for depth, learning_rate, l2_leaf_reg in product((4, 6), (0.05, 0.1), (3, 10)):
        parameters = {
            "depth": depth,
            "learning_rate": learning_rate,
            "l2_leaf_reg": l2_leaf_reg,
        }
        model = build_model(parameters, MAX_TREES)
        model.fit(
            training[FEATURES],
            training[TARGET],
            eval_set=(validation[FEATURES], validation[TARGET]),
            early_stopping_rounds=PATIENCE,
            use_best_model=True,
        )
        validation_mae = regression_metrics(
            validation[TARGET], predict_usage(model, validation)
        )["mae"]
        trials.append(
            {
                "parameters": parameters,
                "trees": model.tree_count_,
                "validation_mae": validation_mae,
            }
        )
        print(
            f"{parameters} | {model.tree_count_} trees | validation MAE {validation_mae:.4f}",
            flush=True,
        )

    return sorted(trials, key=lambda trial: (trial["validation_mae"], trial["trees"]))


def load_dataset():
    frame = pd.read_csv(DATASET, dtype={"target_month": str})
    month = frame["target_month"]
    if not month.str.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", na=False).all():
        raise ValueError("Expected target_month values in YYYY-MM format.")
    values = frame[FEATURES + [TARGET]].to_numpy(dtype=float)
    if not np.isfinite(values).all() or (values < 0).any():
        raise ValueError("Usage readings must be finite and nonnegative.")
    return frame


def split_dataset(frame):
    month = frame["target_month"]
    training = frame.loc[month < VALIDATION_START]
    validation = frame.loc[(month >= VALIDATION_START) & (month < TEST_START)]
    test = frame.loc[month >= TEST_START]
    if any(split.empty for split in (training, validation, test)):
        raise ValueError("Training, validation, and test must each have data.")
    return {
        "training": training,
        "validation": validation,
        "refit": frame.loc[month < TEST_START],
        "test": test,
    }


def fit_selected_model(selected, refit_data):
    final_model = build_model(selected["parameters"], selected["trees"])
    final_model.fit(refit_data[FEATURES], refit_data[TARGET])
    return final_model


def evaluate_model(final_model, test):
    predictions = predict_usage(final_model, test)
    scores = {
        "baseline": regression_metrics(test[TARGET], test["usage_lag_1"]),
        "catboost": regression_metrics(test[TARGET], predictions),
    }
    by_month = {}
    for target_month in sorted(test["target_month"].unique()):
        mask = test["target_month"].eq(target_month)
        subset = test.loc[mask]
        by_month[target_month] = {
            "rows": len(subset),
            "baseline": regression_metrics(subset[TARGET], subset["usage_lag_1"]),
            "catboost": regression_metrics(subset[TARGET], predictions[mask.to_numpy()]),
        }
    return predictions, scores, by_month


def save_artifacts(final_model, splits, trials, scores, by_month):
    validation = splits["validation"]
    MODEL_DIR.mkdir(exist_ok=True)
    final_model.save_model(str(MODEL_DIR / "electricity_catboost.cbm"))
    evaluation = {
        "dataset_sha256": sha256(DATASET.read_bytes()).hexdigest(),
        "features": FEATURES,
        "target": TARGET,
        "prediction_floor": 0,
        "baseline": "Predict the most recent month's recorded usage (usage_lag_1).",
        "test_protocol": (
            "Evaluate one month ahead with the preceding three actual readings. "
            "No test targets are used for model fitting or tuning."
        ),
        "model_rationale": (
            "Boosted decision trees can learn nonlinear relationships between the three "
            "past usage readings and the following month's usage."
        ),
        "splits": {name: split_summary(split) for name, split in splits.items()},
        "tuning": {
            "objective": "MAE",
            "selection_metric": "validation MAE",
            "max_trees": MAX_TREES,
            "early_stopping_rounds": PATIENCE,
            "random_seed": SEED,
            "validation_baseline_mae": regression_metrics(
                validation[TARGET], validation["usage_lag_1"]
            )["mae"],
            "selected": trials[0],
            "trials": trials,
        },
        "test_metrics": scores,
        "test_metrics_by_month": by_month,
    }
    (MODEL_DIR / "evaluation.json").write_text(
        json.dumps(evaluation, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )


def main():
    splits = split_dataset(load_dataset())
    for name, split in splits.items():
        print(f"{name.title()}: {len(split):,} rows", flush=True)
    trials = tune_model(splits["training"], splits["validation"])
    final_model = fit_selected_model(trials[0], splits["refit"])
    _, scores, by_month = evaluate_model(final_model, splits["test"])
    save_artifacts(final_model, splits, trials, scores, by_month)
    for name, metrics in scores.items():
        print(
            f"Test {name}: MAE {metrics['mae']:.4f}, "
            f"RMSE {metrics['rmse']:.4f}, R2 {metrics['r2']:.4f}"
        )


if __name__ == "__main__":
    main()
