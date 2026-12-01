"""Build the forecasting dataset from the public monthly RECON-SL CSV."""

import csv
from datetime import date
from decimal import Decimal
from pathlib import Path


DATA_DIR = Path(__file__).resolve().parents[1] / "data"
SOURCE = DATA_DIR / "raw" / "non_smart_meter_data.csv"
OUTPUT = DATA_DIR / "kaggle" / "sri_lanka_monthly_electricity_forecasting.csv"
FIELDS = (
    "target_month",
    "usage_lag_1",
    "usage_lag_2",
    "usage_lag_3",
    "target_usage",
)


def main():
    readings = {}
    with SOURCE.open(encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source):
            month = date.fromisoformat(row["month"])
            month_index = month.year * 12 + month.month - 1
            key = (row["household_ID"], month_index)
            if key in readings:
                raise ValueError(f"Duplicate household-month record for {month}")

            raw_usage = row["consumption"].strip()
            usage = Decimal(raw_usage.replace(",", "")) if raw_usage else None
            if usage is not None and (not usage.is_finite() or usage < 0):
                raise ValueError(f"Invalid usage reading for {month}: {raw_usage!r}")
            readings[key] = usage

    examples = []
    for (household, month_index), target_usage in readings.items():
        previous = [readings.get((household, month_index - lag)) for lag in (1, 2, 3)]
        if target_usage is None or None in previous:
            continue
        year, month = divmod(month_index, 12)
        target_month = f"{year:04d}-{month + 1:02d}"
        examples.append((target_month, *previous, target_usage))

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT.open("w", encoding="utf-8", newline="") as target:
        writer = csv.writer(target, lineterminator="\n")
        writer.writerow(FIELDS)
        writer.writerows(sorted(examples))

    print(f"Wrote {len(examples):,} examples to {OUTPUT}")


if __name__ == "__main__":
    main()
