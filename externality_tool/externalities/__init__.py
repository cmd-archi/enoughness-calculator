"""Core SDK — ComputeJob, results, and ExternalityCalculator."""
from .job import ComputeJob
from .result import ExternalityResult, ComparisonResult
from .calculator import ExternalityCalculator

__all__ = ["ComputeJob", "ExternalityResult", "ComparisonResult", "ExternalityCalculator"]
