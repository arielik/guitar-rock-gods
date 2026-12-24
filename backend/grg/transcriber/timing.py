"""Finds the pulse in a list of notes."""

import numpy as np

from .model import Found, Grid

SLOWEST, FASTEST = 60, 190


def grid(notes: list[Found], length: float) -> Grid:
    starts = np.array([n.start for n in notes])
    weight = np.array([n.confidence for n in notes])
    first = float(starts.min())
    if len(np.unique(np.round(starts, 2))) < 4:
        return Grid(100, max(0.0, first))

    def fit(bpm: float, division: int) -> complex:
        """How well the hits agree with a pulse. The angle of the answer says where its beats fall."""
        return complex((weight * np.exp(-2j * np.pi * starts * bpm * division / 60)).sum() / weight.sum())

    # Long clips need finer steps, or the pulse drifts away before the end.
    step = max(0.02, min(0.5, 6 / max(4.0, length)))
    tempos = np.arange(SLOWEST, FASTEST, step)
    beats = np.array([abs(fit(b, 1)) for b in tempos])
    halves = np.array([abs(fit(b, 2)) for b in tempos])
    quarters = np.array([abs(fit(b, 4)) for b in tempos])
    # Most people count between 80 and 140. This only decides between a tempo and its double.
    likely = np.exp(-0.5 * (np.log2(tempos / 108) / 0.75) ** 2)
    # Gaps between hits last a half, one, two or four beats much more often than one and a half or three.
    gaps = np.diff(np.unique(np.round(starts, 2)))
    gaps = gaps[gaps > 0.08][:, None] * tempos / 60
    plain = np.exp(-0.5 * ((np.log2(gaps) - np.round(np.log2(gaps))) / 0.08) ** 2).mean(0)
    bpm = float(tempos[np.argmax((beats + 0.8 * halves + 0.4 * quarters) * likely * (0.4 + plain))])
    phase = -np.angle(fit(bpm, 1)) / (2 * np.pi) * 60 / bpm
    beat = 60 / bpm
    if abs(fit(bpm, 1)) < 0.25:
        # No clear beat: at least start with the first note.
        phase = first
    zero = phase + np.floor((first + 0.06 - phase) / beat) * beat
    return Grid(round(bpm, 2), max(0.0, float(zero)))
