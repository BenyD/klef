# Makes the ask video's sound effects from scratch (public/audio/ask/*.wav),
# so nothing is licensed and every note sits in the music's key, A minor.
#   python3 scripts/sfx.py        needs numpy and scipy
import os
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 48000
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "audio", "ask")
rng = np.random.default_rng(7)
t = lambda s: np.arange(int(SR * s)) / SR
noise = lambda s: rng.standard_normal(int(SR * s))
decay = lambda s, k: np.exp(-t(s) * k)


def band(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], "band", fs=SR, output="sos"), x)


def sweep(f0, f1, s, k=8):
    f = f1 + (f0 - f1) * np.exp(-t(s) * k)
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def add(*layers):
    n = max(int(at * SR) + len(x) for at, x in layers)
    out = np.zeros(n)
    for at, x in layers:
        i = int(at * SR)
        out[i : i + len(x)] += x
    return out


def save(name, x, peak=0.8, wide=0.0):
    x = x / np.abs(x).max() * peak
    fade = min(len(x) // 4, int(0.02 * SR))
    x[-fade:] *= np.linspace(1, 0, fade)
    x[:24] *= np.linspace(0, 1, 24)
    d = int(wide * SR)
    r = np.concatenate([np.zeros(d), x[: len(x) - d]]) if d else x
    wavfile.write(f"{OUT}/{name}.wav", SR, (np.stack([x, r], 1) * 32767).astype(np.int16))


def bell(f, s=0.9, k=7):
    """A soft mallet note: a sine with two quick, quiet overtones."""
    return np.sin(2 * np.pi * f * t(s)) * decay(s, k) + 0.22 * np.sin(2 * np.pi * f * 2 * t(s)) * decay(s, k * 2) + 0.1 * np.sin(2 * np.pi * f * 3.99 * t(s)) * decay(s, k * 5)


def keycap(body, bright, seed_len=0.09):
    """A key on a good keyboard: a soft tap, then the low thock of the case."""
    tap = band(noise(seed_len), bright * 0.6, bright * 1.5) * decay(seed_len, 190)
    case = np.sin(2 * np.pi * body * t(seed_len)) * decay(seed_len, 60)
    return 0.5 * tap / np.abs(tap).max() + 0.8 * case


def air(s, lo, hi, peak_at=0.45):
    """Air moving past: noise whose band rises then falls."""
    x, n = noise(s), int(SR * s)
    p = np.linspace(0, 1, n)
    env = np.where(p < peak_at, (p / peak_at) ** 2.2, ((1 - p) / (1 - peak_at)) ** 1.8)
    return (band(x, lo, lo * 3) * (1 - env) + band(x, hi / 2, hi) * env * 0.7) * env


for i, (b, br) in enumerate([(205, 2600), (225, 3000), (190, 2300), (215, 2800)]):
    save(f"key{i + 1}", keycap(b, br), 0.6)
# Paste: two keys down together and a round, low landing. No buzzer.
save("paste", add((0, keycap(150, 2000, 0.12)), (0.018, 0.8 * keycap(170, 2400, 0.12)), (0.03, 1.1 * sweep(150, 55, 0.35, 22) * decay(0.35, 13))))
save("click", add((0, keycap(320, 3800, 0.05)), (0.065, 0.45 * keycap(380, 4400, 0.05))), 0.6)
save("pop", sweep(330, 660, 0.12, 40) * decay(0.12, 34), 0.6)
save("whoosh", air(0.42, 260, 2600), 0.6, 0.011)
save("whip", air(0.24, 500, 5000, 0.6), 0.5, 0.008)
n = t(1.1)
save("riser", band(noise(1.1), 500, 6000) * (n / 1.1) ** 3 + 0.35 * np.sin(2 * np.pi * np.cumsum(110 * 2 ** (n / 1.1 * 2)) / SR) * (n / 1.1) ** 2.5, 0.6, 0.012)
save("impact", add((0, 1.2 * sweep(130, 41, 0.9, 16) * decay(0.9, 5)), (0, 0.3 * band(noise(0.5), 200, 3500) * decay(0.5, 16)), (0, 0.16 * bell(440, 1.2, 4)), (0, 0.12 * bell(659.26, 1.2, 4))), 0.85)
# Encrypting: a fast glassy run up A minor. Locked: two notes that settle.
run = [659.26, 880, 1046.5, 1318.5, 1760, 2093]
save("encrypt", add(*[(i * 0.042, (0.5 + i * 0.08) * bell(f, 0.5, 13)) for i, f in enumerate(run)]), 0.5, 0.009)
save("lock", add((0, 0.7 * keycap(180, 2200, 0.1)), (0.02, 0.5 * bell(880, 0.9, 7)), (0.09, 0.6 * bell(1318.5, 1.0, 6))), 0.6, 0.007)
save("sweep", air(0.6, 700, 7000, 0.55), 0.4, 0.014)
