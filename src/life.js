// Simulation space is drawn with +y down the screen and +z towards us.
// Body lengths, velocities and the water grid are independent of pixel density.
import { Current } from './current.js'
const { sin, cos, exp, min, max, sqrt, hypot, tanh } = Math
const limit = (a, r) => max(-r, min(r, a))
export const stepTime = 1 / 60
const links = 15
const point = () => ({ x: 0, y: 0, z: 0, px: 0, py: 0, pz: 0 })

// A banked pose shared by the eye stalks, face, crown and fin insertions.
class Pose {
  set({ yaw, pitch, bank }) {
    const u = cos(yaw),
      v = sin(yaw),
      r = cos(pitch),
      s = sin(pitch),
      c = cos(bank),
      d = sin(bank)
    this.xx = c * u
    this.xy = -c * v * s - d * r
    this.xz = c * v * r - d * s
    this.yx = d * u
    this.yy = -d * v * s + c * r
    this.yz = d * v * r + c * s
    this.zx = -v
    this.zy = -u * s
    this.zz = u * r
  }
  turn(p, x, y, z) {
    p.x = x * this.xx + y * this.xy + z * this.xz
    p.y = x * this.yx + y * this.yy + z * this.yz
    p.z = x * this.zx + y * this.zy + z * this.zz
    return p
  }
}

// Each ray has its own mass points. Motors along it set a preferred bend,
// never a world position. The distal joints yield to the surrounding water.
class Ray {
  constructor(side, kind, unit) {
    this.side = side
    this.kind = kind
    this.unit = unit
    this.nodes = Array.from({ length: links + 1 }, point)
    this.axis = point()
    this.water = [0, 0, 0]
  }

