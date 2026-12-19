import { Life, stepTime } from './life.js'
// The instrument is built from three-dimensional strands of light.
// Each frame projects the strands into a linear-light accumulation buffer.
const { PI, sin, cos, sqrt, abs, min, max, floor, exp } = Math
const TAU = PI * 2

const palettes = [
  [
    [0.45, 0.13, 0.86],
    [0.14, 0.18, 1],
    [0.04, 0.68, 1],
    [0.29, 0.37, 1],
    [0.66, 0.17, 0.96],
    [1, 0.27, 0.43],
    [0.75, 0.24, 1],
    [0.19, 0.2, 0.98],
  ],
  [
    [0.72, 0.08, 0.14],
    [1, 0.28, 0.12],
    [1, 0.44, 0.08],
    [1, 0.27, 0.1],
    [0.84, 0.12, 0.28],
    [1, 0.49, 0.16],
    [0.66, 0.04, 0.1],
    [1, 0.11, 0.08],
  ],
  [
    [0.08, 0.36, 1],
    [0.06, 0.73, 0.89],
    [0.22, 0.86, 1],
    [0.11, 0.68, 0.9],
    [0.24, 0.4, 1],
    [0.41, 0.23, 1],
    [0.06, 0.5, 1],
    [0.24, 0.76, 1],
  ],
  [
    [0.02, 0.4, 0.35],
    [0.08, 0.76, 0.31],
    [0.3, 0.86, 0.2],
    [0.87, 0.64, 0.12],
    [0.22, 0.8, 0.26],
    [0.06, 0.86, 0.64],
    [0.18, 0.69, 0.36],
    [0.68, 0.83, 0.15],
  ],
]
function palette(stops) {
  return Array.from({ length: 1024 }, (_, i) => {
    const u = (i / 1024) * stops.length,
      k = floor(u)
    return stops[k].map((a, j) => a + (stops[(k + 1) % stops.length][j] - a) * (u - k))
  })
}
const ink = palettes.map(palette)
const fourth = (t) => t * t * t * t
const sixth = (t) => t * t * t * t * t * t
const white = [1, 0.86, 1]

function randomGenerator(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
}
const rand = randomGenerator(7465)
const noise = Float32Array.from({ length: 65536 }, () => rand())
const curve = Uint8ClampedArray.from({ length: 4096 }, (_, i) => 255 * (1 - exp(-i / 197)))

// Canvas accepts straight alpha. Recover each pixel's hue independently of
// its intensity, so light reaches through the translucent fins from below.
function lightPixel(r, g, b, transparent) {
  if (!transparent) return 0xff000000 | (min(255, b + 13) << 16) | (min(255, g + 6) << 8) | min(255, r + 5)
  const a = max(r, g, b)
  if (!a) return 0
  const scale = 255 / a
  return (a << 24) | ((b * scale) << 16) | ((g * scale) << 8) | (r * scale)
}

export class Painter {
  constructor(canvas, transparent = false) {
    this.canvas = canvas
    this.transparent = transparent
    this.ctx = canvas.getContext('2d', { alpha: transparent })
  }
  resize(width, height, dpr) {
    this.canvas.width = this.w = Math.round(width * dpr)
    this.canvas.height = this.h = Math.round(height * dpr)
    this.glowline = new Float32Array((Math.ceil(this.w / 8) + 1) * 3)
    this.image = this.ctx.createImageData(this.w, this.h)
    this.pixels = new Uint32Array(this.image.data.buffer)
    this.rgb = new Float32Array(this.w * this.h * 3)
    this.bw = Math.ceil(this.w / 8)
    this.bh = Math.ceil(this.h / 8)
    this.eyes = []
    this.light = new Float32Array(this.bw * this.bh * 3)
    this.temp = new Float32Array(this.light.length)
    this.haze = new Float32Array(this.light.length)
  }

