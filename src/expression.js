import { hidden, output } from './expression-weights.js'

// Single synchronous pass per playing voice. No frame history or audio buffering.
const inputs = new Float32Array(9)
const activations = new Float32Array(hidden.length)

function center(value, fallback = 0) {
  return Number.isFinite(value) ? 2 * Math.max(0, Math.min(1, value)) - 1 : fallback
}

function neuron(weights, values) {
  let sum = weights[values.length]
  for (let i = 0; i < values.length; i++) sum += weights[i] * values[i]
  return sum
}

function read(index) {
  return 1 / (1 + Math.exp(-neuron(output[index], activations)))
}

/** Map unit-range gesture features to unit-range synth controls. Age is seconds held / 2. */
export function express({
  height,
  speed,
  pressure,
  tilt,
  rotation,
  light,
  movement,
  age,
  strike,
} = {}) {
  // Centered defaults: -1 = inactive, 0 = midpoint.
  inputs[0] = center(height)
  inputs[1] = center(speed, -1)
  inputs[2] = center(pressure)
  inputs[3] = center(tilt)
  inputs[4] = center(rotation, -1)
  inputs[5] = center(light)
  inputs[6] = center(movement, -1)
  inputs[7] = center(age, -1)
  inputs[8] = center(strike)

  for (let i = 0; i < activations.length; i++) {
    activations[i] = Math.tanh(neuron(hidden[i], inputs))
  }
  return {
    energy: read(0),
    brightness: read(1),
    vibrato: read(2),
    bloom: read(3),
    attack: read(4),
  }
}
