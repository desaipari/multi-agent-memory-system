#!/usr/bin/env python3
"""
Prepare the UCI Incident Management Process Enriched Event Log for VeriMem.

Default behavior:
  - reads demo_data/incident_event_log.csv (or --input)
  - selects a small, reproducible set of incidents with at least 3 events
  - chooses earliest, middle, and latest event snapshots to simulate
    Intake, Delivery, and Billing/Ops observations
  - writes three clean CSV files
  - does NOT upload anything unless --upload is supplied

Example from the project root:
  python demo_data/preprocess_uci_for_verimem.py --max-incidents 20
  python demo_data/preprocess_uci_for_verimem.py --max-incidents 20 --upload

This creates simulated agent perspectives from one event log. It does not
mean the original dataset was collected independently from three agents.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

import pandas as pd
import requests


SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_INPUT = SCRIPT_DIR / "incident_event_log.csv"
DEFAULT_OUTPUT = SCRIPT_DIR / "preprocessed_verimem"
DEFAULT_API = "http://127.0.0.1:8000"

# These are the fields the current VeriMem CSV-ingestion code understands.
FIELD_TO_FACT_TYPE = {
    "incident_state": "state",
    "priority": "priority",
    "assignment_group": "assignment_group",
    "category": "category",
    "urgency": "urgency",
    "impact": "impact",
    "opened_at": "opened_date",
    "resolved_by": "resolved_by",
}

# Keep these agent IDs consistent with the existing project pipeline.
SOURCES = [
    ("intake", "intake_agent", "direct", "ticket_intake_clean.csv"),
    ("delivery", "delivery_agent", "direct", "monitoring_logs_clean.csv"),
    ("billing", "billing_agent", "inferred", "field_reports_clean.csv"),
]

MISSING_MARKERS = {"", "?", "nan", "none", "null", "na", "n/a", "<na>"}
VARIATION_FIELDS = [
    "incident_state",
    "priority",
    "assignment_group",
    "urgency",
    "impact",
]


def clean_cell(value: Any) -> str:
    """Trim strings and convert common dataset missing markers to empty text."""
    if value is None:
        return ""
    try:
        if pd.isna(value):
            return ""
    except (TypeError, ValueError):
        pass

    result = str(value).strip()
    if result.lower() in MISSING_MARKERS:
        return ""
    return result


def parse_datetime_series(series: pd.Series) -> pd.Series:
    """Parse mixed UCI timestamp formats, returning NaT for invalid values."""
    text = series.astype("string").str.strip()

    # pandas >= 2 supports format='mixed'. Fall back for older versions.
    try:
        parsed = pd.to_datetime(
            text, errors="coerce", dayfirst=True, format="mixed"
        )
    except (TypeError, ValueError):
        parsed = pd.to_datetime(text, errors="coerce", dayfirst=True)

    # Some older pandas versions may not parse mixed formats with format='mixed'.
    if parsed.notna().sum() == 0 and text.notna().sum() > 0:
        parsed = pd.to_datetime(text, errors="coerce", dayfirst=True)

    return parsed


def timestamp_to_iso(value: Any) -> str:
    """Convert a parsed timestamp to an ISO string suitable for the FastAPI API."""
    if value is None or pd.isna(value):
        return ""
    stamp = pd.Timestamp(value)
    if stamp.tzinfo is not None:
        stamp = stamp.tz_convert(None)
    return stamp.strftime("%Y-%m-%dT%H:%M:%S")


def load_and_prepare(input_path: Path) -> tuple[pd.DataFrame, str]:
    if not input_path.exists():
        raise FileNotFoundError(
            f"Input CSV not found: {input_path}\n"
            "Use --input to point to the downloaded UCI CSV file."
        )

    df = pd.read_csv(input_path, low_memory=False)
    if df.empty:
        raise ValueError("The input CSV has no data rows.")

    df.columns = [str(c).strip().lower() for c in df.columns]

    id_col = next(
        (c for c in ["number", "incident_id", "id", "sys_id"] if c in df.columns),
        None,
    )
    if id_col is None:
        raise ValueError(
            "Could not find an incident ID column. "
            f"Available columns: {list(df.columns)}"
        )

    # Preserve original row order as a fallback if a timestamp is missing.
    df["_source_row_order"] = range(len(df))
    df[id_col] = df[id_col].map(clean_cell)
    df = df[df[id_col] != ""].copy()

    if df.empty:
        raise ValueError("No rows with a usable incident ID were found.")

    # Normalize the fields that will be passed to VeriMem.
    for col in FIELD_TO_FACT_TYPE:
        if col in df.columns:
            df[col] = df[col].map(clean_cell)
        else:
            df[col] = ""

    # Parse the event time, preferring the time of the update itself.
    event_time = pd.Series(pd.NaT, index=df.index, dtype="datetime64[ns]")
    for col in ["sys_updated_at", "sys_created_at", "opened_at"]:
        if col in df.columns:
            parsed = parse_datetime_series(df[col])
            event_time = event_time.fillna(parsed)
    df["_event_time"] = event_time

    # Parse opened_at separately so the stored fact value is consistently formatted.
    if "opened_at" in df.columns:
        df["_opened_time"] = parse_datetime_series(df["opened_at"])
    else:
        df["_opened_time"] = pd.NaT

    # Sort each incident's events by timestamp; keep source row order as a fallback.
    df = df.sort_values(
        ["_event_time", "_source_row_order"],
        na_position="last",
        kind="stable",
    )

    return df, id_col


def has_relevant_variation(group: pd.DataFrame) -> bool:
    for col in VARIATION_FIELDS:
        if col not in group.columns:
            continue
        values = group[col].replace("", pd.NA).dropna().nunique()
        if values > 1:
            return True
    return False


def build_source_views(
    df: pd.DataFrame, id_col: str, max_incidents: int, skip_incidents: int = 0
) -> dict[str, pd.DataFrame]:
    eligible_ids: list[str] = []
    fallback_ids: list[str] = []

    # Iterate in a stable order. Prefer incidents with at least three events and
    # at least one change in a field relevant to conflict demonstration.
    for incident_id, group in df.groupby(id_col, sort=False):
        if len(group) < 3:
            continue
        fallback_ids.append(incident_id)
        if has_relevant_variation(group):
            eligible_ids.append(incident_id)

    if not eligible_ids:
        print(
            "WARNING: No incidents with relevant field changes were found. "
            "Using incidents with at least three events instead."
        )
        eligible_ids = fallback_ids

    selected_ids = eligible_ids[skip_incidents:skip_incidents + max_incidents]
    if not selected_ids:
        raise ValueError(
            "No incidents with at least three event rows were found. "
            "Check that this is the UCI event-log CSV."
        )

    print(f"Unique incidents in source: {df[id_col].nunique():,}")
    print(f"Eligible incidents with 3+ events: {len(eligible_ids):,}")
    print(f"Skipped first eligible incidents: {skip_incidents:,}")
    print(f"Selected for this batch: {len(selected_ids):,}")

    output_rows: dict[str, list[dict[str, str]]] = {
        "intake": [],
        "delivery": [],
        "billing": [],
    }

    for incident_id in selected_ids:
        group = df[df[id_col] == incident_id].sort_values(
            ["_event_time", "_source_row_order"],
            na_position="last",
            kind="stable",
        )
        n = len(group)

        # Three snapshots from the same event history simulate three agent views.
        chosen = [
            group.iloc[0],       # earliest snapshot
            group.iloc[n // 2],  # middle snapshot
            group.iloc[-1],      # latest snapshot
        ]

        for (source_key, _agent_id, _extraction, _filename), row in zip(
            SOURCES, chosen
        ):
            record: dict[str, str] = {"number": clean_cell(row[id_col])}

            for col in FIELD_TO_FACT_TYPE:
                value = clean_cell(row.get(col, ""))
                if col == "opened_at":
                    parsed_opened = row.get("_opened_time", pd.NaT)
                    record[col] = timestamp_to_iso(parsed_opened) or value
                else:
                    record[col] = value

            record["observed_at"] = timestamp_to_iso(row.get("_event_time", pd.NaT))
            output_rows[source_key].append(record)

    columns = ["number", *FIELD_TO_FACT_TYPE.keys(), "observed_at"]
    return {
        source_key: pd.DataFrame(rows, columns=columns)
        for source_key, rows in output_rows.items()
    }


def upload_source(
    csv_path: Path,
    agent_id: str,
    extraction_type: str,
    api_base: str,
) -> dict[str, int]:
    """Write each non-missing field through the existing /memory/write endpoint."""
    frame = pd.read_csv(csv_path, dtype=str, keep_default_na=False)
    stats = {"facts_written": 0, "conflicts_detected": 0, "errors": 0, "skipped": 0}
    errors_shown = 0

    for _, row in frame.iterrows():
        entity = clean_cell(row.get("number", ""))
        if not entity:
            stats["skipped"] += 1
            continue

        observed_at = clean_cell(row.get("observed_at", ""))

        for col, fact_type in FIELD_TO_FACT_TYPE.items():
            value = clean_cell(row.get(col, ""))
            if not value:
                stats["skipped"] += 1
                continue

            payload = {
                "entity": entity,
                "fact_type": fact_type,
                "value": value,
                "agent_id": agent_id,
                "extraction_type": extraction_type,
                "source_file": csv_path.name,
            }
            if observed_at:
                payload["observed_at"] = observed_at

            try:
                response = requests.post(
                    f"{api_base.rstrip('/')}/memory/write",
                    json=payload,
                    timeout=30,
                )
                if 200 <= response.status_code < 300:
                    stats["facts_written"] += 1
                    try:
                        data = response.json()
                    except ValueError:
                        data = {}
                    if data.get("contradiction_detected"):
                        stats["conflicts_detected"] += 1
                else:
                    stats["errors"] += 1
                    if errors_shown < 5:
                        print(
                            f"  API error {response.status_code} for "
                            f"{entity}/{fact_type}: {response.text[:250]}"
                        )
                        errors_shown += 1
            except requests.RequestException as exc:
                stats["errors"] += 1
                if errors_shown < 5:
                    print(f"  Request failed for {entity}/{fact_type}: {exc}")
                    errors_shown += 1

    return stats


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Preprocess the UCI incident event log for the VeriMem demo."
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=DEFAULT_INPUT,
        help=f"Path to the raw UCI CSV (default: {DEFAULT_INPUT})",
    )
    parser.add_argument(
        "--output-dir",
        type=Path,
        default=DEFAULT_OUTPUT,
        help=f"Folder for clean output CSVs (default: {DEFAULT_OUTPUT})",
    )
    parser.add_argument(
        "--max-incidents",
        type=int,
        default=20,
        help="Maximum incidents to prepare; start small for the dashboard demo (default: 20).",
    )
    parser.add_argument(
        "--skip-incidents",
        type=int,
        default=0,
        help="Skip this many eligible incidents before selecting the new batch.",
    )
    parser.add_argument(
        "--api",
        default=DEFAULT_API,
        help=f"FastAPI base URL (default: {DEFAULT_API})",
    )
    parser.add_argument(
        "--upload",
        action="store_true",
        help="Also upload the prepared rows to the running VeriMem API.",
    )
    args = parser.parse_args()

    if args.skip_incidents < 0:
        print("--skip-incidents cannot be negative.")
        return 2

    if args.max_incidents < 1:
        print("--max-incidents must be at least 1.")
        return 2

    try:
        df, id_col = load_and_prepare(args.input)
        views = build_source_views(df, id_col, args.max_incidents, args.skip_incidents)
    except Exception as exc:
        print(f"ERROR: {exc}")
        return 1

    args.output_dir.mkdir(parents=True, exist_ok=True)

    path_by_source: dict[str, Path] = {}
    print("\nPrepared CSVs:")
    for source_key, _agent_id, _extraction, filename in SOURCES:
        output_path = args.output_dir / filename
        views[source_key].to_csv(output_path, index=False)
        path_by_source[source_key] = output_path
        print(
            f"  {output_path} — {len(views[source_key])} rows, "
            f"{len(views[source_key].columns)} columns"
        )

    print("\nCleaning applied:")
    print("  - trimmed whitespace")
    print("  - converted ?, NaN, None and similar markers to blanks")
    print("  - parsed event timestamps and added observed_at")
    print("  - selected earliest/middle/latest snapshots for each incident")
    print("  - retained only fields supported by the current VeriMem CSV writer")
    print("  - left the original input file unchanged")

    if not args.upload:
        print("\nPreprocessing only; nothing was uploaded.")
        print("Inspect the CSVs, then run the same command with --upload once.")
        return 0

    try:
        health = requests.get(f"{args.api.rstrip('/')}/memory/health", timeout=5)
        health.raise_for_status()
    except requests.RequestException as exc:
        print(f"\nERROR: Cannot reach VeriMem API at {args.api}: {exc}")
        print("Start the FastAPI memory service, then retry with --upload.")
        return 1

    print(f"\nUploading to {args.api}")
    print("WARNING: This writes new records into the connected database.")
    print("Do not rerun --upload unless you intend to add the observations again.")

    total = {"facts_written": 0, "conflicts_detected": 0, "errors": 0, "skipped": 0}
    for source_key, agent_id, extraction_type, _filename in SOURCES:
        path = path_by_source[source_key]
        print(f"\nUploading {path.name} as {agent_id} ({extraction_type})...")
        stats = upload_source(path, agent_id, extraction_type, args.api)
        print(
            f"  Written: {stats['facts_written']}; "
            f"conflict responses: {stats['conflicts_detected']}; "
            f"errors: {stats['errors']}; skipped empty fields: {stats['skipped']}"
        )
        for key in total:
            total[key] += stats[key]

    print("\nUpload summary")
    print(f"  Facts written: {total['facts_written']}")
    print(f"  Responses reporting conflicts: {total['conflicts_detected']}")
    print(f"  Errors: {total['errors']}")
    print(f"  Skipped empty fields/rows: {total['skipped']}")

    if total["errors"]:
        print("Some writes failed. Review the API errors above before retrying.")
        return 1

    print("Upload completed. Refresh the dashboard to inspect the stored records.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
