"""
Data contracts for the SDK using pandera.
Pandera validates DataFrames (tabular data) at the boundary
There are two schemas:

1. CHIP_SPEC_SCHEMA  — for a DataFrame of chip specifications (e.g., a user's
   fleet inventory or a custom benchmark dataset). Required: model, tdp_w.
   Optional: performance_score, core_count, memory_gb.

2. RESULT_SCHEMA — for validating a DataFrame of ExternalityResult outputs
   before writing to a file/dashboard. Ensures no negative emissions etc.

Usage:
    from externality_tool.schemas import validate_chip_specs
    validated_df = validate_chip_specs(my_df)
"""
from __future__ import annotations

import pandas as pd
import pandera.pandas as pa
from pandera import Check

# Schema 1: Chip Specifications
# Use this when you have a table of chips you want to analyse.
CHIP_SPEC_SCHEMA = pa.DataFrameSchema(
    name="ChipSpecifications",
    columns={
        # The chip or system name — purely for labelling results
        "model": pa.Column(
            str,
            nullable=False,
            checks=Check.str_length(min_value=1, max_value=200),
            coerce=True,
            description="Chip or system name (e.g. 'NVIDIA H100 SXM5')",
        ),
        # Thermal Design Power in watts — the key column for energy calculations
        "tdp_w": pa.Column(
            float,
            nullable=False,
            checks=[
                Check.greater_than(0, error="TDP must be positive"),
                Check.less_than_or_equal_to(
                    10_000, error="TDP above 10kW seems wrong — check your units"
                ),
            ],
            coerce=True,
            description="Thermal Design Power in watts",
        ),
        # Optional: a benchmark score for enoughness analysis
        "performance_score": pa.Column(
            float,
            nullable=True,
            required=False,
            checks=Check.greater_than(0, ignore_na=True),
            coerce=True,
            description="Benchmark score (arbitrary units, higher = faster)",
        ),
        # Optional: physical core count
        "core_count": pa.Column(
            float,
            nullable=True,
            required=False,
            checks=Check.greater_than_or_equal_to(1, ignore_na=True),
            coerce=True,
            description="Physical core count",
        ),
        # Optional: DRAM capacity in GB
        "memory_gb": pa.Column(
            float,
            nullable=True,
            required=False,
            checks=Check.greater_than_or_equal_to(0, ignore_na=True),
            coerce=True,
            description="DRAM capacity in GB (for energy model memory term)",
        ),
    },
    strict=False,      # extra columns are allowed and passed through
    coerce=True,
)

# Schema 2: Emissions Results
# Validates a DataFrame of ExternalityResult objects before persisting.
RESULT_SCHEMA = pa.DataFrameSchema(
    name="EmissionsResults",
    columns={
        "chip_name": pa.Column(str, nullable=False, coerce=True),
        "energy_kwh": pa.Column(
            float,
            nullable=False,
            checks=Check.greater_than_or_equal_to(0),
            coerce=True,
        ),
        "emissions_kg_co2e": pa.Column(
            float,
            nullable=False,
            checks=Check.greater_than_or_equal_to(0),
            coerce=True,
        ),
        "electricity_cost_usd": pa.Column(
            float,
            nullable=False,
            checks=Check.greater_than_or_equal_to(0),
            coerce=True,
        ),
        "total_cost_usd": pa.Column(
            float,
            nullable=False,
            checks=Check.greater_than_or_equal_to(0),
            coerce=True,
        ),
    },
    strict=False,
    coerce=True,
)

# Helper functions
def validate_chip_specs(df: pd.DataFrame) -> pd.DataFrame:
    """
    Validate a DataFrame of chip specifications.

    Raises a pandera.errors.SchemaErrors with a clear per-column breakdown
    if any rows fail validation.

    Args:
        df: DataFrame with at minimum 'model' and 'tdp_w' columns.

    Returns:
        The same DataFrame, with types coerced to their correct forms.

    Example:
        import pandas as pd
        from externality_tool.schemas import validate_chip_specs

        df = pd.DataFrame({
            "model": ["NVIDIA H100", "Intel Xeon W9-3595X"],
            "tdp_w": [700, 350],
        })
        validated = validate_chip_specs(df)
    """
    return CHIP_SPEC_SCHEMA.validate(df)


def validate_results(df: pd.DataFrame) -> pd.DataFrame:
    """
    Validate a DataFrame of ExternalityResult outputs before saving.

    Args:
        df: DataFrame produced by ExternalityCalculator (e.g., from
            [result.to_dict() for result in results]).

    Returns:
        Validated DataFrame.
    """
    return RESULT_SCHEMA.validate(df)
