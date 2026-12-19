// A shallow volume of water. The three velocity components share a horizontal
// grid. Sample the grid on a slant to shear the flow through depth.
const { min, max, sin, cos, sqrt, abs, ceil, floor } = Math
const density = 8
const rows = 35
const middle = (rows - 1) / 2
const schoolSize = 13
const spark = [0.88, 0.95, 1]

function sample(v, width, x, y, out) {
  x = max(0, min(width - 1.00001, x))
  y = max(0, min(rows - 1.00001, y))
  const i = 3 * ((x | 0) + width * (y | 0)),
    j = i + width * 3
  x -= x | 0
  y -= y | 0
  const a = (1 - x) * (1 - y),
    b = x * (1 - y),
    c = (1 - x) * y,
    d = x * y
  for (let k = 0; k < 3; k++) {
    out[k] = v[i + k] * a + v[i + k + 3] * b + v[j + k] * c + v[j + k + 3] * d
  }
}

// A translating dipole pushes water ahead and curls it back along both
// flanks. Its stream function (vx*y - vy*x) * (1-r²)³ has compact support.
function stir(grid, width, point, dt, finger) {
  const vx = point.vx || 0,
    vy = point.vy || 0
  const speed = sqrt(vx * vx + vy * vy)
  const power = finger ? point.strength : min(1, speed * 2.8)
  if (!power) return
  const r = density * (finger ? 0.48 : 0.66)
  const cx = (width - 1) / 2 + point.x * density,
    cy = middle + point.y * density
  const scale = min(1.35, 1.85 / (speed + 0.001))
  const spin = finger ? 1.48 : 0
  const gain = min(1, dt * power * (finger ? 22 : 13))
  for (let j = max(0, ceil(cy - r)); j <= min(rows - 1, cy + r); j++) {
    for (let i = max(0, ceil(cx - r)); i <= min(width - 1, cx + r); i++) {
      const x = (i - cx) / r,
        y = (j - cy) / r
      const q = 1 - x * x - y * y
      if (q <= 0) continue
      const k = 3 * (j * width + i)
      const curl = 6 * scale * (vx * y - vy * x) + spin
      const w = gain * q * q
      grid[k] += w * (scale * vx * q - curl * y - grid[k])
      grid[k + 1] += w * (scale * vy * q + curl * x - grid[k + 1])
      grid[k + 2] += w * ((finger ? -0.71 : 0.24) * q - grid[k + 2])
    }
  }
}

// Relax the pressure on the interior cells, leaving open edges. Pressure
// persists between ticks, so just a few sweeps keep the wake from piling up.
function project(v, width, pressure, div) {
  const stride = 3 * width
  for (let j = 1; j < rows - 1; j++) {
    for (let i = j * width + 1; i < (j + 1) * width - 1; i++) {
      const k = 3 * i
      div[i] = 0.5 * (v[k + 3] - v[k - 3] + v[k + stride + 1] - v[k - stride + 1])
    }
  }
  for (let n = 0; n < 3; n++) {
    for (let j = 1; j < rows - 1; j++) {
      for (let i = j * width + 1; i < (j + 1) * width - 1; i++) {
        pressure[i] =
          0.25 * (pressure[i - 1] + pressure[i + 1] + pressure[i - width] + pressure[i + width] - div[i])
      }
    }
  }
  for (let j = 1; j < rows - 1; j++) {
    for (let i = j * width + 1; i < (j + 1) * width - 1; i++) {
      const k = 3 * i
      const x = v[k] - 0.5 * (pressure[i + 1] - pressure[i - 1])
      const y = v[k + 1] - 0.5 * (pressure[i + width] - pressure[i - width])
      const speed = x * x + y * y + v[k + 2] * v[k + 2]
      const limit = speed > 2.89 ? 1.7 / sqrt(speed) : 1
      v[k] = x * limit
      v[k + 1] = y * limit
      v[k + 2] *= limit
    }
  }
}

export class Current {
  constructor() {
    this.time = 0
    this.width = 0
    this.temp = new Float64Array(3)
    this.motes = []
  }

