"""Takes the guitar out of a full band with Demucs, on the graphics chip when there is one."""

from collections.abc import Callable
from pathlib import Path

from .errors import TranscribeError

MODEL = "htdemucs_6s"  # the one with a stem for guitar


def guitar(source: Path, folder: Path, progress: Callable[[float], None]) -> Path:
    import wave

    import numpy as np
    import torch
    from demucs.apply import apply_model
    from demucs.pretrained import get_model

    try:
        model = get_model(MODEL)
    except Exception as e:  # noqa: BLE001 - the weights come from the internet, and that can fail in many ways
        raise TranscribeError("network", str(e)[:300]) from e
    model.eval()
    with wave.open(str(source)) as w:
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2).T.astype("float32") / 32768
    mix = torch.from_numpy(x)
    ref = mix.mean(0)
    mean, std = ref.mean(), ref.std() + 1e-8
    device = "mps" if torch.backends.mps.is_available() else "cuda" if torch.cuda.is_available() else "cpu"

    def run(on: str) -> "torch.Tensor":
        # Ten seconds at a time, to be able to show progress.
        step = 44100 * 10
        pad = 44100
        out = []
        for at in range(0, mix.shape[1], step):
            a, b = max(0, at - pad), min(mix.shape[1], at + step + pad)
            part = apply_model(model, ((mix[:, a:b] - mean) / std)[None], device=on, split=True, overlap=0.25)[0]
            out.append(part[model.sources.index("guitar"), :, at - a : at - a + min(step, mix.shape[1] - at)].cpu())
            progress(round(min(1.0, (at + step) / mix.shape[1]), 2))
        return torch.cat(out, 1) * std + mean

    try:
        y = run(device)
    except RuntimeError:
        if device == "cpu":
            raise
        y = run("cpu")
    target = folder / "guitar.wav"
    with wave.open(str(target), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(44100)
        w.writeframes((y.clamp(-1, 1).numpy().T * 32767).astype("<i2").tobytes())
    return target
