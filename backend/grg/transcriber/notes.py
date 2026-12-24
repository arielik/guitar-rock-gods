"""Sound to notes: Basic Pitch's network, and our own way of turning its three pictures into notes."""

from collections.abc import Callable

import numpy as np

from .. import paths
from .model import Found

RATE = 22050
HOP = 256
WINDOW = 43844
OVERLAP = 30 * HOP
LOWEST = 21  # MIDI note of the first row

ONSET = 0.5
"""How sure the network must be that a note begins."""
FRAME = 0.3
"""How sure it must be, on every later frame, that it still sounds."""
MIN_SECONDS = 0.06
GUITAR = (36, 88)
"""Drop C up to the 24th fret."""


def activations(x: np.ndarray, progress: Callable[[float], None]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Note and onset pictures, one row per frame, and the time of each row."""
    import onnxruntime as ort

    ort.set_default_logger_severity(3)
    session = ort.InferenceSession(str(paths.VENDOR / "models/basic-pitch/nmp.onnx"), providers=["CPUExecutionProvider"])
    step = WINDOW - OVERLAP
    padded = np.concatenate([np.zeros(OVERLAP // 2, np.float32), x, np.zeros(WINDOW, np.float32)])
    frames, onsets, times = [], [], []
    starts = range(0, len(x) + OVERLAP // 2, step)
    trim = OVERLAP // HOP // 2
    for i, at in enumerate(starts):
        note, onset = session.run(["StatefulPartitionedCall:1", "StatefulPartitionedCall:2"], {"serving_default_input_2:0": padded[at : at + WINDOW][None, :, None]})
        keep = np.arange(trim, note.shape[1] - trim)
        t = (at - OVERLAP // 2 + keep * HOP) / RATE
        # Windows overlap by a fraction of a frame: drop what the one before already covered.
        fresh = t > (times[-1][-1] + 0.5 * HOP / RATE if times else -1)
        frames.append(note[0][keep[fresh]])
        onsets.append(onset[0][keep[fresh]])
        times.append(t[fresh])
        progress(round((i + 1) / len(starts), 2))
    return np.concatenate(frames), np.concatenate(onsets), np.concatenate(times)


def form(frames: np.ndarray, onsets: np.ndarray, times: np.ndarray, x: np.ndarray) -> list[Found]:
    """A note starts at a peak of the onset picture and lasts while the note picture stays bright."""
    lo, hi = GUITAR[0] - LOWEST, GUITAR[1] - LOWEST
    # The onset picture misses re-picked notes. A sudden rise of the note picture is a second opinion.
    rise = np.maximum(0, frames - np.concatenate([np.zeros((2, frames.shape[1]), frames.dtype), frames[:-2]]))
    if rise.max(initial=0) > 0:
        onsets = np.maximum(onsets, rise * (onsets.max(initial=0) / rise.max()))
    found: list[Found] = []
    shortest = max(2, round(MIN_SECONDS * RATE / HOP))
    for row in range(lo, hi + 1):
        o, f = onsets[:, row], frames[:, row]
        before = np.concatenate([[0], o[:-1]])
        after = np.concatenate([o[1:], [0]])
        peaks = np.flatnonzero((o >= ONSET) & (o >= before) & (o > after))
        for k, p in enumerate(peaks):
            stop = peaks[k + 1] if k + 1 < len(peaks) else len(f)
            quiet = 0
            end = p + 1
            for i in range(p + 1, stop):
                quiet = quiet + 1 if f[i] < FRAME else 0
                if quiet > 6:
                    break
                if not quiet:
                    end = i + 1
            if end - p < shortest:
                continue
            body = float(f[p:end].mean())
            found.append(Found(float(times[p]), float(times[min(end, len(times) - 1)]), row + LOWEST, 0.5 * body + 0.5 * float(o[p])))
    return clean(found, x)


OVERTONES = {12: 2, 19: 3, 24: 4, 28: 5, 31: 6, 36: 8}
"""Semitones above a note where its own overtones fall, and which overtone it is."""
BOOST_DB = 4.0


def boost(x: np.ndarray, start: float, midi: int, overtone: int) -> float:
    """How much louder, in dB, the overtones shared with a higher note are than their neighbours.

    One string gives a smooth row of overtones. A second string an octave up adds to every other one."""
    at = round((start + 0.03) * RATE)
    part = x[at : at + round(0.19 * RATE)]
    if len(part) < 1024:
        return 0.0
    size = 16384
    spectrum = np.abs(np.fft.rfft(part * np.hanning(len(part)), size))
    hz = 440 * 2 ** ((midi - 69) / 12)

    def level(k: int) -> float:
        i = hz * k * size / RATE
        near = spectrum[max(0, int(i * 0.985) - 2) : int(i * 1.015) + 3]
        return 20 * float(np.log10(near.max(initial=0) + 1e-6))

    gains = []
    for k in range(overtone, min(4 * overtone, int(4000 / hz)) + 1, overtone):
        gains.append(level(k) - 0.5 * (level(k - 1) + level(k + 1)))
    return float(np.mean(gains[:3])) if gains else 0.0


def clean(found: list[Found], x: np.ndarray) -> list[Found]:
    """Removes ghosts: notes that are only an overtone of a lower one that is just beginning.

    A lone note and its overtone cannot be told from two strings an octave apart, and in real music the first is far
    more common. Octaves are kept inside chords only, where another interval says that several strings sound."""
    found.sort(key=lambda n: (n.start, n.midi))
    keep: list[Found] = []
    for n in found:
        below = [m for m in keep if m.start - 0.06 < n.start < min(m.end, m.start + 0.3) and n.midi - m.midi in OVERTONES]
        chord = any(abs(m.start - n.start) < 0.06 and 3 <= abs(m.midi - o.midi) <= 11 for o in below for m in found)
        short = n.end - n.start < 0.12
        if short and n.confidence < 0.5 and any(abs(m.start - n.start) < 0.08 and m.confidence > n.confidence + 0.2 for m in found):
            continue
        blip = short and n.confidence < 0.62
        if not below or chord and not blip and all(boost(x, m.start, m.midi, OVERTONES[n.midi - m.midi]) > BOOST_DB for m in below):
            keep.append(n)
    return keep


def find(x: np.ndarray, progress: Callable[[float], None] = lambda _: None) -> list[Found]:
    return form(*activations(x, progress), x)