  seed(aspect) {
    this.width = 2 * ceil((max(1.6, aspect) + 0.6) * density) + 1
    const cells = this.width * rows
    this.v = new Float32Array(cells * 3)
    this.next = new Float32Array(cells * 3)
    this.pressure = new Float32Array(cells)
    this.div = new Float32Array(cells)
    this.motes.length = 0
    this.schools = min(5, 3 + floor(aspect / 2.8))
    let seed = 3281
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < this.schools * schoolSize + aspect * 310; i++) {
      const school = i < schoolSize * this.schools
      const phase = floor(i / schoolSize) * 2.39 + 0.67
      const depth = school ? 0.42 * cos(phase * 2) + rand() * 0.25 : 2.4 * rand() - 1.2
      this.motes.push({
        x: school ? cos(phase) * aspect * 0.62 + 0.44 * (rand() - 0.5) : (rand() * 2 - 1) * aspect,
        y: school ? sin(phase) * 0.94 + 0.32 * (rand() - 0.5) : (rand() * 2 - 1) * 1.45,
        z: depth,
        vx: 0,
        vy: 0,
        vz: 0,
        phase: rand() * 6.28,
        hue: (school ? phase * 253 + rand() * 96 : rand() * 1024) & 1023,
        shine: 0.15 + 0.93 * rand() ** 3,
        flash: 0,
      })
    }
  }

  flow(x, y, z, out) {
    if (!this.width) {
      out[0] = out[1] = out[2] = 0
      return out
    }
    sample(
      this.v,
      this.width,
      (x + z * 0.21) * density + (this.width - 1) / 2,
      (y - z * 0.14) * density + middle,
      out,
    )
    const drag = 1 / (1 + 0.54 * z * z)
    out[0] *= drag
    out[1] *= drag
    out[2] *= drag
    return out
  }

  step(dt, aspect, touches, body, env) {
    const fresh = !this.width || abs(this.aspect - aspect) > 0.1
    if (fresh) {
      this.aspect = aspect
      this.seed(aspect)
    }
    if (!fresh && !dt) return
    this.time += dt
    const { time: t, width, v, next, temp } = this
    const { tilt = 0.5, roll = 0.5, rotation = 0, pressure: touchPressure = 0 } = env
    const drift = 0.07 + (roll - 0.5) * 0.48
    const rise = -0.042 + (tilt - 0.5) * 0.48 - 0.2 * touchPressure
    const relax = fresh ? 1 : 1 - Math.exp(-1.3 * dt)
    const eddy = 0.067 + rotation * 0.18
    // Backtrace each parcel through the last velocity field. Three travelling
    // shear waves replenish the energy lost to numerical diffusion.
    for (let j = 0, k = 0; j < rows; j++) {
      const y = (j - middle) / density
      const tide = drift + 0.114 * sin(2.1 * y - 0.36 * t)
      for (let i = 0; i < width; i++, k += 3) {
        const x = (i - (width - 1) / 2) / density
        sample(v, width, i - dt * v[k] * density, j - dt * v[k + 1] * density, temp)
        const wave = eddy * sin(1.6 * (x + y) + 0.45 * t)
        next[k] = temp[0] + relax * (tide - wave - temp[0])
        next[k + 1] = temp[1] + relax * (rise + 0.12 * cos(1.8 * x + 0.28 * t) + wave - temp[1])
        next[k + 2] = temp[2] + relax * (0.084 * sin(2.2 * x - 1.3 * y - 0.31 * t) - temp[2])
      }
    }
    stir(next, width, body, dt, false)
    for (const finger of touches) stir(next, width, finger, dt, true)
    project(next, width, this.pressure, this.div)
    this.next = v
    this.v = next
    this.drift(dt, touches, body)
  }

  drift(dt, touches, body) {
    const { time: t, aspect, motes, schools, temp } = this
    let x = 0,
      y = 0,
      z = 0,
      vx = 0,
      vy = 0
    for (let i = 0; i < motes.length; i++) {
      const p = motes[i]
      this.flow(p.x, p.y, p.z, temp)
      if (i < schools * schoolSize) {
        const first = i - (i % schoolSize)
        if (i === first) {
          x = y = z = vx = vy = 0
          for (let j = first; j < first + schoolSize; j++) {
            const q = motes[j]
            x += q.x
            y += q.y
            z += q.z
            vx += q.vx
            vy += q.vy
          }
          const phase = (first / schoolSize) * 2.39 + 0.67 + 0.127 * t
          x = (x / schoolSize) * 0.83 + 0.17 * cos(phase) * aspect * 0.62
          y = (y / schoolSize) * 0.83 + 0.17 * sin(phase) * 0.94
          z = (z / schoolSize) * 0.83 + 0.17 * cos(2 * phase) * 0.42
          vx /= schoolSize
          vy /= schoolSize
        }
        let ax = 3 * (x - p.x) + 1.5 * (vx - p.vx) + 0.26 * sin(p.phase + t * 1.6)
        let ay = 3 * (y - p.y) + 1.5 * (vy - p.vy) + 0.22 * cos(p.phase + t * 1.1)
        let az = 3 * (z - p.z)
        // A school turns away from the edge, even in a sustained crosswind.
        ax -= Math.sign(p.x) * 12 * max(0, abs(p.x) - aspect + 0.48) ** 2
        ay -= Math.sign(p.y) * 12 * max(0, abs(p.y) - 0.97) ** 2
        az -= Math.sign(p.z) * 8 * max(0, abs(p.z) - 0.7) ** 2
        for (let j = first; j < first + schoolSize; j++) {
          const q = motes[j],
            dx = p.x - q.x,
            dy = p.y - q.y,
            dz = p.z - q.z
          const repel = 12 * max(0, 1 - 56 * (dx * dx + dy * dy + dz * dz))
          ax += dx * repel
          ay += dy * repel
          az += dz * repel
        }
        p.flash *= 0.96
        for (let j = -1; j < touches.length; j++) {
          const q = j < 0 ? body : touches[j]
          const dx = p.x - q.x,
            dy = p.y - q.y
          const alarm = max(0, 1 - 1.9 * (dx * dx + dy * dy + 0.48 * p.z * p.z))
          const flee = alarm * (j < 0 ? 11 : 39 * q.strength)
          ax += dx * flee
          ay += dy * flee
          az += p.z * flee * 0.35
          p.flash = max(p.flash, alarm)
        }
        p.vx += dt * (ax + 2.4 * (temp[0] - p.vx))
        p.vy += dt * (ay + 2.4 * (temp[1] - p.vy))
        p.vz += dt * (az + 2.4 * (temp[2] - p.vz))
      } else {
        p.vx = temp[0]
        p.vy = temp[1] - 0.045 * p.shine
        p.vz = temp[2]
        p.flash = min(1, abs(p.vx) + abs(p.vy) + abs(p.vz))
      }
      p.x += dt * p.vx
      p.y += dt * p.vy
      p.z += dt * p.vz
      if (i >= schools * schoolSize) {
        if (abs(p.x) > aspect) p.x -= Math.sign(p.x) * aspect * 2
        if (abs(p.y) > 1.45) p.y -= Math.sign(p.y) * 2.9
        if (abs(p.z) > 1.2) p.z -= Math.sign(p.z) * 2.4
      }
    }
  }

  draw(painter, cx, cy, R) {
    const { time: t, motes, aspect, schools } = this
    const scale = max(0.6, min(2, R / 230))
    for (let i = 0; i < motes.length; i++) {
      const p = motes[i],
        school = i < schools * schoolSize
      const fade = min(1, 3 * (aspect - abs(p.x)), 3 * (1.45 - abs(p.y)), 4 * (1.2 - abs(p.z)))
      if (fade <= 0) continue
      const size = R * (1 + p.z * 0.085)
      const x = cx + size * p.x,
        y = cy + size * p.y
      const tint = painter.tint[p.hue]
      const pulse = 0.7 + 0.3 * sin(t * (1.18 + p.shine) + p.phase)
      const glow = fade * (0.75 + p.z * 0.35) * pulse * (1 + p.flash * 1.5)
      if (school) {
        const energy = (1.05 + p.shine) * glow
        painter.pearl(x, y, tint, (1.05 + p.shine) * scale, energy)
        if (p.shine > 0.54) painter.pearl(x, y, tint, 4.5 * scale, energy * 0.09)
        painter.dot(x, y, spark, energy * 0.46)
        painter.dot(x - p.vx * R * 0.05, y - p.vy * R * 0.05, tint, energy * 0.8)
      } else if (p.shine > 0.63) {
        painter.pearl(x, y, tint, (0.9 + 0.35 * p.z) * scale, p.shine * glow)
      } else {
        painter.dot(x, y, tint, p.shine * glow * scale)
      }
    }
  }
}
