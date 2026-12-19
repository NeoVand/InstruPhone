import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileFunction } from 'node:vm';

const boot = compileFunction(readFileSync(new URL('../public/voice.js', import.meta.url), 'utf8'),
  ['sampleRate', 'AudioWorkletProcessor', 'registerProcessor']);
const frames = 128;

// Supply the same zeroed stereo buffers and message interface as AudioWorklet.
function instrument(rate = 48000) {
  let processor;
  boot(rate, class { port = {}; }, (name, Processor) => {
    assert.equal(name, 'instru-voice');
    processor = new Processor();
  });
  return {
    send(type, controls = {}) {
      processor.port.onmessage({data: {type, freq: 220, id: 1, ...controls}});
    },
    render(seconds = frames / rate) {
      const length = Math.ceil(seconds * rate / frames) * frames;
      const left = new Float32Array(length);
      const right = new Float32Array(length);
      for (let start = 0; start < length; start += frames) {
        const output = [left, right].map(channel => channel.subarray(start, start + frames));
        assert.equal(processor.process([], [output]), true);
      }
      return {left, right};
    },
  };
}

function rms(signal) {
  return Math.sqrt(signal.reduce((sum, s) => sum + s * s, 0) / signal.length);
}

function peak(signal) {
  return signal.reduce((max, s) => Math.max(max, Math.abs(s)), 0);
}

// Project a settled segment onto one frequency without rounding to FFT bins.
function amplitude(signal, rate, frequency) {
  const phase = 2 * Math.PI * frequency / rate;
  let re = 0, im = 0;
  for (let i = 0; i < signal.length; i++) {
    re += signal[i] * Math.cos(i * phase);
    im += signal[i] * Math.sin(i * phase);
  }
  return 2 * Math.hypot(re, im) / signal.length;
}

for (const rate of [44100, 48000]) {
  test(`all timbres sound in the first buffer and track legato slides at ${rate} Hz`, () => {
    const synth = instrument(rate);
    const colors = [];
    for (let index = 0; index < 4; index++) {
      synth.send('preset', {index});
      synth.send('on');
      assert.ok(rms(synth.render().left) > .003);
      synth.render(.16);
      const {left, right} = synth.render(.16);
      assert.ok(amplitude(left, rate, 220) > .045);
      assert.ok(amplitude(left, rate, 233.08) < .016);
      assert.ok(rms(left.map((s, i) => s - right[i])) > .002);
      for (const color of colors) assert.ok(rms(left.map((s, i) => s - color[i])) > .01);
      colors.push(left);
      synth.send('move', {freq: 440});
      synth.render(.032);
      const high = synth.render(.1).left;
      assert.ok(amplitude(high, rate, 440) > .042);
      assert.ok(amplitude(high, rate, 220) < .008);
      synth.send('panic');
    }
  });
}

test('taps survive a single scheduling quantum, then decay into silence', () => {
  const synth = instrument();
  synth.send('on');
  synth.send('off');
  assert.ok(rms(synth.render(.05).left) > .04);
  synth.render(3);
  assert.ok(peak(synth.render(.2).left) < .00001);
});

test('a glissando restrikes glass modes while a small bend stays legato', () => {
  const synth = instrument();
  synth.send('preset', {index: 2});
  synth.send('space', {value: 0});
  synth.send('on');
  synth.render(2);
  const bend = 220 * 2 ** (22 / 1200);
  synth.send('move', {freq: bend});
  synth.render(.03);
  const gentle = amplitude(synth.render(.1).left, 48000, bend * 2.682);
  synth.send('move', {freq: 440});
  synth.render(.03);
  const pluck = amplitude(synth.render(.1).left, 48000, 440 * 2.682);
  assert.ok(pluck > gentle * 5 && pluck > .01);
});

test('space lengthens the tail and panic removes both note and delay state', () => {
  const synth = instrument();
  const tails = [];
  for (const value of [0, 1]) {
    synth.send('space', {value});
    synth.send('on');
    synth.render(.4);
    synth.send('off');
    synth.render(.88);
    tails.push(rms(synth.render(.25).left));
    synth.send('on');
    synth.render(.01);
    synth.send('panic');
    const {left, right} = synth.render(.2);
    assert.equal(peak(left) + peak(right), 0);
  }
  assert.ok(tails[1] > .002 && tails[1] > 10 * tails[0]);
});

test('abrupt motion and release do not introduce amplitude steps', () => {
  const synth = instrument();
  synth.send('on', {x: 0});
  let last = synth.render(.12).left.at(-1);
  for (const action of ['move', 'off']) {
    synth.send(action, {x: 1, freq: 330, energy: .98, brightness: .99});
    const {left} = synth.render(.2);
    let step = 0;
    for (const sample of left) {
      step = Math.max(step, Math.abs(sample - last));
      last = sample;
    }
    assert.ok(step < .08);
  }
});

