import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { Recorder } from '../src/recorder.js';

const source = readFileSync(new URL('../public/capture.js', import.meta.url), 'utf8');

// Exercise the actual render code through transferable buffers as in a browser.
function instrument(t, sampleRate) {
  let Capture, processor, loads = 0;
  const destination = {};
  const context = { sampleRate, destination, audioWorklet: {
    async addModule(path) {
      assert.equal(path, '/capture.js');
      loads++;
      vm.runInNewContext(source, {
        sampleRate,
        registerProcessor(name, type) {
          assert.equal(name, 'instru-capture');
          Capture = type;
        },
        AudioWorkletProcessor: class { constructor() { this.port = Capture.port; } },
      });
    },
  } };
  const outputs = new Set([destination]);
  const recorder = new Recorder(context, {
    connect(node) { outputs.add(node); },
    disconnect(node) { assert.ok(outputs.delete(node)); },
  });
  globalThis.AudioWorkletNode = class {
    constructor(ctx, name) {
      assert.equal(ctx, context);
      assert.equal(name, 'instru-capture');
      const { port1, port2 } = new MessageChannel();
      this.port = port1;
      Capture.port = port2;
      processor = new Capture();
    }
    connect(node) { assert.equal(node, destination); }
    disconnect() {}
  };
  t.after(() => {
    delete globalThis.AudioWorkletNode;
    processor?.port.close();
  });
  return {
    recorder,
    render: (...channels) => processor.process([channels]),
    checkIdle() {
      assert.deepEqual(outputs, new Set([destination]));
      assert.equal(loads, 1);
    },
  };
}

test('WAV preserves stereo, sample rate and the partial last block', async t => {
  const { recorder, render, checkIdle } = instrument(t, 44100);
  await recorder.start();
  render([0, 0.5, 1, 2], [-0.25, 0.125, -1, -2]);
  const blob = await recorder.stop();
  checkIdle();
  assert.equal(blob.type, 'audio/wav');
  const wav = Buffer.from(await blob.arrayBuffer());
  assert.equal(wav.length, 60);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(4), 52);
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(wav.readUInt16LE(20), 1);
  assert.equal(wav.readUInt16LE(22), 2);
  assert.equal(wav.readUInt32LE(24), 44100);
  assert.equal(wav.readUInt32LE(28), 44100 * 4);
  assert.equal(wav.readUInt16LE(34), 16);
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  assert.equal(wav.readUInt32LE(40), 16);
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => wav.readInt16LE(44 + i * 2)),
    [0, -8192, 16384, 4096, 32767, -32768, 32767, -32768]);
});

test('hard limit at two minutes, no stale audio in the next take', async t => {
  // Simulate a short clock that hits the limit partway through a render quantum.
  const sampleRate = 257;
  const { recorder, render, checkIdle } = instrument(t, sampleRate);
  await recorder.start();
  const silence = new Float32Array(128);
  for (let i = 0; i < sampleRate * 120; i += 128) render(silence);
  assert.equal(render([1]), false);
  const full = await recorder.stop();
  assert.equal(full.size, 44 + 120 * sampleRate * 4);
  checkIdle();

  await recorder.start();
  render(new Float32Array(2050).fill(0.25));
  const wav = Buffer.from(await (await recorder.stop()).arrayBuffer());
  assert.equal(wav.length, 44 + 2050 * 4);
  assert.equal(wav.readInt16LE(wav.length - 2), 8192);
  checkIdle();
});
