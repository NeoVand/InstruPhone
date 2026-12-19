// Run after replacing the sustained banks. Match both channels to a window
// ending at 3.5 s and keep at least 1.5 s of natural variation per cycle.
import { readFileSync } from 'node:fs'
import { banks, samplePath } from '../src/samples.js'
function stride(pcm) {
  const end = 112000
  function difference(shift, step) {
    let error = 0
    for (let f = end - 2048; f < end; f += step) {
      const j = f * 2
      const k = (f - shift) * 2
      error += (pcm[j] - pcm[k]) ** 2 + (pcm[j + 1] - pcm[k + 1]) ** 2
    }
    return error
  }
  let best, min = Infinity
  for (let i = 48000; i < 80000; i++) {
    const error = difference(i, 15)
    if (error < min) {
      best = i
      min = error
    }
  }
  const center = best
  min = Infinity
  for (let i = center - 8; i <= center + 8; i++) {
    const error = difference(i, 1)
    if (error < min) {
      best = i
      min = error
    }
  }
  return best
}

for (const bank of ['cello', 'flute']) {
  const result = banks[bank].map(midi => {
    const buf = readFileSync(new URL('../public' + samplePath(bank, midi), import.meta.url))
    return [midi, stride(new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2))]
  })
  console.log(bank, JSON.stringify(Object.fromEntries(result)))
}