  dot(x, y, col, energy) {
    const w = this.w
    if (x < 1 || y < 1 || x >= w - 1 || y >= this.h - 1) return
    const X = x | 0,
      Y = y | 0,
      dx = x - X,
      dy = y - Y
    const i = (X + Y * w) * 3,
      k = i + w * 3
    const r = col[0] * energy,
      g = col[1] * energy,
      b = col[2] * energy
    const a = (1 - dx) * (1 - dy),
      c = dx * (1 - dy),
      d = (1 - dx) * dy,
      e = dx * dy
    const rgb = this.rgb
    const j = ((X >> 3) + (Y >> 3) * this.bw) * 3
    this.light[j] += r
    this.light[j + 1] += g
    this.light[j + 2] += b
    rgb[i] += r * a
    rgb[i + 1] += g * a
    rgb[i + 2] += b * a
    rgb[i + 3] += r * c
    rgb[i + 4] += g * c
    rgb[i + 5] += b * c
    rgb[k] += r * d
    rgb[k + 1] += g * d
    rgb[k + 2] += b * d
    rgb[k + 3] += r * e
    rgb[k + 4] += g * e
    rgb[k + 5] += b * e
  }

  pearl(x, y, col, r, power) {
    const size = Math.ceil(r * 2.4)
    for (let j = -size; j <= size; j++)
      for (let k = -size; k <= size; k++) {
        const q = (j * j + k * k) / (r * r)
        if (q < 6) this.dot(x + k, y + j, col, power / (1 + q * 3))
      }
  }

  // Integrate the projected energy at low resolution for two scales of glow.
  scatter() {
    const { light, temp, bw, bh, haze } = this
    function blur(buf, r) {
      const div = 1 / (r + r + 1)
      for (let y = 0; y < bh; y++) {
        for (let c = 0; c < 3; c++) {
          const row = y * bw * 3 + c
          let sum = 0
          for (let x = -r; x < bw; x++) {
            if (x + r < bw) sum += buf[row + (x + r) * 3]
            if (x > r) sum -= buf[row + (x - r - 1) * 3]
            if (x >= 0) temp[row + x * 3] = sum * div
          }
        }
      }
      for (let x = 0; x < bw * 3; x++) {
        let sum = 0
        for (let y = -r; y < bh; y++) {
          if (y + r < bh) sum += temp[x + (y + r) * bw * 3]
          if (y > r) sum -= temp[x + (y - r - 1) * bw * 3]
          if (y >= 0) buf[x + y * bw * 3] = sum * div
        }
      }
    }
    const r = max(1, Math.round(this.R / 145))
    blur(light, r)
    blur(light, r)
    haze.set(light)
    blur(haze, r * 4)
    blur(haze, r * 4)
    for (let i = 0; i < light.length; i++) light[i] = light[i] * 0.006 + haze[i] * 0.008
  }
  develop() {
    this.scatter()
    const { w, h, rgb, light, bw, image, pixels, transparent } = this
    const clear = transparent ? 0 : 0xff0d0605
    const line = this.glowline
    for (let y = 0, i = 0, d = 0; y < h; y++) {
      const yy = max(0, (y - 3.5) / 8)
      const a = (yy | 0) * bw * 3,
        b = min(this.bh - 1, 1 + (yy | 0)) * bw * 3,
        fy = yy % 1
      for (let j = 0; j < bw * 3; j++) line[j] = ((1 - fy) * light[a + j] + fy * light[b + j]) * 197
      for (let x = -4, j = -3; x < w; x += 8, j += 3) {
        const to = min(x + 8, w) - max(0, x)
        let r = line[max(j, 0)],
          g = line[max(j, 0) + 1],
          b = line[max(j, 0) + 2]
        const dr = (line[j + 3] - r) * 0.125,
          dg = (line[j + 4] - g) * 0.125,
          db = (line[j + 5] - b) * 0.125
        if (r + g + b + line[j + 3] + line[j + 4] + line[j + 5] < 0.15) {
          for (let k = 0; k < to; k++, i += 3, d++) {
            if (rgb[i] + rgb[i + 1] + rgb[i + 2] < 0.003) pixels[d] = clear
            else
              pixels[d] = lightPixel(
                curve[min(4095, (rgb[i] * 197) | 0)],
                curve[min(4095, (rgb[i + 1] * 197) | 0)],
                curve[min(4095, (rgb[i + 2] * 197) | 0)], transparent)
          }
        } else {
          for (let k = 0; k < to; k++, i += 3, d++) {
            const R = curve[min(4095, (rgb[i] * 197 + r) | 0)]
            const G = curve[min(4095, (rgb[i + 1] * 197 + g) | 0)]
            const B = curve[min(4095, (rgb[i + 2] * 197 + b) | 0)]
            pixels[d] = lightPixel(R, G, B, transparent)
            r += dr
            g += dg
            b += db
          }
        }
      }
    }
    // The cornea occludes the diffuse glow from the bell behind it.
    for (let i = 0; i < this.eyes.length; i += 2) {
      const d = this.eyes[i],
        p = pixels[d],
        dark = this.eyes[i + 1]
      const r = (p & 255) * (1 - dark) + (5 + curve[min(4095, (rgb[d * 3] * 197) | 0)]) * dark
      const g = ((p >>> 8) & 255) * (1 - dark) + (6 + curve[min(4095, (rgb[d * 3 + 1] * 197) | 0)]) * dark
      const b = ((p >>> 16) & 255) * (1 - dark) + (13 + curve[min(4095, (rgb[d * 3 + 2] * 197) | 0)]) * dark
      pixels[d] = 0xff000000 | (min(255, b) << 16) | (min(255, g) << 8) | min(255, r)
    }
    this.ctx.putImageData(image, 0, 0)
  }
  morph(index, reduce, dt) {
    const next = ink[index]
    if (!this.tint || reduce) {
      this.tint = next.map((col) => col.slice())
      this.form = [0, 0, 0, 0]
      this.form[index] = 1
    }
    const rate = 1 - exp(-dt * 9)
    if (this.form[index] === 1) return
    const mix = this.form[index] > 0.996 ? 1 : rate
    for (let i = 0; i < this.form.length; i++) {
      this.form[i] += ((i === index ? 1 : 0) - this.form[i]) * mix
    }
    for (let i = 0; i < next.length; i++) {
      for (let c = 0; c < 3; c++) this.tint[i][c] += (next[i][c] - this.tint[i][c]) * mix
    }
  }

