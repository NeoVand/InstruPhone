# InstruPhone

A polyphonic instrument for iPhone, available as an Xcode app or in Safari. Both share 11 voices, two local neural networks and a luminous creature that moves as you play. The web version also works with a mouse and keyboard. The app bundles its own recordings. The web edition loads about 35 MB of sounds from the same origin on first use. Neither edition requires an account or a cloud model.

## Play on an iPhone with Xcode

1. Open [ios/InstruPhone.xcodeproj](ios/InstruPhone.xcodeproj) in Xcode. The deployment target is iOS 17 or later. For the simulator, select an iPhone and press **⌘R**.
2. For a physical phone, connect it with a USB data cable, unlock it and confirm the Mac and iPhone trust prompts. Select your iPhone as the run destination.
3. If required, go to **Settings → Privacy & Security → Developer Mode** on the phone after pairing begins. Restart when prompted, then unlock and confirm **Enable**. Review [Apple’s Developer Mode guidance](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device/) before enabling it.
4. Select the InstruPhone target under **Signing & Capabilities**. Use automatic signing and your Apple development team. You can also set `DEVELOPMENT_TEAM` and, if needed, a unique `PRODUCT_BUNDLE_IDENTIFIER` in the ignored file `ios/Local.xcconfig`. Keep credentials in Xcode and Keychain.
5. Press **⌘R** with the phone unlocked. Once installed, open **InstruPhone** on the phone. Touch needs no sensor permissions. Motion and Camera request access when tapped. **Save WAV** opens the iOS Files picker.

Xcode copies `index.html`, `src/` and `public/` directly into the app. Rebuild to pick up edits. A small server bound to `127.0.0.1` on a random port gives WKWebView a local origin for modules, audio worklets and sensors. The iOS build runs offline without Node, the Mac, a service worker or a hosted website.

## First phrase

Open InstruPhone. Start with the phone speaker at a moderate volume or use wired headphones. If the phone is silent, check media volume and Silent mode.

1. With **Grand** and **C Pentatonic**, hold C3 and G3 halfway up the screen. Tap E3 with a third finger. Slide that finger upward and rock it gently from side to side. Only that finger bends.
2. Keep C3 down and slide G3 to A3. Drag back down to soften the chord. Turn the phone sideways for more range on wider screens.
3. Hold a string on **Grand**. Tap the right arrow with another finger for **Flux**, then slide the held note slowly up and down to change its timbre. Tap the voice name to jump to a different instrument. Without a held note, the arrows preview the last pitch when Touch is on and recording is off.
4. Tap **C Pentatonic** to change the root, scale or register. Enable **One-finger chords** and alternate C3, A3, E3 and G3. Slide slowly between strings. Each finger plays three notes in the selected scale, with up to two chords at once.
5. Hold C3 on **Cello** or **Flux**. Keep the fingertip in place and flatten it slowly. A wider contact expands the ring and swells that note. Try the same gesture while holding another note steady. Set **Touch response** in the upper-right sliders to adjust the sensitivity. At zero, vertical placement still controls dynamics.
6. Turn on **Motion** at a comfortable playing angle. Tilt to soften or open the filter. Tap **Filter** beside the scale while holding a note to change the assignment. **Filter** has depth and cutoff controls. **LFO** pulses the volume of the chord together. Set the depth and base rate, then tip to vary speed. **Pitch** lets you roll to bend up or down, initially by at most 40 cents. Tap **Recenter** to adopt the current grip. Close the panel with × to keep playing, or tap Motion again to turn it off.
7. Turn on **Camera**. Shade the lens to darken the sound, or wave over a held note for a shimmering octave. In the iOS app, lift your fingers from the screen and show your palm to the front camera. When the tracking ring appears, pinch thumb and index finger together, move sideways to choose notes, then open to release. Keep your wrist in view.
8. Tap the red dot to record. Stop, listen and save the stereo WAV. The two-minute limit bounds memory use. Sound settings can reopen the latest take until it is replaced or the app closes.

Tap the voice name for a timbre list. The sliders at the upper right open volume, reverb, touch response, the last recording and **How to play**. Physical keyboard shortcuts follow the middle row starting at A, then Z, X, C, V for extra strings. Shift makes a brighter attack.

## Voice guide

