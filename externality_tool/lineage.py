"""
externality_tool/lineage.py
────────────────────────────────────────────────────────────────────────────
Lightweight data lineage tracking.

OpenLineage standard (https://openlineage.io), this module
records every calculation the SDK performs as a structured event in a local
append-only log file (.lineage/events.ndjson).

Optional OpenLineage backend:
    Set OPENLINEAGE_URL in .env to route events to Marquez (local lineage UI)
    or any other OpenLineage-compatible catalog (Atlan, OpenMetadata, DataHub).

    Run Marquez locally (free):
        docker run -p 5001:5000 marquezproject/marquez-web:latest
        docker run -p 5000:5000 marquezproject/marquez:latest

Usage:
    from externality_tool.lineage import LineageTracker
    tracker = LineageTracker()
    tracker.record_calculation(job=job, result=result, carbon_source="UK ESO")
"""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Any, Optional

from loguru import logger

if TYPE_CHECKING:
    from .externalities import ComputeJob, ExternalityResult

# Optional OpenLineage client
_OL_AVAILABLE = False
try:
    from openlineage.client import OpenLineageClient
    from openlineage.client.run import (
        InputDataset, Job, OutputDataset, Run, RunEvent, RunState,
    )
    _OL_AVAILABLE = True
except ImportError:
    pass 

# Stable namespace UUID for deterministic job UUIDs
_NS = uuid.UUID("a7c0e2f1-3d4b-5e6a-8f90-b1c2d3e4f5a6")

