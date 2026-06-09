# Contributing to chip-externality-tool

Thank you for your interest in contributing. This project aims to be a genuinely
useful open-source tool for measuring the environmental and economic cost of
compute hardware decisions — with AI sustainability as the central theme.

## Who should contribute?

- MLOps and infrastructure engineers who want better sustainability tooling
- Sustainability researchers who want to validate or improve the models
- Anyone who finds a bug, incorrect preset value, or missing chip

## How to set up for development

```bash
# Clone the repo
git clone https://github.com/Chrematist/enoughness-calculator.git
cd enoughness-calculator

# Create a virtual environment
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate

# Install in editable mode with dev dependencies
pip install -e ".[dev]"

# Copy and fill in the environment file
cp .env.example .env
# Edit .env — at minimum the UK ESO API requires nothing; other APIs need keys.

# Run the tests
pytest tests/ -v
```

## Where to make changes

| What you want to do | Where to look |
|---|---|
| Add or fix a carbon intensity preset | `externality_tool/presets.py` → `CARBON_PRESETS` |
| Add or fix an electricity price preset | `externality_tool/presets.py` → `ELECTRICITY_PRESETS` |
| Fix or improve the energy formula | `externality_tool/energy.py` |
| Add support for a new carbon API | `externality_tool/carbon/` |
| Add a new MLOps integration | `externality_tool/integrations/` |
| Fix a bug in the core SDK | `externality_tool/externalities/` |
| Add a new example | `examples/` |

## Before submitting a pull request

1. **Run the tests** — all 33 must pass: `pytest tests/ -v`
2. **Check types** — `mypy externality_tool/ --ignore-missing-imports`
3. **Check style** — `ruff check externality_tool/`
4. **Update presets with citations** — any new preset value must include a URL
   or citation in `presets.py`
5. **Keep examples working** — run `python examples/basic_usage.py`

## Adding or correcting preset values

All reference constants live in `externality_tool/_presets.py`. Every value
must have a source cited in a comment. Example:

```python
CARBON_PRESETS = {
    "uk": 238,     # National Grid ESO 2023 average, gCO2e/kWh
    "france": 80,  # RTE bilan électrique 2023
    ...
}
```

If you have more recent data or a more reliable source, please open a PR with
the new value and the citation.

## Code style

- Python 3.10+ compatible
- Follow the existing pattern: short modules with clear single responsibilities
- Docstrings on all public functions — keep them concise
- No external data files in the package — all constants go in `_presets.py`
- Optional integrations must degrade gracefully when the package is not installed

## Reporting issues

Open a GitHub issue with:
- What you expected
- What you got (copy the error message)
- Your Python version and OS
- The minimal code that reproduces the problem

## License

By contributing you agree your contributions will be licensed under
the Apache License 2.0. See [LICENSE](LICENSE).
