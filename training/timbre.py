"""Fit Flux to harmonic spectra from the bundled cello and flute recordings.

Rebuild from the repository root with
    uv run --with numpy==2.5.5 training/timbre.py
    node --test tests/timbre-model.test.mjs
See public/acoustic/LICENSE.txt for the recordings' provenance and license.
No user performance or microphone data is used.
"""

import os
from pathlib import Path

os.environ["OPENBLAS_NUM_THREADS"] = os.environ["VECLIB_MAXIMUM_THREADS"] = "1"
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
RATE = 32000
HARMONICS = np.arange(1, 17)
# Start windows at these offsets. Leave a gap after the 96 ms window at 3 s
# and reserve the final stable sustain for a separate evaluation.
TIMES = np.expm1(np.linspace(0, np.log(97), 64)) / 32
HELD = np.arange(3.2, 3.8, .1)
NOTES = np.arange(36, 85)


def normalize(x):
    return x / np.maximum(np.linalg.norm(x, axis=-1, keepdims=True), 1e-12)


def extract(path, midi):
    pcm = np.fromfile(path, dtype="<i2").reshape(-1, 2).astype(float)
    starts = (np.r_[TIMES, HELD] * RATE).round().astype(int)
    frames = pcm[starts[:, None] + np.arange(3072)]
    windowed = frames * np.hanning(3072)[None, :, None]
    fft = np.fft.rfft(windowed, n=8192, axis=1)
    power = np.sum(abs(fft) ** 2, axis=2)
    hz = np.fft.rfftfreq(8192, 1 / RATE)
    f0 = 440 * 2 ** ((midi - 69) / 12)
    peaks = []
    for h in HARMONICS:
        # Allow for natural intonation and vibrato. Keep the bands disjoint.
        radius = min(.43 * f0, 14 + .03 * h * f0)
        band = np.abs(hz - h * f0) <= radius
        peaks.append(np.max(power[:, band], axis=1, initial=0))
    partials = normalize(np.sqrt(np.column_stack(peaks)))
    if np.any(np.sum(partials, axis=1) == 0):
        raise ValueError(f"Silent window in {path}")
    return partials[:len(TIMES)], partials[len(TIMES):]


def recordings(instrument):
    files = sorted((ROOT / "public/acoustic").glob(instrument + "*.pcm"))
    notes = np.array([int(path.stem[len(instrument):]) for path in files])
    if len(notes) < 4:
        raise ValueError(f"Missing {instrument} recordings")
    train, held = zip(*(extract(path, note) for path, note in zip(files, notes)))
    # Interpolate spectral shape between recorded pitches and hold the edge
    # outside an instrument's range. Smooth narrow resonances across neighbors.
    interp = np.stack([np.interp(NOTES, notes, row) for row in np.eye(len(notes))], axis=1)
    grid = np.einsum("ij,jth->ith", interp, train)
    return normalize(grid), notes, np.array(held)


def examples():
    flute, cello = recordings("flute"), recordings("cello")
    morph = np.linspace(0, 1, 9)
    midi, age, blend = np.meshgrid(NOTES, TIMES, morph, indexing="ij")
    inputs = np.stack([(midi - 60) / 24, 2 * np.log1p(32 * age) / np.log(97) - 1,
                       2 * blend - 1], axis=-1)
    # Interpolate amplitudes before compressing the target dynamic range.
    # The floor caps the influence of near-silent high harmonics.
    amount = morph[:, None]
    targets = normalize((1 - amount) * flute[0][:, :, None] + amount * cello[0][:, :, None])
    return inputs.reshape(-1, 3), np.log(np.maximum(.002, targets.reshape(-1, 16))), (flute, cello)


