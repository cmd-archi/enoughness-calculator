"""
tests/test_sdk.py
────────────────────────────────────────────────────────────────────────────
Tests for the chip-externality-tool SDK.

These tests cover:
    - ComputeJob validation
    - Energy model (pure functions)
    - Enoughness score
    - ExternalityCalculator (offline — no API calls)
    - ComparisonResult
    - Schema validation
    - Lineage tracking

Run with:
    pytest tests/test_sdk.py -v
"""
import json
from pathlib import Path

import pandas as pd
import pytest

from externality_tool import (
    ComputeJob,
    ExternalityCalculator,
    enoughness_score,
    validate_chip_specs,
    CARBON_PRESETS,
)
from externality_tool.energy import (
    compute_energy_kwh,
    compute_emissions_kg_co2e,
    compute_electricity_cost_usd,
    compute_social_cost_usd,
)
from externality_tool.lineage import LineageTracker


# ── ComputeJob validation ─────────────────────────────────────────────────────

class TestComputeJob:
    def test_valid_job(self):
        job = ComputeJob(chip_name="Test Chip", tdp_w=100, runtime_hours=1)
        assert job.chip_name == "Test Chip"
        assert job.tdp_w == 100
        assert job.runtime_hours == 1

    def test_empty_chip_name_raises(self):
        with pytest.raises(ValueError, match="chip_name"):
            ComputeJob(chip_name="", tdp_w=100, runtime_hours=1)

    def test_negative_tdp_raises(self):
        with pytest.raises(ValueError, match="tdp_w"):
            ComputeJob(chip_name="X", tdp_w=-10, runtime_hours=1)

    def test_zero_tdp_raises(self):
        with pytest.raises(ValueError, match="tdp_w"):
            ComputeJob(chip_name="X", tdp_w=0, runtime_hours=1)

    def test_invalid_utilisation_raises(self):
        with pytest.raises(ValueError, match="utilisation"):
            ComputeJob(chip_name="X", tdp_w=100, runtime_hours=1, utilisation=1.5)

    def test_zero_utilisation_raises(self):
        with pytest.raises(ValueError, match="utilisation"):
            ComputeJob(chip_name="X", tdp_w=100, runtime_hours=1, utilisation=0.0)

    def test_negative_memory_raises(self):
        with pytest.raises(ValueError, match="memory_gb"):
            ComputeJob(chip_name="X", tdp_w=100, runtime_hours=1, memory_gb=-1)

    def test_defaults(self):
        job = ComputeJob(chip_name="X", tdp_w=100, runtime_hours=1)
        assert job.utilisation == 1.0
        assert job.memory_gb == 0.0
        assert job.performance_score is None


# ── Energy model ──────────────────────────────────────────────────────────────

class TestEnergyModel:
    def test_basic_energy(self):
        # 100 W, 10 h, PUE=1.0 (laptop), no memory → 1.0 kWh
        energy = compute_energy_kwh(
            tdp_w=100, runtime_hours=10, utilisation=1.0, pue="laptop", memory_gb=0
        )
        assert abs(energy - 1.0) < 1e-9

    def test_pue_multiplier(self):
        # PUE=2.0 should double the energy
        e1 = compute_energy_kwh(tdp_w=100, runtime_hours=1, pue=1.0)
        e2 = compute_energy_kwh(tdp_w=100, runtime_hours=1, pue=2.0)
        assert abs(e2 - 2 * e1) < 1e-9

    def test_utilisation_scales(self):
        e_full = compute_energy_kwh(tdp_w=100, runtime_hours=1, utilisation=1.0, pue=1.0)
        e_half = compute_energy_kwh(tdp_w=100, runtime_hours=1, utilisation=0.5, pue=1.0)
        assert abs(e_half - 0.5 * e_full) < 1e-9

    def test_memory_adds_energy(self):
        e_no_mem = compute_energy_kwh(tdp_w=100, runtime_hours=1, pue=1.0, memory_gb=0)
        e_with_mem = compute_energy_kwh(tdp_w=100, runtime_hours=1, pue=1.0, memory_gb=80)
        assert e_with_mem > e_no_mem

    def test_emissions_scale_with_intensity(self):
        e_kg_low = compute_emissions_kg_co2e(energy_kwh=1.0, carbon_intensity_g_per_kwh=100)
        e_kg_high = compute_emissions_kg_co2e(energy_kwh=1.0, carbon_intensity_g_per_kwh=500)
        assert e_kg_high == 5 * e_kg_low

    def test_electricity_cost(self):
        cost = compute_electricity_cost_usd(energy_kwh=10.0, price_usd_per_kwh=0.10)
        assert abs(cost - 1.0) < 1e-9

    def test_social_cost_preset(self):
        scc = compute_social_cost_usd(emissions_kg_co2e=1.0, scc="epa_high")
        # epa_high = $290/tonne = $0.29/kg
        assert abs(scc - 0.29) < 1e-6

    def test_unknown_pue_preset_raises(self):
        with pytest.raises(ValueError, match="Unknown preset"):
            compute_energy_kwh(tdp_w=100, runtime_hours=1, pue="nonexistent_dc")


# ── Enoughness score ──────────────────────────────────────────────────────────