  drive(animal, contacts, env, seed) {
    const { unit: u, side: s, kind, nodes, axis, water } = this
    const { pose, stroke, breathing, flare, slim, alert, beat, current, form } = animal
    const lift = s * animal.bank
    const cycle = stroke + lift * 1.6 + 0.18 * s + u * 0.54
    const main = kind === 'wing',
      fan = kind === 'veil',
      feel = kind === 'lure'
    let x, y, z, length
    if (main) {
      x = 0.22 + 0.11 * sin(Math.PI * u)
      y = -0.18 + 0.4 * u
      z = -0.12
      length = (1.91 - 0.69 * u + 0.072 * sin(u * 15.7) + 0.12 * form[1]) * (1 - 0.245 * slim)
    } else if (fan) {
      x = 0.09 + 0.125 * u
      y = 0.16 + 0.07 * u
      z = -0.235
      length = (1.15 + 0.37 * slim + 0.2 * form[2]) * (1 - 0.37 * u) + 0.06 * cos(u * 13)
    } else if (feel) {
      x = 0.23
      y = -0.2
      z = 0.03
      length = (1.45 + 0.19 * u + 0.15 * form[3]) * (1 - 0.095 * slim)
    } else {
      x = 0.26
      y = 0.08 + u * 0.08
      z = 0.04
      length = (1.51 + 0.58 * u + 0.18 * form[2]) * (1 - 0.2 * slim)
    }
    const L = (this.segment = length / links)
    const root = pose.turn(nodes[0], s * x, y, z)
    root.x += animal.x
    root.y += animal.y
    root.z += animal.z
    const phase = cycle + 0.45 * form[2]
    const swim = 0.32 + alert * 0.21 + form[1] * 0.11
    for (let k = 1; k <= links; k++) {
      const t = (k - 0.5) / links,
        p = nodes[k],
        a = nodes[k - 1]
      const ca = phase - t * (3.8 + 1.15 * u)
      // A power stroke and a more folded recovery. Upper and lower membranes
      // drive at different phases. Limb lengths stay fixed throughout a stroke.
      let angle, depth
      if (main) {
        angle =
          -1.16 +
          1.51 * u +
          t * (1.92 - 1.45 * u) +
          swim * sin(ca) +
          0.19 * sin(2 * ca + u) -
          0.27 * flare * (1 - u) -
          0.18 * (env.pressure ?? 0) +
          0.14 * lift +
          0.09 * form[3] * cos(8 * t)
        depth =
          -0.32 + 0.4 * sin(ca + 0.9) + 0.16 * cos(8 * u + t * 4 + phase * 0.7) + 0.19 * t - 0.19 * form[3]
      } else if (fan) {
        angle =
          1.64 -
          1.12 * u +
          0.46 * sin(ca * 0.96 - 1.2) +
          0.19 * sin(t * 7 + u * 5 + s * 0.29) -
          0.23 * flare
        depth = -0.58 + 0.57 * cos(ca - 0.32) + 0.3 * sin(5 * t + 3 * u) + 0.2 * slim
      } else if (feel) {
        angle =
          -1.46 +
          0.24 * u +
          t * (1.42 - 0.59 * slim) +
          0.46 * cos(animal.feel + s * 1.8 - t * 6 + u * 2) -
          0.19 * beat +
          0.3 * animal.pitch
        depth = 0.12 + 0.42 * sin(animal.feel - t * 4 + s * 1.9 + u)
      } else {
        angle =
          0.12 +
          0.82 * (1 - u) +
          0.66 * sin(phase - 6.5 * t + u * 1.8) +
          0.3 * cos(t * 10 + u * 2 + breathing) +
          0.26 * slim
        depth = 0.05 + 0.53 * cos(phase * 0.64 - t * 6 + u * 2) + 0.19 * sin(beat + t * 5)
      }
      const reach = cos(depth)
      pose.turn(axis, s * cos(angle) * reach, sin(angle) * reach, sin(depth))
      if (seed) {
        p.x = p.px = a.x + L * axis.x
        p.y = p.py = a.y + L * axis.y
        p.z = p.pz = a.z + L * axis.z
        continue
      }
      current.flow(p.x, p.y, p.z, water)
      const drag = main ? 0.13 : fan ? 0.105 : 0.081
      let dx = (p.x - p.px) * (1 - drag) + water[0] * stepTime * drag
      let dy = (p.y - p.py) * (1 - drag) + water[1] * stepTime * drag
      let dz = (p.z - p.pz) * (1 - drag) + water[2] * stepTime * drag
      // Feelers sense the nearest moving charge. A fast stroke knocks them
      // aside, while a stationary finger lets the tip curl around it.
      for (let j = 0; j < contacts.length; j++) {
        const c = contacts[j]
        const rx = c.x - p.x,
          ry = c.y - p.y,
          rz = 0.28 - p.z
        const d2 = rx * rx + ry * ry + 0.35 * rz * rz
        const pull = feel ? 1.75 : main ? 0.33 : 0.75
        if (d2 > pull * pull) continue
        const f = (1 - sqrt(d2) / pull) * t * t
        const force = f * ((feel ? 0.028 : 0.009) * (1 - c.speed) - 0.046 * c.speed)
        dx += rx * force + c.vx * f * 0.002
        dy += ry * force + c.vy * f * 0.002
        dz += rz * force
      }
      const gait = main ? 0.32 : fan ? 0.24 : feel ? 0.157 : 0.13
      const muscle = gait * (1 - 0.91 * t * t)
      p.px = p.x
      p.py = p.y
      p.pz = p.z
      p.x += dx + muscle * (a.x + L * axis.x - p.x - dx)
      p.y += dy + muscle * (a.y + L * axis.y - p.y - dy)
      p.z += dz + muscle * (a.z + L * axis.z - p.z - dz)
    }
  }

