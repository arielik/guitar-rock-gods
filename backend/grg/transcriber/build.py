"""Puts notes, pulse and fingering together as a score in the shared format."""

import math

from .fingering import STANDARD, choose, fingers
from .model import Found, Grid

TOGETHER = 0.035
"""Notes that start this close are one strum."""


def tuning_for(notes: list[Found]) -> tuple[str, list[int]]:
    """Notes under the low E only exist on a guitar tuned lower."""
    low = [n.midi for n in notes if n.confidence > 0.5]
    if sum(m < 38 for m in low) >= 2:
        return "Drop C", [62, 57, 53, 48, 43, 36]
    if sum(m < 40 for m in low) >= 2:
        return "Drop D", [64, 59, 55, 50, 45, 38]
    return "Standard E", list(STANDARD)


def together(notes: list[Found]) -> list[list[Found]]:
    groups: list[list[Found]] = []
    for n in sorted(notes, key=lambda n: n.start):
        if groups and n.start - groups[-1][0].start < TOGETHER:
            same = next((m for m in groups[-1] if m.midi == n.midi), None)
            if same:
                same.end = max(same.end, n.end)
            else:
                groups[-1].append(n)
        else:
            groups.append([n])
    return groups


def score(notes: list[Found], grid: Grid, score_id: str, title: str, seconds: float, video: tuple[str, float] | None) -> dict:
    name, tuning = tuning_for(notes)
    groups = [sorted(g, key=lambda n: -n.confidence)[:6] for g in together([n for n in notes if n.midi >= tuning[5]])]
    path = choose([(g[0].start, tuple(n.midi for n in g)) for g in groups], tuning)
    # A chord nobody can hold loses its least certain note until somebody can.
    for i, g in enumerate(groups):
        while path[i] is None and len(g) > 1:
            g.pop()
            path[i] = choose([(g[0].start, tuple(n.midi for n in g))], tuning)[0]
    hands = fingers(path)

    out: list[dict] = []
    last: dict[int, dict] = {}
    for g, shape, hand in zip(groups, path, hands, strict=True):
        if not shape:
            continue
        start = round(max(0.0, min(n.start for n in g) - grid.zero), 3)
        chord = []
        for n, (string, fret), finger in zip(g, shape.places, hand, strict=True):
            item = {"string": string, "fret": fret, "startTime": start, "duration": round(max(0.06, n.end - grid.zero - start), 3), "confidence": round(min(1.0, max(0.0, n.confidence)), 2)}
            if finger:
                item["finger"] = finger
            chord.append(item)
        chord.sort(key=lambda n: -n["string"])
        for n in chord:
            # A string plays one note at a time.
            if before := last.get(n["string"]):
                before["duration"] = round(min(before["duration"], n["startTime"] - before["startTime"]), 3)
            last[n["string"]] = n
        out += chord
    for i, n in enumerate(out):
        n["id"] = f"n{i + 1}"

    beat = 60 / grid.bpm
    end = max(n["startTime"] + n["duration"] for n in out)
    bar = 4 * beat
    length = round(max(1, math.ceil(end / bar - 0.02)) * bar, 3)
    for n in out:
        n["duration"] = round(min(n["duration"], length - n["startTime"]), 3)
    result = {
        "schemaVersion": "1.0",
        "id": score_id,
        "metadata": {"title": {"en": title[:120], "es": title[:120]}, "source": "transcription"},
        "bpm": grid.bpm,
        "timeSignature": [4, 4],
        "tuning": {"name": name, "midi": tuning},
        "length": length,
        "notes": out,
    }
    if video:
        result["youtube"] = {"videoId": video[0], "offset": round(video[1] + grid.zero, 3)}
    return result


def refinger(old: dict, near: int | None) -> dict:
    """The same sounds, played around another fret."""
    tuning = old["tuning"]["midi"]
    groups: dict[float, list[dict]] = {}
    for n in old["notes"]:
        groups.setdefault(n["startTime"], []).append(n)
    events = list(groups.items())
    path = choose([(t, tuple(tuning[n["string"] - 1] + n["fret"] for n in g)) for t, g in events], tuning, near)
    notes = []
    last: dict[int, dict] = {}
    for (_, group), shape, hand in zip(events, path, fingers(path), strict=True):
        chord = []
        for i, n in enumerate(group):
            new = {k: v for k, v in n.items() if k != "finger"}
            if shape:
                new["string"], new["fret"] = shape.places[i]
                if hand[i]:
                    new["finger"] = hand[i]
            chord.append(new)
        chord.sort(key=lambda n: -n["string"])
        for n in chord:
            if before := last.get(n["string"]):
                before["duration"] = round(min(before["duration"], n["startTime"] - before["startTime"]), 3)
            last[n["string"]] = n
        notes += chord
    return {**old, "notes": notes}
