import test from 'node:test';
import assert from 'node:assert/strict';
import { Sensors } from '../src/sensors.js';

const neutral = { tilt: .5, rotation: 0, roll: .5, light: .5, movement: 0 };

function replace(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original);
    else delete globalThis[name];
  });
}

function setup(t) {
  let now = 0;
  replace(t, 'performance', { now: () => now });
  const events = [];
  const device = new Sensors((...args) => events.push(args));
  t.after(() => device.stopAll());
  const track = { stop: t.mock.fn() };
  const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
  const mediaDevices = { getUserMedia: t.mock.fn(async () => stream) };
  replace(t, 'navigator', { mediaDevices });
  const frame = (ms = 16) => {
    now += ms;
    return device.read();
  };
  return { device, frame, events, mediaDevices, track, stream };
}

test('a late permission grant after stopAll releases the capture immediately', async t => {
  const { device, events, frame, mediaDevices, track } = setup(t);
  const permission = device.enable('camera');
  device.enable('camera');
  device.stopAll();
  await permission;
  assert.equal(mediaDevices.getUserMedia.mock.callCount(), 1);
  assert.deepEqual(Object.keys(mediaDevices.getUserMedia.mock.calls[0].arguments[0]), ['video']);
  assert.equal(track.stop.mock.callCount(), 1);
  assert.deepEqual(events.map(e => e[1]), ['pending', 'off']);
  assert.deepEqual(frame(), neutral);
});

test('only recognized inputs can open a media device', async t => {
  const { device, mediaDevices } = setup(t);
  await device.enable('touch');
  assert.equal(mediaDevices.getUserMedia.mock.callCount(), 0);
});

test('a denied camera can be requested again without touching other inputs', async t => {
  const { device, frame, events, mediaDevices } = setup(t);
  mediaDevices.getUserMedia = async () => { throw { name: 'NotAllowedError' }; };
  await device.enable('camera');
  assert.match(events.at(-1)[2], /Camera access denied/);
  delete navigator.mediaDevices;
  await device.enable('camera');
  assert.match(events.at(-1)[2], /unavailable/);
  assert.deepEqual(events.map(e => e[1]), ['pending', 'error', 'pending', 'error']);
  assert.deepEqual(frame(), neutral);
});

test('camera reports light and optical change, then releases the video and stream', async t => {
  const { device, frame, track } = setup(t);
  const video = { play: async () => {}, pause: t.mock.fn(), readyState: 4 };
  const pixels = new Uint8ClampedArray(24 * 18 * 4);
  const canvas = { getContext: () => ({
    drawImage: t.mock.fn(), getImageData: () => ({ data: pixels }),
  }) };
  replace(t, 'document', { createElement: name => name === 'video' ? video : canvas });
  await device.enable('camera');
  assert.ok(video.playsInline && video.muted);
  assert.equal(frame().movement, 0);
  assert.ok(frame(100).light < .2);
  pixels.fill(255, 0, pixels.length / 2);
  assert.ok(frame(100).movement > .5);
  pixels.reverse();
  assert.ok(frame(100).movement > .85);
  pixels.fill(255);
  for (let i = 0; i < 10; i++) frame(100);
  assert.ok(frame().movement < .01);
  assert.ok(frame().light > .98);
  device.stopAll();
  assert.equal(video.srcObject, null);
  assert.equal(track.stop.mock.callCount(), 1);
  assert.deepEqual(frame(), neutral);
});

test('a camera that cannot start playback releases its stream', async t => {
  const { device, track, events } = setup(t);
  const video = { play: async () => { throw { name: 'NotReadableError' }; }, pause() {} };
  replace(t, 'document', { createElement: () => video });
  await device.enable('camera');
  assert.match(events.at(-1)[2], /Camera is busy/);
  assert.equal(video.srcObject, null);
  assert.equal(track.stop.mock.callCount(), 1);
});