class TestEnoughnessScore:
    def test_exact_fit_is_highest(self):
        # A chip that scores exactly the target at minimal TDP should score well
        e = enoughness_score(actual_score=100, target_score=100, tdp_w=100)
        assert e > 0

    def test_overshoot_penalised(self):
        # A chip scoring 2× the target at higher TDP should score lower
        # than one that scores exactly the target at lower TDP
        e_exact = enoughness_score(actual_score=100, target_score=100, tdp_w=100)
        # Higher score but requires higher TDP — should be penalised
        e_over = enoughness_score(actual_score=200, target_score=100, tdp_w=250)
        assert e_exact > e_over

    def test_high_tdp_penalised(self):
        # Same score, higher TDP should score lower
        e_efficient = enoughness_score(actual_score=100, target_score=100, tdp_w=100)
        e_wasteful = enoughness_score(actual_score=100, target_score=100, tdp_w=400)
        assert e_efficient > e_wasteful

    def test_invalid_target_raises(self):
        with pytest.raises(ValueError):
            enoughness_score(actual_score=100, target_score=0, tdp_w=100)


# ── ExternalityCalculator ─────────────────────────────────────────────────────

class TestExternalityCalculator:
    """Tests run in offline mode — uses static presets, no API calls."""

    def test_analyse_returns_result(self):
        calc = ExternalityCalculator(region="france", track_lineage=False)
        job = ComputeJob(chip_name="Test GPU", tdp_w=700, runtime_hours=1)
        result = calc.analyse(job)
        assert result.energy_kwh > 0
        assert result.emissions_kg_co2e > 0
        assert result.electricity_cost_usd > 0
        assert result.total_cost_usd > 0

    def test_higher_tdp_means_more_energy(self):
        calc = ExternalityCalculator(region="us", track_lineage=False)
        job_low = ComputeJob("Low TDP", tdp_w=100, runtime_hours=1)
        job_high = ComputeJob("High TDP", tdp_w=700, runtime_hours=1)
        result_low = calc.analyse(job_low)
        result_high = calc.analyse(job_high)
        assert result_high.energy_kwh > result_low.energy_kwh

    def test_cleaner_grid_means_less_emissions(self):
        job = ComputeJob("Test", tdp_w=700, runtime_hours=1)
        calc_france = ExternalityCalculator(region="france", track_lineage=False)
        calc_india = ExternalityCalculator(region="india", track_lineage=False)
        r_france = calc_france.analyse(job)
        r_india = calc_india.analyse(job)
        assert r_india.emissions_kg_co2e > r_france.emissions_kg_co2e

    def test_compare_returns_comparison(self):
        calc = ExternalityCalculator(region="us", track_lineage=False)
        job_a = ComputeJob("Chip A", tdp_w=700, runtime_hours=1)
        job_b = ComputeJob("Chip B", tdp_w=350, runtime_hours=1)
        comparison = calc.compare(job_a, job_b)
        assert comparison.avoidable_emissions_kg > 0
        assert comparison.recommended_chip == "Chip B"
        assert comparison.higher_emissions_chip == "Chip A"

    def test_enoughness_computed_when_scores_given(self):
        calc = ExternalityCalculator(region="uk", track_lineage=False)
        job = ComputeJob(
            chip_name="Test", tdp_w=100, runtime_hours=1,
            performance_score=200, performance_target=100,
        )
        result = calc.analyse(job)
        assert result.enoughness is not None

    def test_enoughness_none_without_scores(self):
        calc = ExternalityCalculator(region="uk", track_lineage=False)
        job = ComputeJob("Test", tdp_w=100, runtime_hours=1)
        result = calc.analyse(job)
        assert result.enoughness is None

    def test_to_dict_has_expected_keys(self):
        calc = ExternalityCalculator(region="us", track_lineage=False)
        job = ComputeJob("Test", tdp_w=100, runtime_hours=1)
        d = calc.analyse(job).to_dict()
        for key in ["chip_name", "energy_kwh", "emissions_kg_co2e", "total_cost_usd"]:
            assert key in d

    def test_save_creates_json(self, tmp_path):
        calc = ExternalityCalculator(region="us", track_lineage=False)
        job = ComputeJob("Test", tdp_w=100, runtime_hours=1)
        result = calc.analyse(job)
        path = tmp_path / "result.json"
        result.save(path)
        assert path.exists()
        data = json.loads(path.read_text())
        assert data["chip_name"] == "Test"


# ── Schema validation ─────────────────────────────────────────────────────────

class TestSchemas:
    def test_valid_chip_specs(self):
        df = pd.DataFrame({
            "model": ["NVIDIA H100", "AMD MI300X"],
            "tdp_w": [700, 750],
        })
        validated = validate_chip_specs(df)
        assert len(validated) == 2

    def test_negative_tdp_fails(self):
        df = pd.DataFrame({
            "model": ["Bad Chip"],
            "tdp_w": [-10],
        })
        with pytest.raises(Exception):
            validate_chip_specs(df)

    def test_extra_columns_allowed(self):
        df = pd.DataFrame({
            "model": ["Test"],
            "tdp_w": [100],
            "extra_column": ["anything"],
        })
        validated = validate_chip_specs(df)
        assert "extra_column" in validated.columns


# ── Lineage tracker ───────────────────────────────────────────────────────────

class TestLineage:
    def test_records_are_written(self, tmp_path):
        tracker = LineageTracker(outdir=tmp_path)
        calc = ExternalityCalculator(region="us", lineage_dir=tmp_path)
        job = ComputeJob("Test", tdp_w=100, runtime_hours=1)
        calc.analyse(job)
        history = calc.lineage.get_history()
        assert len(history) >= 1

    def test_disabled_tracker_writes_nothing(self, tmp_path):
        tracker = LineageTracker(outdir=tmp_path, enabled=False)
        # No events recorded
        assert tracker.get_history() == []
