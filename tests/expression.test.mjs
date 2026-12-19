import test from 'node:test';
import assert from 'node:assert/strict';
import { express } from '../src/expression.js';

const responses = {
  height: ['brightness', .45],
  speed: ['brightness', .12],
  pressure: ['attack', .3],
  tilt: ['bloom', .3],
  rotation: ['vibrato', .4],
  light: ['brightness', .35],
  movement: ['bloom', .12],
  age: ['bloom', .15],
  strike: ['attack', .35],
};

test('neutral touch has the intended voice with every sensor disabled', () => {
  const expected = {energy: .62, brightness: .45, vibrato: .10, bloom: .38, attack: .5};
  const neutral = express();
  assert.deepEqual(Object.keys(neutral), Object.keys(expected));
  assert.deepEqual(neutral, express({
    height: .5, speed: 0, pressure: .5, tilt: .5,
    rotation: 0, light: .5, movement: 0, age: 0, strike: .5,
  }));
  for (const [key, value] of Object.entries(expected)) {
    assert.ok(Math.abs(neutral[key] - value) < .02, key);
  }
});

test('controls stay bounded across every combination of sensor extremes', () => {
  const features = Object.keys(responses);
  for (let mask = 0; mask < 2 ** features.length; mask++) {
    const gesture = Object.fromEntries(features.map((f, i) => [f, (mask >> i) & 1]));
    for (const value of Object.values(express(gesture))) {
      assert.ok(value >= 0 && value <= 1);
    }
  }
  assert.deepEqual(express({rotation: Infinity, pressure: NaN, tilt: null}), express());
  assert.deepEqual(express({height: -3, age: 5}), express({height: 0, age: 1}));
});

test('sensor sweeps are smooth and change the intended parameter audibly', () => {
  for (const [feature, [control, range]] of Object.entries(responses)) {
    const low = express({[feature]: 0});
    let previous = low;
    for (let i = 1; i <= 100; i++) {
      const next = express({[feature]: i / 100});
      assert.ok(next[control] > previous[control], feature);
      for (const key in next) {
        assert.ok(Math.abs(next[key] - previous[key]) < .012, feature + ' → ' + key);
      }
      previous = next;
    }
    assert.ok(previous[control] - low[control] > range, feature);
  }
});

test('pressure changes loudness, tone and articulation independently of height and initial strike', () => {
  for (const age of [0, 1]) {
    for (const height of [0, .5, 1]) {
      const at = pressure => express({height, age, pressure, strike: .5});
      const light = at(0);
      let previous = light;
      for (let i = 1; i <= 50; i++) {
        const next = at(i / 50);
        for (const key of ['energy', 'brightness', 'attack']) {
          assert.ok(next[key] > previous[key], key);
        }
        previous = next;
      }
      const firm = at(1);
      assert.ok(firm.energy - light.energy > .33);
      assert.ok(firm.brightness - light.brightness > .17);
      assert.ok(firm.attack - light.attack > .37);
      assert.ok(firm.brightness < .82);
      assert.ok(firm.vibrato < .2);
    }
  }
});

test('fast runs restrain the bloom of held notes', () => {
  const bloom = speed => express({speed, age: 1}).bloom - express({speed}).bloom;
  assert.ok(bloom(0) > bloom(1) + .1);
});