  solve(pass) {
    if (pass === 1 || pass === 3) {
      // Bending stiffness limits curvature without pinning the distal joint.
      const b = this.nodes
      for (let k = 1; k < links; k++) {
        const a = b[k - 1],
          p = b[k],
          q = b[k + 1]
        const x = (a.x + q.x) * 0.5 - p.x,
          y = (a.y + q.y) * 0.5 - p.y,
          z = (a.z + q.z) * 0.5 - p.z
        const f = 0.45 * min(1, (48 * (x * x + y * y + z * z)) / (this.segment * this.segment))
        p.x += x * f
        p.y += y * f
        p.z += z * f
      }
    }
    // A final sweep from root to tip enforces each segment's rest length.
    const nodes = this.nodes
    for (let i = 1; i <= links; i++) {
      const k = pass % 2 ? links + 1 - i : i
      const a = nodes[k - 1],
        p = nodes[k]
      const dx = p.x - a.x,
        dy = p.y - a.y,
        dz = p.z - a.z
      const f =
        (1 - this.segment / sqrt(dx * dx + dy * dy + dz * dz + 1e-10)) * (pass === 4 || k === 1 ? 1 : 0.52)
      p.x -= f * dx
      p.y -= f * dy
      p.z -= f * dz
      if (k > 1 && pass !== 4) {
        a.x += f * dx
        a.y += f * dy
        a.z += f * dz
      }
    }
  }
}

function lace(a, b) {
  // Elastic tissue between rays. It can wrinkle freely under compression.
  for (let i = 2; i <= links; i++) {
    const p = a.nodes[i],
      q = b.nodes[i]
    const dx = q.x - p.x,
      dy = q.y - p.y,
      dz = q.z - p.z
    const l = (0.047 + (0.2 * i) / links) * (a.kind === 'veil' ? 1.23 : 1)
    const sq = dx * dx + dy * dy + dz * dz
    if (sq < l * l) continue
    const f = 0.23 * (1 - l / sqrt(sq))
    p.x += dx * f
    p.y += dy * f
    p.z += dz * f
    q.x -= dx * f
    q.y -= dy * f
    q.z -= dz * f
  }
}

// Touch spawns a hatchling. It orbits the note under its own steering,
// trails a wake and homes in on the adult once its finger lifts.
class Fry {
  constructor(contact, seed) {
    this.note = contact
    this.x = contact.x
    this.y = contact.y
    this.phase = seed * 6.283
    this.vx = cos(this.phase) * 1.5
    this.vy = sin(this.phase) * 1.5
    this.clock = 0
    this.free = 0
    this.hue = ((contact.index ?? 0) * 79 + 198) & 1023
    this.history = Array.from({ length: 21 }, () => ({ x: this.x, y: this.y }))
  }

  advance(body, dt) {
    const c = this.note
    const released = !c.down
    this.clock += dt
    if (released) this.free += dt
    const flow = body.water
    body.current.flow(this.x, this.y, 0.25, flow)
    const phi = this.phase + this.clock * (3.6 + body.treble)
    const r = 0.25 + 0.062 * cos(phi * 1.72)
    const dx = (released ? body.x : c.x + r * cos(phi)) - this.x
    const dy = (released ? body.y + 0.12 : c.y + r * sin(phi)) - this.y
    const distance = hypot(dx, dy)
    if (released && (distance < 0.22 || this.free > 1.36)) return true
    const pull = released ? min(17, 5 + 0.57 / (distance + 0.05) + this.free * 9) : 13
    const gain = min(pull, (released ? 6.3 : 5.2) / (distance + 0.01))
    const fork = released ? limit(0.94 - this.free * 1.46, 0.94) * sin(this.phase) : 0
    this.vx += (gain * (dx - fork * dy) - this.vx + flow[0] * 0.7) * 0.26
    this.vy += (gain * (dy + fork * dx) - this.vy + flow[1] * 0.7) * 0.26
    const last = this.history.pop()
    last.x = this.x
    last.y = this.y
    this.history.unshift(last)
    this.x += this.vx * dt
    this.y += this.vy * dt
    return false
  }
}