  draw(ms, points, index, reduce, env = {}, layout = {}) {
    if (!this.w) return
    const { w, h } = this
    const { top = 0.139, bottom = 0.747, fieldTop = 0.12, fieldHeight = 0.68 } = layout
    const dt = min(0.084, max(0.001, (ms - (this.last ?? ms - 17)) * 0.001))
    this.last = ms
    this.morph(index, reduce, dt)
    const cx = w / 2,
      cy = h * (top * 0.506 + bottom * 0.494)
    const R = (this.R = max(1, min(w * 0.299, h * (bottom - top) * 0.43)))
    if (!this.life || reduce !== this.reduced) {
      this.life = new Life()
      this.reduced = reduce
      this.clock = 0
    }
    const a = this.life
    a.place(max(0.68, w / (2 * R)), (h * (bottom - top)) / (2 * R), this.form)
    const fingers = points.map((p) => ({
      ...p,
      x: (w * p.x - cx) / R,
      y: ((fieldTop + fieldHeight * p.y) * h - cy) / R,
    }))
    let peak = 0
    for (const c of points) peak = max(peak, c.intensity)
    const { level = 0, pressure = 0, light = 0.5, high = 0, low = 0, mid = 0, movement = 0 } = env
    if (!reduce) {
      this.clock += dt
      const contacts = a.sense(fingers, dt)
      while (this.clock >= stepTime) {
        a.step(contacts, env)
        this.clock -= stepTime
      }
    }
    this.cx = cx
    this.cy = cy
    this.x = cx + a.x * R
    this.y = cy + a.y * R
    this.luma = 0.87 + light * 0.26 + 0.38 * peak + 0.36 * level + 0.64 * pressure + 0.31 * movement
    this.treble = high
    this.bass = low
    this.harmonic = mid
    this.eyes.length = 0
    this.rgb.fill(0)
    this.light.fill(0)
    a.current.draw(this, cx, cy, R)
    for (const fan of a.fans) this.membrane(fan)
    this.dome()
    this.afterglow()
    this.develop()
  }

