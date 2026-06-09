"""Command-line interface for chip-externality-tool."""
import sys
from pathlib import Path

from .externalities import ComputeJob, ExternalityCalculator
from .presets import get_chip_spec, list_available_chips


def main():
    """Simple CLI for quick analyses."""
    import argparse
    
    parser = argparse.ArgumentParser(
        prog="chip-externality",
        description="Measure environmental and economic externalities of compute hardware",
    )
    
    subparsers = parser.add_subparsers(dest="command", help="Available commands")
    
    # List chips command
    list_parser = subparsers.add_parser("list-chips", help="List available chips in database")
    
    # Analyse command
    analyse_parser = subparsers.add_parser("analyse", help="Analyse a compute job")
    analyse_parser.add_argument("chip", help="Chip name or model")
    analyse_parser.add_argument("--runtime", type=float, default=24, help="Runtime in hours (default: 24)")
    analyse_parser.add_argument("--utilisation", type=float, default=0.85, help="Utilisation 0-1 (default: 0.85)")
    analyse_parser.add_argument("--region", default="global", help="Region for carbon intensity (default: global)")
    analyse_parser.add_argument("--output", "-o", help="Output JSON file path")
    
    # Compare command
    compare_parser = subparsers.add_parser("compare", help="Compare two chips")
    compare_parser.add_argument("chip_a", help="First chip")
    compare_parser.add_argument("chip_b", help="Second chip")
    compare_parser.add_argument("--runtime", type=float, default=8760, help="Runtime in hours (default: 8760/1 year)")
    compare_parser.add_argument("--region", default="global", help="Region for carbon intensity")
    
    args = parser.parse_args()
    
    if not args.command:
        parser.print_help()
        return 1
    
    if args.command == "list-chips":
        chips = list_available_chips()
        print(f"\n{len(chips)} chips available in database:\n")
        for chip in chips:
            spec = get_chip_spec(chip)
            print(f"  {chip:20} {spec['tdp_w']:4.0f}W  {spec['memory_gb']:3.0f}GB")
        return 0
    
    if args.command == "analyse":
        # Try to get chip from database
        spec = get_chip_spec(args.chip)
        if spec:
            job = ComputeJob(
                chip_name=args.chip,
                runtime_hours=args.runtime,
                utilisation=args.utilisation,
                **spec,
            )
        else:
            print(f"Chip '{args.chip}' not found in database. Use --tdp and --memory for custom specs.")
            return 1
        
        calc = ExternalityCalculator(region=args.region)
        result = calc.analyse(job)
        
        print("\n" + result.summary() + "\n")
        
        if args.output:
            result.save(args.output)
            print(f"Results saved to {args.output}")
        
        return 0
    
    if args.command == "compare":
        spec_a = get_chip_spec(args.chip_a)
        spec_b = get_chip_spec(args.chip_b)
        
        if not spec_a:
            print(f"Chip '{args.chip_a}' not found in database")
            return 1
        if not spec_b:
            print(f"Chip '{args.chip_b}' not found in database")
            return 1
        
        job_a = ComputeJob(chip_name=args.chip_a, runtime_hours=args.runtime, **spec_a)
        job_b = ComputeJob(chip_name=args.chip_b, runtime_hours=args.runtime, **spec_b)
        
        calc = ExternalityCalculator(region=args.region)
        comparison = calc.compare(job_a, job_b)
        
        print("\n" + comparison.summary() + "\n")
        
        return 0


if __name__ == "__main__":
    sys.exit(main())
