"""Record VoltCast's completed training and evaluation in local MLflow."""

import json
from importlib.metadata import version
from uuid import uuid4

import mlflow
import mlflow.catboost
from mlflow.models import infer_signature

from scripts.train_electricity_model import MODEL_DIR, ROOT


EXPERIMENT = "VoltCast electricity forecasting"
TRACKING_DIR = ROOT / ".mlflow"


def log_experiment(model, input_example, shap_figures):
    """Log the existing evaluation, native CatBoost model, and SHAP figures."""
    TRACKING_DIR.mkdir(exist_ok=True)
    mlflow.set_tracking_uri(f"sqlite:///{(TRACKING_DIR / 'voltcast.db').as_posix()}")
    experiment = mlflow.get_experiment_by_name(EXPERIMENT)
    experiment_id = (
        experiment.experiment_id
        if experiment is not None
        else mlflow.create_experiment(
            EXPERIMENT, artifact_location=(TRACKING_DIR / "artifacts").as_uri()
        )
    )
    evaluation_file = MODEL_DIR / "evaluation.json"
    evaluation = json.loads(evaluation_file.read_text(encoding="utf-8"))
    tuning = evaluation["tuning"]
    batch = {
        "run_group": uuid4().hex,
        "dataset_sha256": evaluation["dataset_sha256"],
    }

    for rank, trial in enumerate(tuning["trials"], start=1):
        with mlflow.start_run(
            experiment_id=experiment_id,
            run_name=f"CatBoost tuning rank {rank}",
            tags={**batch, "stage": "tuning", "selected": str(rank == 1).lower()},
        ):
            mlflow.log_params({**trial["parameters"], "trees": trial["trees"]})
            mlflow.log_metric("validation_mae", trial["validation_mae"])

    selected = tuning["selected"]
    signature = infer_signature(input_example, model.predict(input_example))
    with mlflow.start_run(
        experiment_id=experiment_id,
        run_name="Selected CatBoost and last-month benchmark",
        tags={**batch, "stage": "holdout"},
    ) as run:
        mlflow.log_params(
            {
                **selected["parameters"],
                "trees": selected["trees"],
                "test_rows": evaluation["splits"]["test"]["rows"],
            }
        )
        mlflow.log_metric("validation_mae", selected["validation_mae"])
        mlflow.log_metrics(
            {
                f"{method}_test_{metric}": value
                for method, metrics in evaluation["test_metrics"].items()
                for metric, value in metrics.items()
                if value is not None
            }
        )
        mlflow.log_artifact(str(evaluation_file))
        for filename, figure in shap_figures.items():
            mlflow.log_figure(figure, f"shap/{filename}")
        logged_model = mlflow.catboost.log_model(
            model,
            name="voltcast-catboost",
            signature=signature,
            input_example=input_example,
            pip_requirements=[
                f"{package}=={version(package)}"
                for package in ("catboost", "numpy", "pandas", "mlflow")
            ],
            metadata={"app_prediction_floor": evaluation["prediction_floor"]},
        )
        return run.info.run_id, logged_model.model_uri