class LineageTracker:
    """
    Records SDK calculations as structured lineage events.

    Creates a .lineage/ directory in the current working directory and appends
    one JSON event per calculation to .lineage/events.ndjson.

    Args:
        outdir:   Where to write the lineage log. Defaults to .lineage/ in cwd.
        enabled:  Set to False to completely disable tracking.
    """

    def __init__(
        self,
        outdir: Optional[Path] = None,
        enabled: bool = True,
    ) -> None:
        self.enabled = enabled
        self.outdir = Path(outdir) if outdir else Path.cwd() / ".lineage"
        self._log_path = self.outdir / "events.ndjson"
        self._ol_client: Optional[Any] = None

        if self.enabled:
            self.outdir.mkdir(parents=True, exist_ok=True)
            self._init_ol_client()

    def _init_ol_client(self) -> None:
        """Initialise OpenLineage client if URL is configured."""
        ol_url = os.environ.get("OPENLINEAGE_URL")
        if not ol_url or not _OL_AVAILABLE:
            return
        try:
            self._ol_client = OpenLineageClient(url=ol_url)
            logger.info(f"OpenLineage backend configured: {ol_url}")
        except Exception as exc:
            logger.debug(f"OpenLineage client init failed: {exc}")

    def _make_event(
        self,
        event_type: str,
        job_name: str,
        inputs: list[dict],
        outputs: list[dict],
        extra: dict,
    ) -> dict:
        """Build a lineage event dict."""
        return {
            "eventType": event_type,
            "eventTime": datetime.now(timezone.utc).isoformat(),
            "run": {
                "runId": str(uuid.uuid4()),
                "facets": extra,
            },
            "job": {
                "namespace": "chip-externality-tool",
                "name": job_name,
                "jobId": str(uuid.uuid5(_NS, job_name)),
            },
            "inputs": inputs,
            "outputs": outputs,
        }

    def _append_to_log(self, event: dict) -> None:
        """Append a single event to the NDJSON log file."""
        try:
            with self._log_path.open("a", encoding="utf-8") as fh:
                fh.write(json.dumps(event, default=str) + "\n")
        except Exception as exc:
            logger.debug(f"Lineage write failed: {exc}")

    def record_calculation(
        self,
        job: "ComputeJob",
        result: "ExternalityResult",
    ) -> None:
        """
        Record a single ExternalityCalculator.analyse() call as a lineage event.

        Args:
            job:    The ComputeJob that was analysed.
            result: The ExternalityResult that was produced.
        """
        if not self.enabled:
            return

        event = self._make_event(
            event_type="COMPLETE",
            job_name=f"analyse/{job.chip_name.replace(' ', '_')}",
            inputs=[
                {
                    "namespace": "chip-specs",
                    "name": job.chip_name,
                    "facets": {
                        "tdp_w": job.tdp_w,
                        "runtime_hours": job.runtime_hours,
                        "utilisation": job.utilisation,
                        "data_centre": job.data_centre,
                    },
                },
                {
                    "namespace": "carbon-intensity",
                    "name": result.carbon_source,
                    "facets": {
                        "intensity_g_per_kwh": result.carbon_intensity_g_kwh,
                        "is_live": result.carbon_is_live,
                    },
                },
            ],
            outputs=[
                {
                    "namespace": "externality-results",
                    "name": f"result/{job.chip_name.replace(' ', '_')}",
                    "facets": {
                        "energy_kwh": result.energy_kwh,
                        "emissions_kg_co2e": result.emissions_kg_co2e,
                        "electricity_cost_usd": result.electricity_cost_usd,
                        "total_cost_usd": result.total_cost_usd,
                    },
                }
            ],
            extra={
                "chip_name": job.chip_name,
                "energy_kwh": result.energy_kwh,
                "emissions_kg_co2e": result.emissions_kg_co2e,
            },
        )

        self._append_to_log(event)

        # If OpenLineage client is configured, emit there too
        if self._ol_client and _OL_AVAILABLE:
            self._emit_openlineage(event)

    def record_comparison(
        self,
        job_a: "ComputeJob",
        job_b: "ComputeJob",
        comparison: dict,
    ) -> None:
        """Record a two-chip comparison event."""
        if not self.enabled:
            return

        event = self._make_event(
            event_type="COMPLETE",
            job_name=f"compare/{job_a.chip_name.replace(' ', '_')}_vs_{job_b.chip_name.replace(' ', '_')}",
            inputs=[
                {"namespace": "chip-specs", "name": job_a.chip_name},
                {"namespace": "chip-specs", "name": job_b.chip_name},
            ],
            outputs=[
                {
                    "namespace": "comparison-results",
                    "name": "avoidable_externality",
                    "facets": comparison,
                }
            ],
            extra=comparison,
        )
        self._append_to_log(event)

    def _emit_openlineage(self, event_dict: dict) -> None:
        """Forward a local event dict to the configured OpenLineage backend."""
        try:
            # Build a minimal RunEvent compatible with OpenLineage
            run_event = RunEvent(
                eventType=RunState.COMPLETE,
                eventTime=event_dict["eventTime"],
                run=Run(runId=event_dict["run"]["runId"]),
                job=Job(
                    namespace=event_dict["job"]["namespace"],
                    name=event_dict["job"]["name"],
                ),
                producer="chip-externality-tool",
                inputs=[],
                outputs=[],
            )
            self._ol_client.emit(run_event)
        except Exception as exc:
            logger.debug(f"OpenLineage emit failed: {exc}")

    def get_history(self) -> list[dict]:
        """
        Load all lineage events from the log file.

        Returns:
            List of event dicts, in chronological order.
            Returns an empty list if no events have been recorded.
        """
        if not self._log_path.exists():
            return []
        events = []
        with self._log_path.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if line:
                    try:
                        events.append(json.loads(line))
                    except json.JSONDecodeError:
                        pass
        return events

    def summary(self) -> str:
        """Return a one-line summary of the lineage log."""
        events = self.get_history()
        if not events:
            return f"No events recorded. Log: {self._log_path}"
        return (
            f"{len(events)} lineage event(s) recorded → {self._log_path}\n"
            f"Most recent: {events[-1]['job']['name']} "
            f"at {events[-1]['eventTime']}"
        )