test('motion requests iOS permission in the gesture and centers on the first real sample', async t => {
  const { device, events, frame } = setup(t);
  const requestPermission = t.mock.fn(async () => 'granted');
  const win = new EventTarget();
  win.DeviceMotionEvent = { requestPermission };
  replace(t, 'window', win);
  const motion = (g, speed) => win.dispatchEvent(Object.assign(new Event('devicemotion'), {
    accelerationIncludingGravity: g, rotationRate: { beta: speed },
  }));
  const start = device.enable('motion');
  assert.equal(requestPermission.mock.callCount(), 1);
  await start;
  motion(null, null);
  assert.equal(events.at(-1)[1], 'pending');
  motion({ x: 0, y: -5, z: -8 }, 0);
  assert.equal(events.at(-1)[1], 'on');
  assert.deepEqual(frame(90), neutral);
  motion({ x: 4, y: -8, z: -2 }, 300);
  const onset = frame(80);
  assert.ok(onset.roll > .5 && onset.tilt > .5 && onset.rotation > .8);
  for (let i = 0; i < 5; i++) {
    motion({ x: 4, y: -8, z: -2 }, 300);
    frame(50);
  }
  const moved = frame();
  assert.ok(moved.roll > .7 && moved.tilt > .85 && moved.rotation > .95);
  assert.ok(frame(600).rotation < .01);
  assert.deepEqual(events.map(e => e[1]), ['pending', 'on']);
  device.disable('motion');
  assert.deepEqual(frame(), neutral);
  requestPermission.mock.mockImplementation(async () => 'denied');
  await device.enable('motion');
  assert.match(events.at(-1)[2], /Motion access denied/);
});

test('camera adapts to the room and detects covers, uncovering and small local waves', async t => {
  const { device, frame } = setup(t);
  const video = { play: async () => {}, pause() {}, readyState: 4 };
  const pixels = new Uint8ClampedArray(24 * 18 * 4).fill(78);
  const canvas = { getContext: () => ({
    drawImage() {}, getImageData: () => ({ data: pixels }),
  }) };
  replace(t, 'document', { createElement: name => name === 'video' ? video : canvas });
  await device.enable('camera');
  assert.deepEqual(frame(), neutral);
  for (let i = 0; i < 5; i++) {
    pixels.fill(i % 2 === 0 ? 80 : 78);
    assert.equal(frame(50).movement, 0, 'tiny exposure fluctuations stay still');
  }
  pixels.fill(16);
  assert.ok(frame(50).movement > .85, 'complete cover is a gesture');
  for (let i = 0; i < 40; i++) frame(100);
  assert.ok(frame().light < .05, 'holding a shadow sustains the change');
  pixels.fill(78);
  assert.ok(frame(50).movement > .85);
  for (let i = 0; i < 10; i++) frame(100);
  const back = frame();
  assert.ok(Math.abs(back.light - .5) < .02 && back.movement < .01);
  pixels.fill(175, 0, pixels.length / 10);
  assert.ok(frame(50).movement > .7, 'a wave through a small fraction of the view registers');
});

test('a small intentional roll responds while resting tremor stays in tune', async t => {
  const { device, frame } = setup(t);
  const win = new EventTarget();
  win.DeviceMotionEvent = {};
  win.orientation = 0;
  replace(t, 'window', win);
  await device.enable('motion');
  function rotate(degrees, beta = 0) {
    const radians = degrees * Math.PI / 180;
    win.dispatchEvent(Object.assign(new Event('devicemotion'), {
      accelerationIncludingGravity: { x: 9.8 * Math.sin(radians), y: 0, z: -9.8 * Math.cos(radians) },
      rotationRate: { beta },
    }));
    return frame(50);
  }
  assert.deepEqual(rotate(0), neutral);
  assert.deepEqual(rotate(.8, 3), neutral);
  const moved = rotate(10, 45);
  assert.ok(moved.roll > .51 && moved.roll < .57, 'modest wrist movement remains controllable');
  assert.ok(moved.rotation > 0 && moved.rotation < .1);
  win.orientation = 90;
  assert.equal(rotate(10).roll, .5, 'changing orientation resets the musical center');
});