  // Project only the control points. The ribbons are cubic across adjoining
  // ribs and sampled at subpixel intervals along their length.
  membrane(fan) {
    const { cx, cy, R, life: a, tint, treble } = this
    const { kind, side } = fan[0]
    const n = fan[0].nodes.length
    const wing = kind === 'wing',
      veil = kind === 'veil',
      lure = kind === 'lure'
    const silk = wing || veil
    const count = wing ? 149 : veil ? 69 : fan.length
    const shine = (0.54 + 0.46 * this.luma) * (wing ? 2.82 : veil ? 2.3 : 2.04)
    const spacing = min(1.4, R / 185)
    const lines = (this.ribs ??= new Float32Array(15 * 16 * 3))
    const pulse = (this.pulse ??= new Float32Array(16))
    for (let j = 0; j < fan.length; j++) {
      for (let i = 0; i < n; i++) {
        const p = fan[j].nodes[i],
          k = (j * n + i) * 3
        const zoom = 1 + p.z * 0.16
        lines[k] = cx + R * (a.x + (p.x - a.x) * zoom)
        lines[k + 1] = cy + R * (a.y + (p.y - a.y) * zoom)
        lines[k + 2] = p.z
      }
    }
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1)
      let w = 0
      for (const blink of a.waves) {
        // Excitation crosses the struck fin inwards before leaving via the
        // opposite wing and the long streamers.
        const arrival = wing && blink.side === side ? 0.31 - 0.26 * t : 0.32 + 0.49 * t
        const d = blink.age - arrival
        w += blink.amp * exp(-d * d * 137)
      }
      pulse[i] = min(w, 2.3)
    }
    const curve = (this.row ??= new Float32Array(48))
    for (let j = 0; j < count; j++) {
      const u = j / (count - 1),
        f = u * (fan.length - 1),
        j1 = f | 0
      const t = f - j1,
        t2 = t * t,
        t3 = t * t2
      const d = -0.5 * t3 + t2 - 0.5 * t,
        e = 1 + 1.5 * t3 - 2.5 * t2
      const g = 0.5 * t + 2 * t2 - 1.5 * t3,
        h = 0.5 * (t3 - t2)
      const k0 = max(j1 - 1, 0) * 3 * n,
        k1 = j1 * 3 * n,
        k2 = min(j1 + 1, fan.length - 1) * 3 * n,
        k3 = min(j1 + 2, fan.length - 1) * 3 * n
      for (let k = 0; k < n * 3; k++)
        curve[k] = d * lines[k0 + k] + e * lines[k1 + k] + g * lines[k2 + k] + h * lines[k3 + k]
      if (silk) {
        // Curled lip where the membrane ends and the individual rays emerge.
        const k = (n - 1) * 3
        const fringe = 0.19 + 0.42 * cos(f * TAU) + 0.11 * cos(f * 2 * TAU)
        curve[k] += fringe * (curve[k] - curve[k - 3])
        curve[k + 1] += fringe * (curve[k + 1] - curve[k - 2])
        curve[k - 3] += 0.42 * fringe * (curve[k - 3] - curve[k - 6])
        curve[k - 2] += 0.42 * fringe * (curve[k - 2] - curve[k - 5])
      }
      const edge = j === 0 || j === count - 1
      const rib = abs(f - Math.round(f)) < 0.059
      const flare = (0.5 + 0.5 * cos(f * TAU)) ** 5
      const glitter = 0.38 + noise[j + 143] * 0.89
      const wave = sin(u * 13 - a.breathing * 0.74 + side * 0.41)
      const amplitude = silk
        ? ((edge ? 1.1 : rib ? 0.66 : 0.135 + 0.2 * flare) * glitter + 0.047) * spacing
        : lure
          ? 0.99
          : 0.55
      const mainHue = wing ? 141 + 226 * u + 52 * wave : veil ? 375 + 107 * u : 260 + u * 354
      let ptr = (j * 519 + (silk ? 0 : 42118)) & 65535
      if (silk) {
        const i = n * 3 - 3
        const dew = 0.57 + 0.38 * sin(1.8 * a.feel - j * 0.21)
        this.pearl(
          curve[i],
          curve[i + 1],
          tint[(mainHue + 189) & 1023],
          max(0.46, spacing * (0.72 + flare * 0.58)),
          shine * dew,
        )
        if (rib) this.pearl(curve[i], curve[i + 1], white, spacing * 1.04, dew * 2.21)
      }
      if (!silk || edge) {
        const energy = shine * (0.65 + 0.25 * sin(j + a.feel * 2) + pulse[n - 1] + treble * 0.9)
        const bulb = (lure ? 2.68 : silk ? 0.99 : 1.54) * spacing
        const x = curve[n * 3 - 3],
          y = curve[n * 3 - 2]
        this.pearl(x, y, tint[(mainHue + 193) & 1023], bulb * 2.85, energy * 0.31)
        this.pearl(x, y, white, bulb, energy * 1.67)
      }
      for (let k = 1; k < n; k++) {
        // Cubic interpolation along the ray keeps continuous tangents
        // at the joints even when an appendage folds tightly back on itself.
        const last = (k - 1) * 3,
          next = k * 3
        const p0 = max(0, last - 3),
          p1 = min(n * 3 - 3, next + 3)
        let x = curve[last],
          y = curve[last + 1]
        const dx = curve[next] - x,
          dy = curve[next + 1] - y
        const l = sqrt(dx * dx + dy * dy)
        const samples = max(3, Math.ceil(l * 1.14))
        const inc = 1 / samples
        const sx = dx * inc,
          sy = dy * inc
        const m0x = (curve[next] - curve[p0]) * 0.5 - dx,
          m0y = (curve[next + 1] - curve[p0 + 1]) * 0.5 - dy
        const m1x = dx - (curve[p1] - x) * 0.5,
          m1y = dy - (curve[p1 + 1] - y) * 0.5
        const v = (k - 0.5) / (n - 1)
        const open = min(1, v * 3.4)
        const z = curve[k * 3 + 2]
        const wash =
          0.94 +
          0.34 * cos(11 * v - a.breathing * 1.5 + u * 4) +
          0.27 * sin(7 * u + z * 5 - a.feel) +
          0.45 * fourth(cos(8 * v + 4 * u - z * 3 + a.feel * 0.36))
        const gleam = 0.93 + 1.64 * min(1.22, pulse[k]) + 0.29 * a.beat + 0.25 * treble
        const strength =
          amplitude * open * shine * gleam * (0.91 + v * 0.05) * wash * max(0.18, 1 + 0.47 * z)
        const hue =
          mainHue + (wing ? 220 : 171) * v + 81 * sin(5 * v - 2 * u + a.stroke * 0.41) + a.beat * 43
        const col = tint[hue & 1023]
        ptr = (k * 253 + j * 312) & 65535
        const twinkle = 1 + 0.78 * cos(a.feel * 3 - j * 0.41 - k * 3.97)
        const diff = silk ? 0.93 : 0.16
        for (let i = 0; i < samples; i++) {
          const grain = noise[ptr++ & 65535]
          const jitter = (noise[(ptr + 193) & 65535] - 0.5) * diff
          const light = strength * (0.27 + 1.31 * grain * grain)
          const u = i * inc,
            v = u * (1 - u)
          const fx = x + v * (m0x + u * (m1x - m0x))
          const fy = y + v * (m0y + u * (m1y - m0y))
          this.dot(fx + sy * jitter, fy - sx * jitter, col, light)
          x += sx
          y += sy
        }
        if ((silk && noise[(k * 133 + j * 121) & 65535] > 0.82) || (!silk && k % 3 === 0)) {
          this.pearl(
            x,
            y,
            col,
            max(0.38, spacing * (0.43 + noise[(j * 114 + k) & 65535] * 0.63)),
            (strength + 0.32) * twinkle * (1 + treble) * 1.84,
          )
        }
      }
    }
  }

  hatchling(p) {
    const { R, cx, cy, tint } = this
    const column = tint[p.hue]
    const scale = min(1, R / 161)
    const x = cx + p.x * R,
      y = cy + p.y * R
    const energy = 0.89 + 0.31 * cos(17 * p.clock) + 0.33 * this.treble
    const size = scale * (2.44 + 1.4 * p.note.strength)
    this.pearl(x, y, column, size * 4.2, energy * 0.47)
    this.pearl(x, y, column, size * 1.9, energy * 2.26)
    this.pearl(x, y, white, size, 3.6)
    const wake = p.history
    // Sweep a pair of bioluminescent ribbons along the recent swimming path.
    for (let s = -1; s <= 1; s += 2) {
      let X = x,
        Y = y
      for (let i = 0; i < wake.length; i++) {
        const t = (i + 1) / wake.length
        const item = wake[i],
          after = wake[min(wake.length - 1, i + 1)],
          before = i ? wake[i - 1] : p
        const dx = after.x - before.x,
          dy = after.y - before.y
        const wave = sin(t * 9 - 15 * p.clock + p.phase)
        const width = size * (sin(3.14 * t) * 1.2 + sin(6.28 * t) * 0.58)
        const radius = (width * (s + 0.72 * wave)) / sqrt(0.00001 + dx * dx + dy * dy)
        const nx = cx + item.x * R + dy * radius,
          ny = cy + item.y * R - dx * radius
        const n = Math.ceil(sqrt((nx - X) ** 2 + (ny - Y) ** 2))
        const col = tint[(p.hue + floor(t * 170)) & 1023]
        for (let j = 0; j < n; j++)
          this.dot(X + ((nx - X) * j) / n, Y + ((ny - Y) * j) / n, col, energy * (1 - t) * 1.54)
        if (i % 3 === 0) this.pearl(nx, ny, white, scale * (1.4 - t), energy * (1 - t))
        X = nx
        Y = ny
      }
    }
  }

  afterglow() {
    const { cx, cy, R, life: a, tint } = this
    for (const p of a.spores) {
      const alpha = 1 - p.age / p.end
      const energy = alpha * alpha * (0.53 + 3.6 * p.hot)
      this.pearl(cx + R * p.x, cy + R * p.y, tint[p.color], max(0.37, R * (0.0023 + 0.005 * p.hot)), energy)
    }
    for (const little of a.fry) this.hatchling(little)
    for (const hit of a.waves) {
      if (hit.side === 0 || hit.age > 0.68) continue
      const flux = (1 - hit.age / 0.68) ** 2
      const radius = R * (0.05 + 0.5 * (1 - flux))
      for (let i = 0; i < 189; i++) {
        const phi = i * 2.39996
        const r = radius * (0.8 + noise[i] * 0.24 + 0.063 * sin(5 * phi - hit.age * 10))
        this.dot(
          cx + R * hit.x + r * cos(phi),
          cy + R * hit.y + r * sin(phi),
          tint[(i + 240) & 1023],
          flux * 1.71,
        )
      }
    }
  }

  // Intersect parallel view rays with a rotated ellipsoid. Keep the local
  // hit coordinates to shade the bell and attach the photophores to its skin.
  dome() {
    const { x, y, w, h, life: a, tint, light, rgb, bw, luma } = this
    const m = a.pose
    const R = this.R * (1 + a.z * 0.16)
    const inhale = 0.031 * sin(a.breathing) + 0.021 * this.bass
    const ax = 0.448 + inhale,
      ay = 0.368 - inhale * 0.34 + 0.018 * a.flare,
      az = 0.402
    const xx = m.xx / ax,
      yx = m.yx / ax,
      zx = m.zx / ax
    const xy = m.xy / ay,
      yy = m.yy / ay,
      zy = m.zy / ay
    const xz = m.xz / az,
      yz = m.yz / az,
      zz = m.zz / az
    const A = zx * zx + zy * zy + zz * zz
    const radius = max(ax, ay, az) * R * 1.25
    const x0 = max(0, floor(x - radius)),
      x1 = min(w, x + radius + 1)
    const y0 = max(0, floor(y - radius)),
      y1 = min(h, y + radius + 1)
    const tilt = sin(a.breathing * 0.65)
    const glow = 0.88 + a.charge * 0.34 + 0.23 * this.harmonic
    const bl = tint[245],
      pink = tint[680],
      vio = tint[445]
    const pulse = sin(a.breathing)
    for (let j = y0; j < y1; j++) {
      const v = (j - y) / R
      for (let i = x0; i < x1; i++) {
        const u0 = (i - x) / R
        const stretch = 1 + 0.14 * exp(-170 * (v - 0.017 - u0 * a.bank) ** 2) - 0.045 * v
        const u = u0 / stretch
        const X = u * xx + v * yx,
          Y = u * xy + v * yy,
          Z = u * xz + v * yz
        const b = zx * X + zy * Y + zz * Z
        const q = b * b - A * (X * X + Y * Y + Z * Z - 1)
        if (q <= 0) continue
        const z = (sqrt(q) - b) / A
        const U = X + zx * z,
          V = Y + zy * z,
          D = Z + zz * z
        const facing = sqrt(q / A)
        const edge = 1 - facing
        const rim = fourth(edge)
        const side = abs(U)
        const bend = V + 0.16 * side * side + 0.064 * sin(6 * U + tilt)
        const lobes = sin(12 * U - 4 * D + tilt) + sin(11 * V + 6 * D + pulse) + sin(8 * U + 14 * V)
        const striae = sin(25 * bend + 2.2 * lobes + 0.8 * pulse)
        const whiteLight = (0.24 + rim * 1.2) * sixth(0.57 + 0.43 * striae)
        const band = 2.6 * exp(-1 * ((bend + 0.59) * 4) ** 2)
        const veins = fourth(0.36 + 0.32 * lobes) * edge * 0.47
        const spark = noise[(i * 3937 + j * 127) & 65535]
        const sheet = (0.54 + 0.52 * spark) * (0.74 + 0.32 * luma)
        const base = (0.061 + 0.14 * edge + 0.32 * rim) * sheet
        const bottom = (0.14 + 1.7 * rim + veins) * (0.46 + 0.41 * V) * sheet
        const crest = (0.085 + 0.78 * edge + whiteLight + band * 0.14) * (0.56 - 0.45 * V) * sheet
        const silk = (1.18 * rim + veins + whiteLight * 0.44 + 0.052 * (1 + striae) * edge) * glow
        const flash = (0.15 + 0.52 * rim) * exp(-1 * ((u + 0.16) * 8) ** 2 - ((v + 0.264) * 24) ** 2)
        const blur = 0.081 + 0.32 * edge + 0.3 * fourth(side)
        const offset = (j * w + i) * 3
        const cell = ((j >> 3) * bw + (i >> 3)) * 3
        const shine = (flash + silk * (0.17 + 0.12 * edge)) * (0.84 + 0.21 * luma)
        for (let c = 0; c < 3; c++) {
          const energy = shine + vio[c] * (base + 0.31 * silk) + bl[c] * crest + pink[c] * bottom
          rgb[offset + c] = rgb[offset + c] * blur + energy
          light[cell + c] += energy * 0.43
        }
      }
    }
    const p = {}
    // A travelling constellation of submerged photophores. Spots retain their
    // identities as the head turns and go out of sight behind the horizon.
    for (let i = 1; i < 794; i++) {
      const V = noise[i * 13] * 2 - 1,
        phi = i * 2.39996
      const r = sqrt(1 - V * V),
        U = r * cos(phi),
        D = r * sin(phi)
      const f = U * m.zx + V * m.zy + D * m.zz
      if (f < 0.03) continue
      m.turn(p, U * ax, V * ay, D * az)
      const density = noise[i * 47]
      const fire = sin(V * 8 + a.feel * 3 + phi) * 0.5 + 0.5
      const lumen = (0.15 + fire * 1.74) * density * (0.52 + 0.56 * abs(V)) * luma
      this.pearl(
        x + R * p.x * (1 + 0.14 * exp(-170 * (p.y - 0.017 - p.x * a.bank) ** 2) - 0.045 * p.y),
        y + R * p.y,
        density > 0.78 ? white : tint[(356 + 215 * V) & 1023],
        max(0.47, R * 0.0053 * density),
        lumen,
      )
    }
    for (let side of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        for (let i = 0; i < 34; i++) {
          const t = i / 34
          const theta = side * (0.16 + 0.19 * k + 0.17 * sin(3.5 * t) - 0.07 * t)
          const pitch = -1.38 + (0.99 - 0.1 * k) * t
          const scale = cos(pitch)
          const u = scale * sin(theta),
            v = sin(pitch),
            d = scale * cos(theta)
          m.turn(p, u * ax, v * ay, d * az)
          if (p.z < 0) continue
          const energy = (0.35 + 0.45 * cos(a.feel * 3.9 - 9 * t + k * 0.9)) * luma
          const amp = i % 6 === 0 ? 3.6 : 1
          this.pearl(
            x + R * p.x,
            y + R * p.y,
            amp > 1 ? white : bl,
            max(0.45, R * 0.0049 * amp ** 0.6),
            (0.31 + energy) * amp * 0.54,
          )
        }
      }
      for (let i = 0; i < 7; i++) {
        const theta = side * (0.42 + i * 0.118),
          v = 0.52 + 0.084 * sin(0.83 * i)
        m.turn(p, ax * sin(theta) * sqrt(1 - v * v), ay * v, az * cos(theta) * sqrt(1 - v * v))
        if (p.z < 0.04) continue
        this.pearl(x + R * p.x, y + R * p.y, pink, R * 0.026, 1.42 * luma)
        this.pearl(x + R * p.x, y + R * p.y, white, R * 0.0083, 1.73 * luma)
      }
    }
    for (const s of [-1, 1]) this.eye(s, R, ax, ay, az)
  }

  eye(side, R, ax, ay, az) {
    const { life: a, tint, w, h } = this
    const p = a.pose.turn({}, side * 0.538 * ax, 0.135 * ay, 0.83 * az)
    const angle = cos(a.yaw + side * 0.575)
    if (angle < 0.12) return
    const x = this.x + p.x * R,
      y = this.y + p.y * R
    const r = R * 0.075 * (0.94 + 0.19 * p.z)
    const rw = r * sqrt(angle),
      rh = r * 1.11
    const bx = cos(a.bank),
      by = sin(a.bank)
    const lid = a.lid * 0.94 + 0.05
    const edge = tint[262],
      iris = tint[510],
      glint = tint[701]
    for (let j = max(0, floor(y - r * 1.56)); j < min(h, y + r * 1.56); j++) {
      for (let i = max(0, floor(x - r * 1.56)); i < min(w, x + r * 1.56); i++) {
        const u = ((i - x) * bx + (j - y) * by) / rw
        const v = ((j - y) * bx - (i - x) * by) / rh
        const t = (v + (1 - lid) * (0.24 * u * u - 0.23)) / lid
        const d2 = u * u + t * t
        if (d2 > 1.46) continue
        const U = u - 0.301 * a.gazeX,
          V = v - 0.271 * a.gazeY
        const irisR = sqrt(U * U + V * V) / a.sight
        const ring = exp(-1 * ((irisR - 0.698) * 7) ** 2)
        const corona = exp(-1 * ((irisR - 0.81) * 8) ** 2)
        const scatter = 0.81 + 0.11 * sin(52 * U + 24 * V) + 0.11 * sin(47 * V - 28 * U)
        const shade = (0.45 + 0.43 * v) * scatter
        const horizon = 1.25 * exp(-1 * ((d2 - 1.05) * 7) ** 2)
        const bulge = exp(-1 * ((u + 0.12) * 1.73) ** 2 - ((v + 0.62) * 4) ** 2)
        const glitter = exp(-1 * ((U + 0.313) * 5) ** 2 - ((V + 0.341) * 6) ** 2)
        const dot = exp(-1 * ((U - 0.04) * 11) ** 2 - ((V + 0.5) * 11) ** 2)
        const ref = exp(-1 * ((U - 0.31) * 7) ** 2 - ((V - 0.52) * 12) ** 2)
        const gloss = 0.39 * bulge + glitter * 4.9 + dot * 4.6 + ref * 1.64
        const k = 3 * (w * j + i)
        this.eyes.push(w * j + i, min(0.991, (1.46 - d2) * 2.25))
        const alpha = min(1, (1.46 - d2) * 2.9)
        for (let ch = 0; ch < 3; ch++) {
          const color =
            horizon * (v > 0 ? iris[ch] : edge[ch]) * 0.72 +
            (ring * edge[ch] * 2.12 + corona * glint[ch] * 0.81) * shade +
            0.016 * edge[ch] +
            gloss
          this.rgb[k + ch] += alpha * (color - this.rgb[k + ch])
        }
      }
    }
  }
}
if (typeof self !== 'undefined' && typeof document === 'undefined') {
  let painter
  self.onmessage = ({ data }) => {
    if (data.canvas) painter = new Painter(data.canvas, data.transparent)
    else if (data.size) painter.resize(...data.size)
    else {
      const start = performance.now()
      painter.draw(...data.frame)
      self.postMessage(performance.now() - start)
    }
  }
}
