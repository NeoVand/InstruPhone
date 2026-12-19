import { express } from './expression.js'

// Name, playing technique, audio patch, visual palette.
export const voices = [
  ['Grand', 'Concert piano. Touch high for a bright attack or brush the strings near the bottom.', 4, 0],
  ['Flux', 'A neural voice. Slide up from the round sound of a flute into the grain of a cello.', 9, 3],
  ['Cello', 'A single bow. Move up to lean into each note. Rock one finger for vibrato.', 5, 1],
  ['Harp', 'Plucked strings. Sweep across several notes and let them ring.', 6, 2],
  ['Choir', 'A small vocal ensemble. Glide up from “oo” through “oh” to “ah”.', 8, 0],
  ['Flute', 'A concert flute an octave higher. Lean into the note to carry the phrase.', 7, 3],
  ['Aurora', 'Hold a piano note. Lift the sound into a sustained halo with a slow upward slide.', 10, 2],
  ['Silk', 'Two synthesized strings bloom around a soft attack.', 0, 0],
  ['Ember', 'A wooden bar. A round mallet strike and a quick decay.', 1, 1],
  ['Glass', 'A struck crystal bowl with a long, beating ring.', 2, 2],
  ['Reed', 'A low clarinet voice. Rock a fingertip to bend the tone.', 3, 3],
]
export const scales = {
  Pentatonic: [0, 2, 4, 7, 9],
  Minor: [0, 2, 3, 5, 7, 8, 10],
  Major: [0, 2, 4, 5, 7, 9, 11],
  Dorian: [0, 2, 3, 5, 7, 9, 10],
  Hirajoshi: [0, 2, 3, 7, 8],
}
export const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B']
export const clamp = (n) => Math.max(0, Math.min(1, n))

// Stack thirds on seven-note scales. On five-note scales, choose open
// intervals without adding accidentals or a semitone cluster.
export function harmony(scale, index) {
  const degrees = scales[scale]
  const n = degrees.length
  const pitch = i => degrees[i % n] + 12 * Math.floor(i / n)
  const interval = offset => pitch(index + offset) - pitch(index)
  if (n === 7) return [interval(2), interval(4)]
  const options = [1, 2, 3, 4].map(interval)
  const fifth = options.find(i => i >= 7) ?? options[3]
  const third = options.filter(i => i >= 2 && i <= fifth - 2)
    .sort((a, b) => Math.abs(a - 4) - Math.abs(b - 4))[0]
  return [third, fifth]
}

// Preserve diatonic spelling, e.g. G♭ in E♭ minor and F♯ in D major.
function spell(root, degree, midi) {
  const letters = 'CDEFGAB'
  const natural = [0, 2, 4, 5, 7, 9, 11]
  const index = (letters.indexOf(names[root][0]) + degree) % 7
  const alter = ((midi - natural[index] + 6) % 12) - 6
  const accidental = ['♭♭', '♭', '', '♯', '♯♯'][alter + 2]
  return letters[index] + accidental + (Math.floor((midi - alter) / 12) - 1)
}

export function notes({ root, scale, octave }, wide) {
  const intervals = scales[scale]
  const steps = intervals.length
  const count = (wide ? 2 : 1) * steps + 1
  // Keep each key near the center of the playable register.
  const base = 48 + (root > 6 ? root - 12 : root) + 12 * octave
  return Array.from({ length: count }, (_, index) => {
    const midi = base + intervals[index % steps] + 12 * Math.floor(index / steps)
    const degree = steps === 5 ? [0, 1, 2, 4, 5][index % steps] : index % steps
    return {
      label: spell(root, degree, midi),
      root: index % steps === 0,
      freq: 440 * 2 ** ((midi - 69) / 12),
    }
  })
}

// A narrow overlap between notes prevents retriggering at a boundary.
export function step(x, count, prev) {
  if (prev != null && Math.abs(x * count - prev - 0.5) < 0.56) return prev
  return Math.min(count - 1, Math.floor(clamp(x) * count))
}

// A rocked fingertip creates a small bend. A still fingertip settles into
// tune, even when it lands off center. Each finger can do this independently.
export function rock(touch, now, delta = 0) {
  const decay = Math.exp(-Math.max(0, now - touch.moved) / 110)
  return Math.max(-20, Math.min(20, (touch.bend || 0) * decay + delta * 1.35))
}

export function shape(touch, sensors, now, freq) {
  const { x, y, pressure = 0.5, speed, strike, start, moved, strength } = touch
  const controls = express({
    ...sensors,
    height: 1 - y,
    pressure,
    speed: speed * Math.exp(-Math.max(0, now - moved) / 116),
    strike,
    age: (now - start) / 2000,
  })
  const { roll = 0.5, tilt = 0.5, light = 0.5, movement = 0 } = sensors
  controls.energy = clamp(controls.energy * (1.08 - 0.79 * y * y)) * strength
  controls.brightness = clamp(controls.brightness + 0.4 * (light - 0.5))
  controls.vibrato *= 0.62
  controls.bloom = clamp(controls.bloom + 0.31 * movement)
  const shimmer = clamp(1.18 * movement + Math.max(0, 2 * light - 1))
  const cents = 400 * (roll - 0.5) + rock(touch, now)
  const morph = clamp(1 - y + 0.6 * (pressure - 0.5) + 0.48 * (tilt - 0.5))
  return {
    id: touch.id, x, key: touch.index, freq: freq * 2 ** (cents / 1200),
    ...controls, shimmer, tilt, morph,
  }
}