def fit(x, y, steps=6500):
    rng = np.random.default_rng(8451)
    sizes = [3, 24, 24, 16]
    params = []
    for left, right in zip(sizes, sizes[1:]):
        params.extend([rng.normal(0, (2 / (left + right)) ** .5, (left, right)), np.zeros(right)])
    params[-1][:] = y.mean(axis=0)
    mean, variance = [np.zeros_like(p) for p in params], [np.zeros_like(p) for p in params]
    w, b, v, c, u, d = params
    for step in range(1, steps + 1):
        idx = rng.integers(len(x), size=128)
        h = np.tanh(x[idx] @ w + b)
        k = np.tanh(h @ v + c)
        # Weight audible partials more heavily while retaining fine detail.
        error = (k @ u + d - y[idx]) * (.1 + np.exp(y[idx])) / len(idx)
        dk = (error @ u.T) * (1 - k * k)
        dh = (dk @ v.T) * (1 - h * h)
        grads = [x[idx].T @ dh, dh.sum(0), h.T @ dk, dk.sum(0), k.T @ error, error.sum(0)]
        rate = (.009 * (1 - step / steps) + .0003) * np.sqrt(1 - .999 ** step) / (1 - .9 ** step)
        for i, g in enumerate(grads):
            mean[i] = .9 * mean[i] + .1 * g
            variance[i] = .999 * variance[i] + .001 * g * g
            params[i] -= rate * mean[i] / (np.sqrt(variance[i]) + 1e-8)
    return [np.vstack([weight, bias]).T for weight, bias in zip(params[::2], params[1::2])]


def evaluate(layers, data):
    for endpoint, (_, notes, held) in enumerate(data):
        x = np.column_stack([(notes - 60) / 24, np.ones(len(notes)), np.full(len(notes), endpoint * 2 - 1)])
        for layer in layers[:-1]:
            x = np.tanh(x @ layer[:, :-1].T + layer[:, -1])
        out = normalize(np.exp(x @ layers[-1][:, :-1].T + layers[-1][:, -1]))
        cosine = np.sum(out[:, None] * held, axis=-1).mean()
        mae = np.abs(out[:, None] - held).mean()
        print(("flute", "cello")[endpoint], len(notes), "notes, held sustain mean cosine",
              round(cosine, 4), "amplitude MAE", round(mae, 5))
        assert cosine > .8


PREDICT = """
// Reuse the activations across synchronous calls from the performance surface.
const input = new Float32Array(3)
const first = new Float32Array(24)
const second = new Float32Array(24)

function layer(weights, values, out, activation) {
  for (let i = 0; i < weights.length; i++) {
    const row = weights[i]
    let sum = row[values.length]
    for (let j = 0; j < values.length; j++) sum += row[j] * values[j]
    out[i] = activation(sum)
  }
}

// 0 = flute, 1 = cello. Each partial is a linear amplitude at (index + 1) * f0.
// Unit spectral energy leaves level, dynamics and Nyquist filtering to the voice.
export function predictPartials(model, midi, seconds, morph, out) {
  input[0] = Math.min(1, Math.max(-1, (midi - 60) / 24))
  input[1] = 2 * Math.log1p(32 * Math.min(3, Math.max(0, seconds))) / Math.log(97) - 1
  input[2] = 2 * Math.min(1, Math.max(0, morph)) - 1
  layer(model.first, input, first, Math.tanh)
  layer(model.second, first, second, Math.tanh)
  layer(model.output, second, out, Math.exp)
  let power = 0
  for (let i = 0; i < 16; i++) power += out[i] * out[i]
  const gain = 1 / Math.sqrt(power)
  for (let i = 0; i < 16; i++) out[i] *= gain
  return out
}
"""


def export(layers):
    with (ROOT / "src/timbre-model.js").open("w", encoding="utf-8") as f:
        print("// Generated by training/timbre.py from public/acoustic. Rows end in a bias.", file=f)
        print("export const timbreModel = {", file=f)
        for name, weights in zip(("first", "second", "output"), layers):
            print(f"  {name}: [", file=f)
            for row in weights:
                print("    [" + ", ".join(f"{value:.8g}" for value in row) + "],", file=f)
            print("  ],", file=f)
        print("}", file=f)
        f.write(PREDICT)


if __name__ == "__main__":
    x, target, sources = examples()
    layers = fit(x, target)
    print(len(x), "spectral examples,", sum(layer.size for layer in layers), "parameters")
    evaluate(layers, sources)
    export(layers)