export class Life {
  constructor() {
    this.current = new Current()
    this.pose = new Pose()
    this.water = [0, 0, 0]
    this.x = this.y = this.z = this.vx = this.vy = this.vz = 0
    this.stroke = 0.6
    this.feel = 0.1
    this.breathing = 0.4
    this.yaw = this.pitch = this.bank = this.gazeX = this.gazeY = 0
    this.time = this.beat = this.alert = this.flare = this.charge = 0
    this.blinkIn = 1.45
    this.lid = 1
    this.sight = 1
    this.lookIn = 0.62
    this.interest = { x: 0, y: -0.06 }
    this.impulse = 0
    this.wanderX = this.wanderY = 0
    this.fry = []
    this.follow = null
    this.focusAge = 0
    this.seed = 27487
    this.serial = 0
    this.waves = []
    this.marks = new Map()
    this.spores = []
    this.limbs = []
    this.fans = []
    for (const s of [-1, 1]) {
      for (const [kind, count] of [
        ['wing', 15],
        ['veil', 8],
        ['lure', 2],
        ['fringe', 6],
      ]) {
        const rays = Array.from({ length: count }, (_, i) => new Ray(s, kind, i / (count - 1)))
        this.limbs.push(...rays)
        this.fans.push(rays)
      }
    }
  }
  random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  place(aspect, height, form) {
    this.aspect = aspect
    this.height = height
    this.form = form
    this.slim = limit((2.48 - aspect) * 1.1 - 0.5, 0.5) + 0.5
    if (this.ready) return
    this.ready = true
    this.pose.set(this)
    this.current.step(0, aspect, [], this, {})
    for (const ray of this.limbs) ray.drive(this, [], {}, true)
  }

  emit(c, count, impact) {
    for (let i = 0; i < count; i++) {
      const a = this.random() * Math.PI * 2
      const r = (0.14 + this.random() * 0.92) * (impact ? 1.7 : 0.59)
      const mote = {
        x: c.x,
        y: c.y,
        z: 0.21,
        vx: r * cos(a) + c.vx * 0.22,
        vy: r * sin(a) + c.vy * 0.22,
        vz: (this.random() - 0.5) * r,
        age: 0,
        end: 0.52 + this.random() * 0.9,
        color: ((c.index ?? 0) * 51 + this.random() * 278 + 210) & 1023,
        hot: this.random() ** 3,
      }
      if (this.spores.length < 470) this.spores.push(mote)
      else this.spores[this.serial++ % 470] = mote
    }
  }

  sense(points, dt) {
    const contacts = []
    for (const p of points) {
      const key = String(p.id ?? 0) + '/' + p.start
      let c = this.marks.get(key)
      const down = p.end === undefined && p.down !== false
      if (!c) {
        c = { x: p.x, y: p.y, age: 0, vx: 0, vy: 0, speed: 0, down: true, key, side: p.y > 0.28 ? -1 : 1 }
        this.marks.set(key, c)
      }
      c.present = true
      const first = c.age === 0
      c.vx += 0.53 * (limit((p.x - c.x) / dt, 6) - c.vx)
      c.vy += 0.53 * (limit((p.y - c.y) / dt, 6) - c.vy)
      c.speed = min(1, hypot(c.vx, c.vy) * 0.33)
      c.x = p.x
      c.y = p.y
      c.strength = p.intensity
      const changed = p.index !== undefined && c.index !== p.index
      c.index = p.index
      if (first || changed) {
        this.waves.push({ side: c.x > this.x ? 1 : -1, age: 0, amp: first ? 1 : 0.68, x: c.x, y: c.y })
        if (this.waves.length > 16) this.waves.shift()
        this.emit(c, first ? 55 : 22, true)
        this.flare = max(this.flare, first ? 1 : 0.63)
        this.charge = max(this.charge, 0.5 + 0.45 * c.strength)
        this.follow = c
        this.focusAge = 0
        if (first) {
          if (this.fry.length >= 16) this.fry.shift()
          this.fry.push(new Fry(c, this.random()))
          this.vy -= 0.35
          this.vz += 0.67
          this.blinkIn = max(0.85, this.blinkIn)
        }
      }
      if (down) {
        contacts.push(c)
        if (!first && (c.speed > 0.08 || this.random() < 0.25)) this.emit(c, 1 + 5 * c.speed, false)
      }
      c.age += dt
      c.down = down
    }
    for (const [id, c] of this.marks) {
      if (!c.present) {
        c.down = false
        this.marks.delete(id)
      }
      c.present = false
    }
    return contacts
  }

