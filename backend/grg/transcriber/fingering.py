"""Chooses a string, a fret and a finger for every note: the cheapest path of the hand through the whole piece."""

from dataclasses import dataclass
from itertools import product

LAST_FRET = 22
STANDARD = [64, 59, 55, 50, 45, 40]


@dataclass(frozen=True)
class Shape:
    """One way to play the notes that start together: a (string, fret) for each, in the order they came."""

    places: tuple[tuple[int, int], ...]
    hand: float | None
    """Fret under the index finger. None when every string is open, because then the hand can be anywhere."""
    cost: float


def shapes(midis: tuple[int, ...], tuning: list[int], near: int | None = None, keep: int = 24) -> list[Shape]:
    options = [[(s + 1, m - open_) for s, open_ in enumerate(tuning) if 0 <= m - open_ <= LAST_FRET] for m in midis]
    out = []
    for places in product(*options):
        strings = [s for s, _ in places]
        if len(set(strings)) != len(strings):
            continue
        pressed = [f for _, f in places if f]
        low, high = (min(pressed), max(pressed)) if pressed else (0, 0)
        stretch = high - low
        if stretch > 5:
            continue
        gaps = max(strings) - min(strings) + 1 - len(strings)
        cost = 1.2 * max(0, stretch - 2) + 4 * max(0, stretch - 3) + 1.5 * gaps
        if near is None:
            cost += 0.12 * low
        else:
            cost += sum(max(0, 2 * (near - f), f - near - 3) * 0.8 + (2.5 if not f and near > 2 else 0) for _, f in places)
        # More different frets than fingers cannot be held.
        if len(pressed) > 4 and sum(f > low for f in pressed) > 3:
            cost += 8
        # An open string among high frets is a jump for the ear and the hand.
        if pressed and len(pressed) < len(places) and low > 4:
            cost += 2
        out.append(Shape(places, max(1.0, low if stretch >= 3 else low - (3 - stretch) / 3) if pressed else None, cost))
    return sorted(out, key=lambda x: x.cost)[:keep]


def move(a: Shape, b: Shape, hand: float | None, gap: float) -> float:
    """Cost of going from one shape to the next. There is less of it when there is time to move."""
    cost = 0.0
    if hand is not None and b.hand is not None:
        away = max(0.0, abs(b.hand - hand) - 1)
        cost += (0.35 * abs(b.hand - hand) + 0.9 * away) * (1.5 if gap < 0.2 else 1 if gap < 0.6 else 0.6)
    if hand is not None and hand > 5 and b.hand is None:
        cost += 1.0
    if len(a.places) == len(b.places) == 1:
        jump = abs(a.places[0][0] - b.places[0][0])
        cost += 0.25 * jump + 0.5 * max(0, jump - 1)
    return cost


def choose(events: list[tuple[float, tuple[int, ...]]], tuning: list[int], near: int | None = None) -> list[Shape | None]:
    """`events`: start time and pitches of what sounds together. None where a chord has no playable shape.
    `near`: the fret around which the player wants to have the hand."""
    layers = [shapes(m, tuning, near) for _, m in events]
    result: list[Shape | None] = [None] * len(events)
    # best[i]: (cost so far, hand after it, index of the shape before)
    trail: list[list[tuple[float, float | None, int]]] = []
    used: list[int] = []
    for i, layer in enumerate(layers):
        if not layer:
            continue
        if not used:
            trail.append([(s.cost, s.hand, -1) for s in layer])
        else:
            before = layers[used[-1]]
            gap = events[i][0] - events[used[-1]][0]
            row = []
            for s in layer:
                cost, hand, back = min(((c + move(before[k], s, h, gap), h, k) for k, (c, h, _) in enumerate(trail[-1])), key=lambda x: x[0])
                row.append((cost + s.cost, s.hand if s.hand is not None else hand, back))
            trail.append(row)
        used.append(i)
    if not used:
        return result
    at = min(range(len(trail[-1])), key=lambda k: trail[-1][k][0])
    for step in range(len(used) - 1, -1, -1):
        result[used[step]] = layers[used[step]][at]
        at = trail[step][at][2]
    return result


def fingers(path: list[Shape | None]) -> list[list[int | None]]:
    """A finger for each pressed note: one per fret, counted from where the hand is."""
    out: list[list[int | None]] = []
    hand: float | None = None
    for i, shape in enumerate(path):
        if not shape:
            out.append([])
            continue
        pressed = sorted({f for _, f in shape.places if f})
        if pressed:
            # Stay put while the next notes fit under four fingers.
            if hand is None or pressed[0] < hand or pressed[-1] > hand + 3:
                near = list(pressed)
                for later in path[i + 1 : i + 6]:
                    more = near + [f for _, f in (later.places if later else ()) if f]
                    if max(more) - min(more) > 3:
                        break
                    near = more
                hand = min(near) if max(near) - min(near) <= 3 else pressed[0]
        frets = [f for _, f in shape.places if f]
        if len(frets) > 1:
            out.append(_chord(shape))
        else:
            out.append([None if not f else int(min(4, max(1, f - (hand or f) + 1))) for _, f in shape.places])
    return out


def _chord(shape: Shape) -> list[int | None]:
    """Chords use one finger per note, except for the lowest fret when a bar is the only way."""
    order = sorted((f, -s, k) for k, (s, f) in enumerate(shape.places) if f)
    low = order[0][0]
    bar = len(order) > 4
    out: list[int | None] = [None] * len(shape.places)
    finger = 1
    for f, _, k in order:
        if bar and f == low:
            out[k] = 1
            continue
        if bar and finger == 1:
            finger = 2
        # A fret left out leaves its finger out too: a power chord is 1 and 3.
        if len(order) == 2 and f - low >= 2:
            finger = max(finger, min(4, f - low + 1))
        out[k] = min(4, finger)
        finger += 1
    return out
