# Voicing the expression network

The network maps each finger and its sensor context to energy, brightness, vibrato, bloom and attack. The gesture score in [train.py](train.py) defines the training targets. A firmer touch increases energy and sharpens the attack. Pressure keeps shaping a held note after the initial strike fades. Finger height has a stronger influence on brightness, with a gentler response near the top of the string to keep firm touches from sounding brittle.

The pressure input ranges from 0 for a light touch through 0.5 at rest to 1 for a firm touch. It can be estimated from contact size on displays that report no force. With all other inputs at rest, the learned response before instrument-specific adjustments is approximately

| Pressure | Energy | Brightness | Vibrato | Bloom | Attack |
| --- | --- | --- | --- | --- | --- |
| Light | 0.40 | 0.30 | 0.10 | 0.34 | 0.29 |
| Neutral | 0.62 | 0.45 | 0.10 | 0.38 | 0.50 |
| Firm | 0.84 | 0.60 | 0.10 | 0.42 | 0.71 |

Training uses 65,536 seeded synthetic gestures, including stationary fingers, disabled sensors and neutral pressure. An additional 8,192 synthetic gestures check the fit to the score. The largest mean absolute error among the five outputs was 0.00431. This measures approximation error. Musical quality and latency require playing tests. The training data contain no camera frames, emotion labels or personal performances.

Rebuild and verify the gesture network from the repository root.

```sh
uv run --with numpy==2.5.5 training/train.py
node --test tests/expression.test.mjs
```

Training replaces `src/expression-weights.js`. Both builds run inference locally in JavaScript. Height, pressure, tilt, ambient light and strike rest at 0.5. Slide speed, rotation, camera movement and note age rest at 0. Age reaches 1 after two seconds. Each pass centers all nine features to [−1, 1], evaluates 24 tanh neurons and reads five sigmoid outputs. There are 365 learned parameters including biases. The controls can change on each event without waiting for another frame.

## Learning the sound of a held note

[The timbre trainer](timbre.py) fits a separate network to 13 cello and seven flute notes from [VSCO 2 Community Edition](../public/acoustic/LICENSE.txt). It reads both channels at 32 kHz, measures the first 16 harmonics in 96 ms windows and normalizes their combined power. The measurements come from 64 positions across the first three seconds of each recording. Amplitudes are interpolated over 49 pitches and nine flute-to-cello positions. This gives 28,224 training examples. The interpolated pitches and blends are derived examples. They do not represent additional performances.

The inputs are MIDI pitch, log elapsed time and timbre position. Two layers of 24 tanh units predict 16 log amplitudes. The network has 1,096 parameters including biases. Beyond three seconds it holds the final learned spectrum. Flux uses this spectrum directly, and Aurora fades it in behind a recorded piano attack. The instrument adds a pressure-dependent adjustment to the upper partials, rolls off frequencies near Nyquist, builds a periodic waveform and crossfades between updates on the audio thread.

Rebuild and verify the model from the repository root with the following commands.

```sh
uv run --with numpy==2.5.5 training/timbre.py
node --test tests/timbre-model.test.mjs tests/acoustic.test.mjs
```

The test independently measures a later section of the same recordings. It checks similarity of harmonic profiles. Performance with new performers and the subjective sound remain listening questions. The bundled weights run in JavaScript on the device CPU.

If the sustained recordings change, run `node training/loops.mjs` and update the stride tables in `src/samples.js`. This script minimizes the difference between stereo waveforms at each loop crossfade.