  chooseFocus(contacts, dt) {
    this.lookIn -= dt
    this.focusAge += dt
    if (contacts.length) {
      let best = this.follow?.down ? this.follow : null,
        score = best?.speed ?? -1
      for (const c of contacts) {
        if (
          c.speed > score + 0.23 ||
          (contacts.length > 1 && this.focusAge > 0.95 && c !== this.follow && score < 0.3)
        ) {
          best = c
          score = c.speed
        }
      }
      if (this.follow !== best) this.focusAge = 0
      this.follow = best
      this.interest = best
    } else if (this.follow) {
      // Watch the dying note, recoil, then look around before swimming on.
      this.vy -= 0.63
      this.vx -= 0.51 * tanh(this.follow.x - this.x)
      this.vz -= 0.75
      this.interest = this.follow
      this.follow = null
      this.lookIn = 0.36 + this.random() * 0.28
    } else if (this.fry.length) {
      this.interest = this.fry.at(-1)
    } else if (this.lookIn <= 0) {
      const school = this.current.motes
      const prey = school[(this.random() * 39) | 0]
      this.interest = this.random() < 0.72 ? prey : { x: 0, y: 0 }
      this.lookIn = 0.71 + this.random() * 1.81
      this.wanderX = limit(this.interest.x * 0.22, 0.28)
      this.wanderY = limit(this.interest.y * 0.16, 0.17)
      this.impulse = 0.26 + this.random() * 0.95
    }
  }

  swim(contacts, env, dt) {
    this.chooseFocus(contacts, dt)
    let x = 0,
      y = 0,
      loud = 0,
      speed = 0
    for (const c of contacts) {
      x += c.x
      y += c.y
      loud = max(loud, c.strength)
      speed = max(speed, c.speed)
    }
    const {
      tilt = 0.5,
      roll = 0.5,
      level = 0,
      rotation = 0,
      attack = 0,
      low = 0,
      movement = 0,
      high = 0,
      pressure = 0,
    } = env
    this.treble = high
    this.alert +=
      (min(1, 0.53 * loud + 0.63 * level + 0.31 * pressure + 0.3 * rotation + 0.5 * speed) - this.alert) *
      0.11
    this.beat = max(attack, this.beat * 0.91)
    this.flare = max(this.flare * 0.936, this.beat * 0.68)
    this.charge = max(this.charge * 0.95, level)
    this.impulse *= 0.964
    this.breathing += dt * (2.04 + 1.84 * this.alert + pressure + 0.19 * cos(this.feel))
    this.feel += dt * (1.37 + 2.67 * this.alert + high * 1.62 + 0.37 * sin(this.breathing))
    this.stroke +=
      dt *
      (2.1 +
        this.impulse * 2.6 +
        this.alert * 1.37 +
        speed * 2.2 +
        this.flare * 2.5 +
        0.48 * cos(this.breathing) +
        movement)
    const kick = max(0, cos(this.stroke - 0.4)) ** 4
    const dx = this.interest.x - this.x,
      dy = this.interest.y - this.y
    const close = contacts.length > 0
    const curious = close && this.focusAge > 0.76 && speed < 0.23
    const gx = tanh(dx * 1.8),
      gy = tanh(dy * 1.7)
    this.gazeX += (gx - this.gazeX) * 0.48
    this.gazeY += (gy - this.gazeY) * 0.48
    this.blinkIn -= dt
    if (this.blinkIn < -0.215) this.blinkIn = 2.15 + this.random() * 3.34
    this.lid = this.blinkIn > 0 ? 1 : 1 - sin((-this.blinkIn * Math.PI) / 0.215) ** 2
    this.sight += (1 + 0.12 * this.charge + 0.13 * this.flare - (curious ? 0.16 : 0) - this.sight) * 0.14

    // A gliding chase. The gaze leads, then the head turns. The body banks
    // into a lateral stroke and folds its fins back as it accelerates.
    const n = contacts.length
    const edgeX = min(this.aspect - 0.55, this.aspect * 0.61)
    const edgeY = this.height * 0.49
    const aimX = close
      ? edgeX * tanh(((x / n) * 0.63 + this.follow.x * 0.37) / edgeX) * (curious ? 1.06 : 0.88)
      : this.wanderX
    const aimY = close ? edgeY * tanh(((y / n) * 0.7 + this.follow.y * 0.3) / edgeY) : this.wanderY
    // Leave space for the player's fingertip. A gentle hold prompts a
    // sideways tilt and a closer look from below the contact.
    const space = n === 1 ? max(0, 0.45 - hypot(aimX - x, aimY - y)) * (1 - speed) : 0
    const targetX =
      aimX + 0.39 * space * sin(this.feel) + 0.11 * sin(this.feel * 0.91) + 0.24 * (roll - 0.5)
    const targetY =
      aimY +
      space * (this.follow?.side ?? 1) +
      0.07 * cos(this.stroke) +
      0.064 * sin(this.breathing) +
      0.2 * (tilt - 0.5) -
      0.11 * pressure
    const accel = close ? 36 : 10
    const friction = close ? 8.3 : 4
    this.vx +=
      dt * ((targetX - this.x) * accel - friction * this.vx + gx * kick * (0.72 + this.impulse * 2.2))
    this.vy += dt * ((targetY - this.y) * accel - friction * this.vy - 2.8 * kick + 0.45)
    this.vz +=
      dt * (14 * (0.18 * low + 0.45 * this.alert + 0.42 * sin(this.breathing * 0.7) - this.z) - 5 * this.vz)
    this.x += this.vx * dt
    this.y += this.vy * dt
    this.z += this.vz * dt
    const turn = close ? 0.47 : 0.24
    this.yaw += (gx * turn + tanh(this.vx) * 0.22 + 0.26 * (roll - 0.5) - this.yaw) * 0.137
    this.pitch += (gy * turn * 0.73 + tanh(this.vy) * 0.16 + 0.31 * (tilt - 0.5) - this.pitch) * 0.123
    this.bank +=
      (-tanh(this.vx * 0.62) * 0.26 +
        0.095 * sin(this.feel) +
        0.49 * (roll - 0.5) +
        (curious ? 0.19 * gx : 0) -
        this.bank) *
      0.077
    this.pose.set(this)
  }

