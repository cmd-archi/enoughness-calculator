# Enough?

**Find the smallest AI hardware that does the job, and what the difference costs in carbon and money.**

[Open the tool](https://cmd-archi.github.io/enoughness-calculator/) · [Read why I built it](https://cmd-archi.github.io/enoughness-calculator/chips-galore.html)

![The tool comparing eight H100s with two B200s](docs/screenshot.png)

Tell it what you run, for example eight H100s at 30% average load. It answers:

- **Is that enough, or too much?** A score from 0 to 1, where 1 means nothing listed does the same work with less energy.
- **What would be enough?** The best alternative, plus what you'd save by switching off chips you already own.
- **Can I trust the answer?** It retries with different assumptions and tells you if the winner changes.
- **What can I do for free?** Chips to switch off, and a driver setting that lowers idle power.
- **Is hardware even the problem?** It compares changing chips with moving to a cleaner grid.

Each answer is drawn as two trees on a circuit board. The crowns match because the work is the same. The roots show the energy each setup needs, with every pad worth the same number of kWh.

The **Compare chips** tab puts up to four chips side by side and shows which draws the least power as demand grows.

For that example on the UK grid, two B200s do the same work with 57% less energy. Switching off three of the eight H100s saves 15% without buying anything.

## Run it

It's a static page with no build step, dependencies, accounts or API keys.

```bash
git clone https://github.com/cmd-archi/enoughness-calculator.git
cd enoughness-calculator
python3 -m http.server 8000     # then open http://localhost:8000
node --test                     # tests, Node 20 or newer
```

## Use your own data

Drop any of these CSVs on the page. Files are read in your browser and never uploaded.

| File | What it does |
|---|---|
| `nvidia-smi` log | Identifies your GPUs and works out their load from real power draw. The page has the command to copy |
| [CodeCarbon](https://codecarbon.io) `emissions.csv` | Loads your last GPU run |
| [Green Algorithms](https://calculator.green-algorithms.org) export | Loads a setup from their calculator. You can also export back to it |
| `chips.csv` | Your own chips or benchmark results |
| `grids.csv` | Your own carbon intensity |

The last two follow a data contract. Templates and column descriptions are on the page, and the rules are in [`data.js`](data.js). Mistakes are reported by row and column. The built-in data uses the same format and passes the same checks.

## How it works

```
power  = idle + (max − idle) × load             watts per chip
energy = hours × chips × power × PUE ÷ 1000     kWh
carbon = energy × grid intensity ÷ 1000         kg CO2e
score  = lowest carbon that does the job ÷ carbon of your setup
```

Average load sets the energy. Busiest load and memory set how many chips are needed. Oversized hardware scores badly because it spends more time drawing power while idle, not because of an added penalty.

## Where the data comes from

| Data | Source |
|---|---|
| Tokens per second | [MLPerf Inference](https://mlcommons.org/benchmarks/inference-datacenter/) v5.0 to v6.1, Server scenario, closed division. Best result per chip in the latest round it appears in |
| Peak TFLOPS, power, memory | Manufacturers' published specifications. Two TFLOPS figures use [Epoch AI](https://epoch.ai/data/machine-learning-hardware) (CC BY 4.0) |
| Idle power | [Measured with a model loaded](https://arxiv.org/abs/2605.23918) for the H100 SXM5, B200, A100 SXM4, A100 PCIe and L40S (a preprint), and by Google for the TPU v4. Others use 20% of maximum, from [LBNL](https://eta-publications.lbl.gov/publications/united-states-data-center-energy-2025) |
| Idle power with the driver's boost off | The same paper, using `CUDA_DISABLE_PERF_BOOST=1` |
| Carbon from making a chip | NVIDIA's footprints for the [HGX H100](https://images.nvidia.com/aem-dam/Solutions/documents/HGX-H100-PCF-Summary.pdf) and [HGX B200](https://images.nvidia.com/aem-dam/Solutions/documents/HGX-B200-PCF-Summary.pdf) boards, divided by 8 |
| Country grids | [Ember](https://ember-energy.org/data/) via [Our World in Data](https://ourworldindata.org/grapher/carbon-intensity-electricity) (CC BY 4.0), whole lifecycle |
| US state grids | [US EPA eGRID2023](https://www.epa.gov/egrid/summary-data), direct emissions only, so compare states with states |

Every row in [`data/`](data/) has its own source. `node data/build.mjs` refreshes the MLPerf and Ember rows.

MLPerf is a trademark of MLCommons. Per-chip scores are published system results divided by the number of accelerators. They are derived figures, not official MLPerf results.

## What it can't tell you

- Whether your software runs on another chip.
- Your exact throughput. MLPerf systems are tuned, and spec sheets give a ceiling. Your own load test beats both.
- The rest of the server. CPUs, fans and networking aren't counted.
- The effect of extra demand. Grid figures are yearly averages.

## Credit: Green Algorithms

This project is built on **[Green Algorithms](https://www.green-algorithms.org)** by Loïc Lannelongue, Jason Grealey and Michael Inouye. Their work provides the energy model, the default PUE and the everyday comparisons, used under CC BY 4.0. What's added here is idle power and the search for a smaller setup.

> Lannelongue, L., Grealey, J., Inouye, M. (2021). Green Algorithms: Quantifying the Carbon Footprint of Computation. *Advanced Science* 8(12), 2100707. https://doi.org/10.1002/advs.202100707

This project isn't affiliated with or endorsed by the Green Algorithms team.

## Contributing

Better data is the most useful contribution, especially measured idle power. Add a row to `data/chips.csv` with a public source, run `node --test`, and open a pull request.

[Apache 2.0](LICENSE). Results are estimates for learning and planning, not procurement advice.
