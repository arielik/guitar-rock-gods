"""What the steps hand to each other. No packages here, because the server uses it too."""

from dataclasses import dataclass


@dataclass
class Found:
    """One note as heard, in seconds of the clip."""

    start: float
    end: float
    midi: int
    confidence: float


@dataclass
class Grid:
    bpm: float
    zero: float
    """Second of the clip where bar 1 begins."""