  step(contacts, env) {
    const dt = stepTime
    this.time += dt
    this.swim(contacts, env, dt)
    this.current.step(dt, this.aspect, contacts, this, env)
    for (const ray of this.limbs) ray.drive(this, contacts, env, false)
    for (let i = 0; i < 5; i++) {
      if (i === 1 || i === 3)
        for (const fan of this.fans)
          if (fan.length >= 8) for (let k = 1; k < fan.length; k++) lace(fan[k - 1], fan[k])
      for (const ray of this.limbs) ray.solve(i)
    }
    for (let i = this.fry.length - 1; i >= 0; i--) {
      const little = this.fry[i]
      if (!little.advance(this, dt)) continue
      this.fry.splice(i, 1)
      this.charge = max(this.charge, 0.92)
      this.vz += 0.21
      this.impulse = max(0.52, this.impulse)
      this.waves.push({ age: 0.29, side: 0, amp: 0.66 })
      if (this.waves.length > 16) this.waves.shift()
      this.lookIn = 0.28
      if (this.interest === little) this.interest = { x: this.x, y: this.y }
    }
    for (const wave of this.waves) wave.age += dt
    while (this.waves[0]?.age > 1.16) this.waves.shift()
    const flow = this.water
    for (let i = this.spores.length - 1; i >= 0; i--) {
      const p = this.spores[i]
      if ((p.age += dt) > p.end) {
        this.spores[i] = this.spores.at(-1)
        this.spores.pop()
        continue
      }
      this.current.flow(p.x, p.y, p.z, flow)
      p.vx += (flow[0] - p.vx) * 0.064
      p.vy += (flow[1] - 0.16 - p.vy) * 0.042
      p.vz += (flow[2] - p.vz) * 0.058
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
    }
  }
}
