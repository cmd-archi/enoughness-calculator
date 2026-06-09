# chip-externality-tool

**Measure the environmental and economic cost of compute hardware decisions.**

An open-source Python SDK for AI/ML infrastructure teams, hardware procurement engineers, and sustainability researchers.

> *Every chip procurement decision makes a bet. This SDK measures whether the bet was right — in kWh, kg CO₂e, and USD.*

[![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
[![Python](https://img.shields.io/badge/python-3.10%2B-blue.svg)]()

---

## What this tool does

Input: **chip spec + runtime**  
Output: **energy, emissions, and costs**

| Metric | Description |
|---|---|
| `energy_kwh` | Total energy consumed |
| `emissions_kg_co2e` | CO₂-equivalent emissions |
| `electricity_cost_usd` | Electricity bill |
| `social_cost_usd` | Hidden climate cost (EPA Social Cost of Carbon) |
| `total_cost_usd` | Total economic impact |

Compare two chips with `.compare()` to quantify the **avoidable externality** — emissions and cost that could be avoided by using a more appropriate chip.

---

## Quick start

### Install

```bash
pip install chip-externality-tool
```

Or from source:
```bash
git clone https://github.com/your-org/chip-externality-tool.git
cd chip-externality-tool
pip install -e .
```

### Command-line usage

```bash
# List available chips in database
chip-externality list-chips

# Analyse a chip
chip-externality analyse H100 --runtime 24 --region us

# Compare two chips
chip-externality compare H100 L40S --runtime 8760
```

```python
from externality_tool import ComputeJob, ExternalityCalculator

# 1. Describe your chip and workload
job = ComputeJob(
    chip_name="NVIDIA H100 SXM5",
    tdp_w=700,            # Thermal Design Power in watts — from the spec sheet
    runtime_hours=24,     # how long the job runs
    utilisation=0.87,     # fraction of TDP in use (AI training ≈ 0.85)
    memory_gb=80,         # attached DRAM in GB
    data_centre="hyperscale",  # PUE preset
)

# 2. Create a calculator (uses live UK carbon intensity — no key needed)
calc = ExternalityCalculator(region="uk")

# 3. Analyse
result = calc.analyse(job)
print(result.summary())
```

Output:
```
-- NVIDIA H100 SXM5
   Runtime:    24.0 h  |  Utilisation: 87%  |  TDP: 700 W
   Energy:     21.263 kWh
   Emissions:  3,020 gCO2e  (3.020 kg)
   Grid:       142 gCO2e/kWh  [National Grid ESO  (live)]
   Elec. cost: $2.5516
   Social cost:$0.8758
   Total cost: $3.4274
```

---

### Python API

```python
from externality_tool import ComputeJob, ExternalityCalculator, get_chip_spec

# Option 1: Use built-in chip database (25+ chips)
spec = get_chip_spec("H100")
job = ComputeJob(
    chip_name="NVIDIA H100 SXM5",
    runtime_hours=24,
    utilisation=0.85,
    **spec  # Auto-fills tdp_w and memory_gb
)

# Option 2: Manual specification
job = ComputeJob(
    chip_name="Custom ASIC",
    tdp_w=500,
    runtime_hours=24,
    utilisation=0.85,
    memory_gb=64,
)

calc = ExternalityCalculator(region="us")
result = calc.analyse(job)
print(result.summary())
```

---

## What data do you need as input?

### Required fields

| Field | Type | Description | Where to find it |
|---|---|---|---|
| `chip_name` | `str` | Any label you choose | — |
| `tdp_w` | `float` | Thermal Design Power in watts | Spec sheet, [TechPowerUp](https://www.techpowerup.com/gpu-specs/), [Intel ARK](https://ark.intel.com) |
| `runtime_hours` | `float` | How long the job runs | Your monitoring/scheduling system |

### Optional fields

| Field | Type | Default | Description |
|---|---|---|---|
| `utilisation` | `float` | `1.0` | Fraction of TDP in use (0–1). Training ≈ 0.85, inference ≈ 0.4 |
| `memory_gb` | `float` | `0.0` | Attached DRAM in GB. From spec sheet. |
| `data_centre` | `str` or `float` | `"cloud"` | PUE preset or float. See table below. |
| `performance_score` | `float` | `None` | Benchmark result (any unit). Enables enoughness. |
| `performance_target` | `float` | `None` | Minimum score needed. Enables enoughness. |

### PUE presets

| Preset | Value | Meaning |
|---|---|---|
| `"laptop"` | 1.0 | No overhead (direct battery/wall power) |
| `"hyperscale"` | 1.12 | Google/AWS/Azure class (best in class) |
| `"cloud"` | 1.30 | Typical cloud/colo average |
| `"colocation"` | 1.50 | Shared colo facility |
| `"enterprise"` | 1.80 | On-premise enterprise data centre |

### Carbon intensity presets (used when no live API is available)

| Region key | gCO₂e/kWh | Source |
|---|---|---|
| `"france"` | 80 | RTE bilan électrique 2023 |
| `"uk"` | 238 | National Grid ESO 2023 |
| `"us"` | 386 | US EIA 2023 national average |
| `"germany"` | 350 | Umweltbundesamt 2023 |
| `"india"` | 580 | CEA annual report 2023 |
| `"global"` | 435 | IEA World Energy Outlook 2023 |

Full list in `externality_tool/_presets.py`.

---

## Compare two chips

```python
h100 = ComputeJob("H100 SXM5",  tdp_w=700, runtime_hours=8760, utilisation=0.45)
l40s = ComputeJob("NVIDIA L40S", tdp_w=350, runtime_hours=8760, utilisation=0.55)

comparison = calc.compare(h100, l40s)
print(comparison.summary())
# → Avoidable emissions: +1,234.5 gCO2e
# → Recommended: NVIDIA L40S
```

---

## Live carbon intensity

| Source | Coverage | Requires |
|---|---|---|
| [UK National Grid ESO](https://carbon-intensity.github.io/api-definitions/) | UK only | Nothing (free) |
| [Electricity Maps](https://app.electricitymaps.com/developer-hub) | ~100 zones globally | `ELECTRICITY_MAPS_API_KEY` |
| Static presets | Offline | Nothing |

```bash
# Copy .env.example to .env and fill in your keys
cp .env.example .env
```

See `.env.example` for step-by-step instructions on getting each API key.

**With Electricity Maps (most accurate):**
```python
# By coordinates (auto-detects zone)
calc = ExternalityCalculator(lat=51.5074, lon=-0.1278)   # London

# By zone code
calc = ExternalityCalculator(zone="US-CAL-CISO")
```

---

## Validate chip specs (Pandera schemas)

If you have a table of chip specs (e.g. from a CSV), validate it before analysing:

```python
import pandas as pd
from externality_tool import validate_chip_specs

chips = pd.DataFrame([
    {"model": "H100 SXM5",  "tdp_w": 700.0, "memory_gb": 80.0},
    {"model": "A100 SXM4",  "tdp_w": 400.0, "memory_gb": 80.0},
    {"model": "MI300X",     "tdp_w": 750.0, "memory_gb": 192.0},
])

validated = validate_chip_specs(chips)   # raises SchemaError if invalid
```

Required columns: `model` (str), `tdp_w` (float > 0). Extra columns are allowed.

---

## Project structure

```
chip-externality-tool/
├── externality_tool/      ← The Python SDK
│   ├── externalities/     ← Core: ComputeJob, results, calculator
│   ├── carbon/            ← Carbon intensity resolution
│   ├── presets.py         ← Reference constants + chip database (25+ chips)
│   ├── energy.py          ← Green Algorithms formula
│   ├── lineage.py         ← Audit log (optional OpenLineage integration)
│   ├── schemas.py         ← Pandera validation
│   └── cli.py             ← Command-line interface
├── examples/              ← Detailed examples
├── tests/                 ← Test suite
└── ARCHITECTURE.md        ← How the codebase works
```

---

## Install optional extras

```bash
pip install -e ".[lineage]"   # OpenLineage audit log (Marquez, Atlan, etc.)
pip install -e ".[dev]"       # All dev tools (pytest, ruff, mypy)
```

---

**NOTE ON DATA:** The default values in this tool were gathered from publicly available literature and reports while researching this topic. They are intended as reasonable starting points — you are encouraged to substitute your own figures via presets.py or at the call site.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). All contributions welcome — especially:
- More accurate carbon intensity presets with citations
- New regional electricity price data
- Bug reports with minimal reproducible examples

---

## License

Apache License 2.0 — see [LICENSE](LICENSE).

This means you are free to use, modify, and distribute this tool in commercial
products without restriction. We chose Apache 2.0 (over MIT) because it includes
an explicit patent grant — important for infrastructure tooling used in production.