| Voice | What to play |
|---|---|
| Grand | The default recorded Yamaha C5. Brush near the bottom or strike high for a bright entrance. |
| Flux | Hold a note and slide vertically. Each finger steers its own learned flute-to-cello spectrum. |
| Cello | Lean into a slow phrase. The recorded bow sustains as long as you hold it. |
| Harp | Sweep several strings in succession. Each fresh pluck rings over the last. |
| Choir | Slide up to open a synthesized vowel from “oo” to “ah”. |
| Flute | Vary fingertip width during a sustained note. The flute plays an octave above the displayed keys. |
| Aurora | Sustain a piano note until the neural layer swells through it. |
| Silk, Ember, Glass, Reed | Synthesized strings, a wooden mallet, a crystal bowl and a clarinet-like bore, respectively. |

The control design draws on [Expressive E’s Osmose](https://www.expressivee.com/2-25-osmose) for independent finger gestures and [SWAM Violin](https://www.audiomodeling.com/products/swam-violin) for continuous control of tone. Vertical position supplies dynamics even on screens that report constant pressure. The [DDSP project](https://magenta.tensorflow.org/ddsp) inspired the separation of harmonic prediction from signal generation. InstruPhone trains its own small model.

## Run or deploy the web version

Use Node 22.2 or newer. The app has no runtime package dependencies. Run commands inside this folder.

- `npm start` builds the app and serves it on port 3000. The PORT environment variable overrides the default.
- `npm run dev` serves source files directly. Use a fresh origin to avoid an installed worker serving a previous build.
- `npm run build` generates the static site in `dist/`. Serve its contents at the root of an HTTPS origin. The service worker caches the listed local assets and activates a complete update in the background. Save your latest recording before reloading to see an update. Browser storage can be evicted by the operating system.

Open the HTTPS link directly in Safari. To install the progressive web app, choose **Share → Add to Home Screen**. Launch the installed copy online once to fill its local cache before playing offline. The web app needs a secure origin or localhost for audio worklets, device access and offline installation.

## How it responds

`src/play.js` sends each contact to the instrument as soon as the event arrives. A narrow overlap between adjacent notes rejects jitter. A small local pitch displacement relaxes to the center so vibrato and in-tune chords can coexist. Capture and animation updates continue while a finger rests. The creature uses a separate worker when available and skips visual frames under load to protect input response.

### The creature

Hold a fingertip near one wing. Watch the eyes turn first, then move quickly to the opposite side. The shoulder turns ahead of the wing tip. Each fresh contact has a small companion that circles the finger, follows a slide and swims back on release. A chord gives the creature several things to watch. Leave the screen untouched and it follows the glints in the water.

- `src/life.js` advances the simulation at a fixed 60 steps per second. Its gaze, blinks, breathing, depth, posture and swimming strokes evolve separately. The fins and feelers have 62 independently driven rays, each with 15 articulated segments in three dimensions. The solver integrates inertia, muscle drive, water drag and local contact forces. It limits curvature, couples neighboring rays through elastic tissue and restores segment lengths in a final pass. A long gap between frames pauses the simulation after five steps to avoid a large catch-up burst.
- `src/current.js` carries the body and finger wakes through a grid of three-component velocities with advection and a pressure projection. Sampling the grid at a depth-dependent offset gives the membranes and drifting particles a shared current. Schools of luminous plankton steer together, scatter and regroup.
- `src/hearing.js` listens to the synth output after the volume control. The audio spectrum drives the depth of the body, glow of the head and motion of the feelers. Attacks open the fins. Reverb continues to influence the creature after release. This tap requires no microphone permission.
- `src/paint.js` projects the animated rays into curved surfaces, shades the translucent head and eyes and accumulates their light in a linear buffer. The drawing uses no image textures or recorded animation. The renderer measures its own frame times and lowers foreground resolution after sustained overruns. The physics step and Metal layer keep their own timing. A touch sends a pulse along the nearer wing and out through the others. Reduce Motion holds the body still while note energy and sensor input can change its brightness.
- On iPhone, `ios/InstruPhone/TideView.swift` renders the water behind the transparent creature. Its Metal shader draws the refracted light, waterline, particles and ripples from up to eight contacts. It compiles locally on launch and receives the touch positions, mix levels and sensor values from WebKit. A lighter background is available in Safari and if Metal setup fails. The [generated design study](design/tide-concept.md) is a visual reference only.

### Input and sound

The iOS app observes [UIKit contact radius](https://developer.apple.com/documentation/uikit/uitouch/majorradius) in its own window. WebKit keeps handling taps and slides normally. `src/contact.js` associates native sizes with the playing fingers, preserves their identities through crossings and smooths each trajectory. The first width shapes the strike. Later changes relative to that finger’s initial footprint shape the held note. Size estimates pressure indirectly, and may vary with finger angle. Browsers use [pointer width](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/width) and height when available. Devices reporting no width keep neutral dynamics until the player slides.

`src/sensors.js` removes linear acceleration from gravity and calibrates tilt and roll to the initial grip, with a 2° resting zone and smooth travel through 36°. `src/motion.js` routes one effect at a time. Filter starts at 32% depth. The LFO runs on the audio thread ahead of the room effect. Pitch requires explicit selection. Motion colors the reflections while the creature and simulated current stay independent of the phone’s orientation. With Touch off, a deliberate twist can play a note and roll selects the string without bending it. Backgrounding releases sensors. Only the instrument mix enters the recorder.

While Camera is active in the iOS app, `src/hand.js` supplies small frames to `HandTracker.swift` for local hand pose detection with Apple Vision. The detector measures the distance between two fingertips relative to palm length. Two close observations start a pinch. The note ends when the fingers separate or the hand leaves the frame. Light and movement analysis still work without a pose. Sensor data stays on this device. The app neither stores camera images nor specifies which compute unit Vision must use.

`src/expression.js` runs a 9 → 24 → 5 neural network per active note. It maps gesture dynamics to energy, brightness, vibrato, resonance and attack, with continuous control during a note. Its 365 parameters were fitted to 65,536 synthetic gestures scored with hand-designed response curves. This is an expressive mapping with no training on human emotion labels. See [training](training/README.md) for details and reproduction.

`src/samples.js` prioritizes the center of the keyboard, then transfers the full library to the audio thread. The 18 stereo [Salamander Grand Piano recordings by Alexander Holm](public/piano/LICENSE.txt) are adapted under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The other 34 stereo [VSCO 2 Community Edition recordings](public/acoustic/LICENSE.txt) are CC0. The worklet interpolates recorded notes at the current pitch and crossfades the cello and flute into phase-matched sustain loops.

`src/timbre-model.js` predicts 16 harmonic amplitudes from pitch, note age and gesture for Flux and Aurora. It was trained on the bundled flute and cello. Inference runs locally on the CPU, outside the audio callback. [Training notes](training/README.md) cover the recordings, fit and tests. Apple’s Neural Engine is not required.

`public/voice.js` runs in an AudioWorklet. It interpolates control changes and generates stereo samples with voice-specific harmonics, resonant attacks, pitch-tracking filters, an octave layer, and an eight-line feedback reverb. Up to eight simultaneous notes have additional release slots. `public/capture.js` taps the final mix in parallel.

## Verification

- In Xcode’s **Edit Scheme → Run → Arguments**, add `--check-instrument` to a Debug launch. Look for `InstruPhone check` in the console. Expect a secure context, six keys in portrait, a worker response, a true `contactBridge`, running audio, two channels and a nonzero peak for each voice. The paint fields measure foreground worker activity during a short window at launch. They do not measure Metal frame rate or touch-to-sound latency. This silent test probes sensor API availability without requesting access. Add `--check-export` to also open the Files picker with a synthetic WAV. Disable both arguments for normal use.
- `npm test` runs the Node tests for tuning, gesture mapping, sensors, synthesis, stereo export, fluid wakes, joint lengths, independent motion and response to the audio spectrum.
- `node examples/render.mjs First-Light.wav` reproduces a 23-second original composition through Grand, Cello, Flute, Harp, Flux, Choir and Aurora using a scripted performance. This render uses a single final gain adjustment.
- For optional browser tests, install Playwright and its Chromium and WebKit browsers in a test environment. Run `npm run build`, then `node tests/mobile.cjs chromium` and `node tests/mobile.cjs webkit`. Each starts its own local server and switches it off to verify offline operation.
- With `npm start` running on port 3000, `node tests/gestures.cjs` uses Chromium a simulated camera, touch-width updates, motion events and three separate touch points. Set CHROME to a system Chromium executable if needed.

Browser tests exercise mobile layouts and real audio worklets. They do not measure iPhone speaker latency. For a physical trial, test both portrait and landscape, rapid repeated taps, chord tracking, individual touch widths in a chord, motion depth, LFO rate, recentering and recovery after an interruption. Compare the speaker with wired headphones. Bluetooth can add substantial delay. A call or audio-route change can truncate the final recording buffer.

DM Sans and Instrument Serif are bundled under the SIL Open Font License. License files are in `public/fonts/`.