test('linear acceleration cancels, tilt does not inject spin and both gravity signs track alike', async t => {
  const { device, frame } = setup(t);
  const win = new EventTarget();
  win.DeviceMotionEvent = {};
  replace(t, 'window', win);
  for (const sign of [-1, 1]) {
    await device.enable('motion');
    function read(x, y, z, acceleration, alpha = 0, beta = 0) {
      win.dispatchEvent(Object.assign(new Event('devicemotion'), {
        accelerationIncludingGravity: { x: sign * x, y: sign * y, z: sign * z },
        acceleration, rotationRate: { alpha, beta, gamma: 0 },
      }));
      return frame(16);
    }
    assert.deepEqual(read(0, 0, 9.8), neutral);
    for (const kick of [4, -3, 2, -1]) {
      assert.deepEqual(read(kick, -kick, 9.8, { x: sign * kick, y: -sign * kick, z: 0 }), neutral);
    }
    assert.deepEqual(read(0, 0, 29), neutral, 'an implausible acceleration spike cannot bend pitch');
    let moved;
    for (let n = 0; n < 6; n++) moved = read(-1.7, 1.7, 9.5, null, 0, 28);
    assert.ok(moved.roll > .54 && moved.tilt > .54 && moved.rotation === 0);
    const twist = read(-1.7, 1.7, 9.5, null, 85).rotation;
    assert.ok(twist > .08 && twist < .2, 'a deliberate twist fades in gradually');
    device.disable('motion');
  }
});

test('motion has a stable pitch axis near edge-on and rejects single-frame shocks', async t => {
  const { device, frame } = setup(t);
  const win = new EventTarget();
  win.DeviceMotionEvent = {};
  replace(t, 'window', win);
  await device.enable('motion');
  function read(x, y, z) {
    win.dispatchEvent(Object.assign(new Event('devicemotion'), {
      accelerationIncludingGravity: { x, y, z },
    }));
    return frame(16);
  }
  assert.deepEqual(read(9.8, .001, 0), neutral);
  assert.deepEqual(read(0, 0, -9.8), neutral, 'wait for a usable resting grip');
  assert.ok(read(9.8, 0, 0).roll < .501, 'one bad sample has bounded influence');
  for (let i = 0; i < 40; i++) {
    const jitter = i % 2 ? .008 : -.008;
    const values = read(9.8, jitter, -jitter);
    assert.equal(values.tilt, .5, 'tiny changes of y and z should not flip pitch');
  }
  assert.equal(read(9.8, 0, 0).roll, 1, 'full intentional deflection remains available');
});

test('motion stays gentle near center, retains travel past 20° and reaches both limits smoothly', async t => {
  const { device, frame } = setup(t);
  const win = new EventTarget();
  win.DeviceMotionEvent = {};
  replace(t, 'window', win);
  await device.enable('motion');
  function hold(degrees, alpha = 0) {
    const a = degrees * Math.PI / 180;
    let reading;
    for (let i = 0; i < 40; i++) {
      win.dispatchEvent(Object.assign(new Event('devicemotion'), {
        accelerationIncludingGravity: { x: 9.8 * Math.sin(a), y: 0, z: -9.8 * Math.cos(a) },
        rotationRate: { alpha, beta: 0, gamma: 0 },
      }));
      const previous = reading;
      reading = frame(16);
      if (previous) assert.ok(Math.abs(reading.roll - previous.roll) < .07);
    }
    return reading;
  }
  assert.deepEqual(hold(0), neutral);
  assert.deepEqual(hold(1.9, 15), neutral);
  const gentle = hold(10, 50);
  assert.ok(gentle.roll > .55 && gentle.roll < .59);
  assert.ok(gentle.rotation > .08 && gentle.rotation < .14);
  const middle = hold(20, 90);
  assert.ok(middle.roll > .75 && middle.roll < .8);
  assert.ok(middle.rotation > .4 && middle.rotation < .5);
  const near = hold(30, 155);
  assert.ok(near.roll > .9 && near.roll < .99);
  assert.ok(near.rotation > .9 && near.rotation < 1);
  assert.equal(hold(37).roll, 1);
  assert.equal(hold(-37).roll, 0);
  assert.equal(hold(0).roll, .5);
});