test('loud chords, rapid retriggers and long releases stay finite and below ceiling', () => {
  const synth = instrument();
  synth.send('space', {value: 1});
  const strong = {energy: 1, brightness: 1, attack: 1, bloom: 1, vibrato: 1};
  for (let chord = 0; chord < 20; chord++) {
    synth.send('preset', {index: chord % 4});
    for (let id = 0; id < 8; id++) {
      synth.send('on', {id, freq: 110 * 2 ** (id / 2), x: id / 7, ...strong});
    }
    const {left, right} = synth.render(.043);
    for (const channel of [left, right]) {
      assert.ok(peak(channel) < .94);
      assert.ok(rms(channel) > .09);
    }
  }
});

function dryVoice(index, controls = {}) {
  const synth = instrument();
  synth.send('space', {value: 0});
  synth.send('preset', {index});
  synth.send('on', controls);
  return synth;
}

test('timbres have distinct resonances and envelopes at the same pitch and gesture', () => {
  const voices = Array.from({length: 4}, (_, index) => dryVoice(index));
  const attack = voices.map(voice => rms(voice.render(.1).left));
  const [silk, ember, glass, reed] = voices.map(voice => voice.render(.2).left);
  const harmonic = (signal, n) => amplitude(signal, 48000, 220 * n);
  assert.ok(harmonic(silk, 2) > 2 * harmonic(silk, 3));
  assert.ok(harmonic(reed, 3) > 8 * harmonic(reed, 2));
  assert.ok(harmonic(glass, 2.682) > .025);
  for (const tone of [silk, ember, reed]) assert.ok(harmonic(tone, 2.682) < .005);
  voices.forEach(voice => voice.render(.6));
  const held = voices.map(voice => rms(voice.render(.1).left));
  assert.ok(held[1] < .2 * attack[1]);  // wood decays
  assert.ok(held[0] > .85 * attack[0] && held[3] > .85 * attack[3]); // bow and reed sustain
});

test('touch has no broadband attack or sustained hiss, even at maximum attack', () => {
  // A fourth difference rejects the pitched content of a 220 Hz note
  // while retaining the high-frequency noise of the old friction generator.
  function noiseFraction(s) {
    let sum = 0;
    for (let i = 4; i < s.length; i++) {
      const hi = s[i] - 4 * s[i-1] + 6 * s[i-2] - 4 * s[i-3] + s[i-4];
      sum += hi * hi;
    }
    return Math.sqrt(sum / (s.length - 4)) / (16 * rms(s));
  }
  for (let index = 0; index < 4; index++) {
    const voice = dryVoice(index, {attack: 1});
    assert.ok(noiseFraction(voice.render(.1).left) < .00005);
    assert.ok(noiseFraction(voice.render(.2).left) < .00005);
  }
});

test('camera brings up a tuned octave and tilt opens the upper partials of held notes', () => {
  for (let index = 0; index < 4; index++) {
    const voice = dryVoice(index);
    voice.render(.12);
    const ratio = (signal, n) => amplitude(signal, 48000, 220 * n) / amplitude(signal, 48000, 220);
    const before = ratio(voice.render(.1).left, 2);
    voice.send('move', {shimmer: 1});
    voice.render(.06);
    const after = ratio(voice.render(.1).left, 2);
    assert.ok(after > before + .45, 'camera octave on voice ' + index);
    const partial = [3, 3, 4, 3][index];
    voice.send('move', {tilt: 0});
    voice.render(.08);
    const dark = ratio(voice.render(.1).left, partial);
    voice.send('move', {tilt: 1});
    voice.render(.08);
    const bright = ratio(voice.render(.1).left, partial);
    assert.ok(bright > dark * 1.7, 'tilt contrast on voice ' + index);
  }
});

test('LFO pulses at the selected rate between gestures and tapers out cleanly', () => {
  const synth = dryVoice(3, {vibrato: 0})
  synth.render(.25)
  synth.send('modulation', {depth: .85, rate: 2})
  const cycles = synth.render(1).left
  const at = time => rms(cycles.subarray(48000 * (time - .025), 48000 * (time + .025)))
  assert.ok(at(.125) > 2.5 * at(.375))
  assert.ok(at(.625) > 2.5 * at(.875))
  synth.send('modulation', {depth: 0, rate: 1})
  synth.render(.2)
  const flat = synth.render(.5).left
  const ratio = rms(flat.subarray(0, 12000)) / rms(flat.subarray(12000, 24000))
  assert.ok(ratio > .88 && ratio < 1.12)
})
