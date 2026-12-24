"""Score to MIDI and to text tab. Plain Python, no packages."""

import struct

LETTERS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
TICKS = 480
GUITAR = 27  # clean electric guitar


def _varint(n: int) -> bytes:
    out = bytes([n & 0x7F])
    while n := n >> 7:
        out = bytes([(n & 0x7F) | 0x80]) + out
    return out


def _beat(score: dict, time: float) -> float:
    """Quarter notes since bar 1, along the played beats when the score has them."""
    beats = score.get("beatTimes")
    if not beats:
        return time * score["bpm"] / 60
    i = max(0, min(len(beats) - 2, sum(b <= time for b in beats) - 1))
    return i + (time - beats[i]) / (beats[i + 1] - beats[i])


def midi(score: dict) -> bytes:
    """One track, with a channel per string so that bends and chords stay apart in any editor."""
    events: list[tuple[int, int, bytes]] = []
    for s in range(6):
        events.append((0, 0, bytes([0xC0 | s, GUITAR])))
    for n in score["notes"]:
        channel = n["string"] - 1
        pitch = score["tuning"]["midi"][n["string"] - 1] + n["fret"]
        techniques = n.get("techniques", [])
        end = n["startTime"] + (min(n["duration"], 0.12) if "palmMute" in techniques or "deadNote" in techniques else n["duration"])
        on = round(_beat(score, n["startTime"]) * TICKS)
        off = max(on + 1, round(_beat(score, end) * TICKS))
        events.append((on, 2, bytes([0x90 | channel, pitch, 112 if "accent" in techniques else 90])))
        events.append((off, 1, bytes([0x80 | channel, pitch, 0])))
    title = score["metadata"]["title"]["en"].encode("utf-8")[:120]
    num, den = score["timeSignature"]
    track = b"\x00\xff\x03" + _varint(len(title)) + title
    track += b"\x00\xff\x51\x03" + struct.pack(">I", round(60_000_000 / score["bpm"]))[1:]
    track += b"\x00\xff\x58\x04" + bytes([num, den.bit_length() - 1, 24, 8])
    now = 0
    for at, _, data in sorted(events, key=lambda e: (e[0], e[1])):
        track += _varint(at - now) + data
        now = at
    track += b"\x00\xff\x2f\x00"
    return b"MThd" + struct.pack(">IHHH", 6, 0, 1, TICKS) + b"MTrk" + struct.pack(">I", len(track)) + track


MARKS = {"hammerOn": "h", "pullOff": "p", "slide": "/"}


def ascii_tab(score: dict, width: int = 78) -> str:
    """Bars side by side, with notes placed on a grid of sixteenths."""
    per_bar = score["timeSignature"][0] * 4 / score["timeSignature"][1]
    cells = round(per_bar * 4)
    bars = max(1, round(_beat(score, score["length"]) / per_bar + 0.49))
    grid: list[list[list[str]]] = [[[""] * cells for _ in range(6)] for _ in range(bars)]
    for n in score["notes"]:
        cell = round(_beat(score, n["startTime"]) * 4)
        bar, at = divmod(cell, cells)
        if bar >= bars:
            continue
        t = n.get("techniques", [])
        text = "x" if "deadNote" in t else str(n["fret"])
        text = next((MARKS[k] for k in t if k in MARKS), "") + text + ("b" if "bend" in t else "") + ("~" if "vibrato" in t else "")
        grid[bar][n["string"] - 1][at] = text

    names = [LETTERS[m % 12] for m in score["tuning"]["midi"]]
    pad = max(map(len, names))
    drawn: list[list[str]] = []
    for bar in grid:
        lines = ["-"] * 6
        for at in range(cells):
            wide = max(len(bar[s][at]) for s in range(6))
            for s in range(6):
                lines[s] += bar[s][at].ljust(max(1, wide), "-") + "-"
        drawn.append([line + "|" for line in lines])

    m = score["metadata"]
    out = [m["title"]["en"] if m["title"]["en"] == m["title"]["es"] else f"{m['title']['en']} / {m['title']['es']}"]
    out.append(f"{score['tuning']['name']} ({' '.join(reversed(names))}), {round(score['bpm'])} bpm, {score['timeSignature'][0]}/{score['timeSignature'][1]}")
    row: list[str] = []
    for bar in [*drawn, None]:
        if row and (bar is None or len(row[0]) + len(bar[0]) > width):
            out += ["", *row]
            row = []
        if bar:
            row = [r + b for r, b in zip(row, bar, strict=True)] if row else [f"{names[s].ljust(pad)}|{bar[s]}" for s in range(6)]
    return "\n".join(out) + "\n"
