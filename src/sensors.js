import { handTracker } from './hand.js'

const clamp = (value) => Math.max(0, Math.min(1, value))
const ramp = (value, lo, hi) => clamp((value - lo) / (hi - lo))
const follow = (from, to, dt, ms) => to + (from - to) * Math.exp(-dt / ms)
const names = { motion: 'Motion', camera: 'Camera' }

function problem(key, error) {
  if (['NotAllowedError', 'SecurityError'].includes(error?.name)) {
    return `${names[key]} access denied. Check permissions in Settings and try again.`
  }
  if (error?.name === 'NotReadableError') {
    return `${names[key]} is busy. Close other apps using it and try again.`
  }
  return `${names[key]} is unavailable on this device.`
}

async function cameraInput(session) {
  if (!navigator.mediaDevices?.getUserMedia) return session.fail()
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: 384, height: 288, frameRate: 24 },
  })
  const stop = () => stream.getTracks().forEach((track) => track.stop())
  // A permission sheet can outlive the originating session.
  if (!session.active()) return stop()
  session.cleanup.push(stop)
  const track = stream.getVideoTracks()[0]
  if (!track) return session.fail()
  track.onended = () => session.fail(null, 'Camera disconnected. Tap to reconnect.')
  session.cleanup.push(() => {
    track.onended = track.onmute = null
  })

  const video = document.createElement('video')
  video.playsInline = true
  video.muted = true
  video.srcObject = stream
  session.cleanup.push(() => {
    video.pause()
    video.srcObject = null
  })
  await video.play()
  if (!session.active()) return

  const hands = handTracker(video, session)
  // Compare small luminance maps so optical control also works without Vision.
  const canvas = document.createElement('canvas')
  canvas.width = 24
  canvas.height = 18
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!ctx) return session.fail()
  const previous = new Float32Array(canvas.width * canvas.height)
  let lastFrame = -Infinity
  let last = performance.now()
  let light = 0.5
  let movement = 0
  let mean = 0.5
  let ambient
  let exposure = 0.5
  let change = 0
  session.read = (values, now) => {
    const dt = Math.min(now - last, 100)
    last = now
    if (now - lastFrame >= 45 && video.readyState >= 2) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      let sum = 0
      let squares = 0
      for (let i = 0; i < previous.length; i++) {
        const p = 4 * i
        const y = (0.21 * pixels[p] + 0.72 * pixels[p + 1] + 0.07 * pixels[p + 2]) / 255
        sum += y
        squares += (y - previous[i]) ** 2
        previous[i] = y
      }
      const next = sum / previous.length
      // Spatial variance finds a moving hand even when the overall exposure
      // stays fixed. A sudden complete cover is a separate playable gesture.
      const drift = Math.abs(next - mean)
      const motion = Math.sqrt(Math.max(0, squares / previous.length - drift * drift))
      if (ambient == null) {
        ambient = Math.max(0.14, Math.min(0.86, next))
      } else {
        change = Math.max(ramp(motion, 0.021, 0.125), ramp(drift, 0.045, 0.21))
        // Learn slow lighting changes without losing sustained hand shadows.
        if (Math.abs(next - ambient) < 0.07) {
          ambient = follow(ambient, next, now - lastFrame, 4100)
        }
      }
      const span = Math.min(0.235, ambient * 0.85, (1 - ambient) * 0.85)
      exposure = clamp(0.5 + (next - ambient) / (2 * span))
      mean = next
      lastFrame = now
    }
    if (now - lastFrame > 120) change = 0
    light = follow(light, exposure, dt, 54)
    movement = follow(movement, change, dt, change > movement ? 18 : 155)
    values.light = light
    values.movement = movement
    hands(values, now)
  }
  if (track.readyState === 'ended') return session.fail()
  track.onmute = () => session.fail(null, 'Camera paused. Tap to reconnect.')
  session.ready()
}

const rad = Math.PI / 180
// The slope goes to zero at both ends. Small tremors stay near the center
// and the outer range approaches the limit without a sharp stop.
function ease(value, lo, hi) {
  const x = ramp(value, lo, hi)
  return x * x * (3 - 2 * x)
}

function axis(projection) {
  const degrees = Math.asin(Math.min(1, Math.abs(projection))) / rad
  return 0.5 + 0.5 * Math.sign(projection) * ease(degrees, 2, 36)
}

function gravityVector(g, a) {
  if (!g || ![g.x, g.y, g.z].every(Number.isFinite)) return
  let { x, y, z } = g
  // A tap, step or translation is not a pitch bend. Subtract linear
  // acceleration in the device frame before rotating into screen axes.
  if (a && [a.x, a.y, a.z].every(Number.isFinite)) {
    x -= a.x
    y -= a.y
    z -= a.z
  }
  const length = Math.hypot(x, y, z)
  if (length < 7.5 || length > 12) return
  const angle = (window.screen?.orientation?.angle ?? window.orientation ?? 0) * rad
  const c = Math.cos(angle), s = Math.sin(angle)
  return { x: (x * c - y * s) / length, y: (y * c + x * s) / length, z: z / length, angle }
}

async function motionInput(session) {
  // One permission suffices for both gravity and the gyroscope on iOS.
  const api = window.DeviceMotionEvent
  if (!api) return session.fail()
  if (api.requestPermission && (await api.requestPermission()) !== 'granted') {
    return session.fail({ name: 'NotAllowedError' })
  }
  if (!session.active()) return

  let baseline
  let filtered
  let tilt = 0.5
  let roll = 0.5
  let rotation = 0
  let spin = 0
  let last = performance.now()
  let lastEvent = -Infinity
  const timeout = setTimeout(() => session.fail(), 2200)
  session.recenter = () => {
    baseline = filtered = null
    tilt = roll = 0.5
    spin = rotation = 0
  }
  function motion({ accelerationIncludingGravity: g, acceleration, rotationRate: r }) {
    const gravity = gravityVector(g, acceleration)
    const gyro = r && [r.alpha, r.beta, r.gamma].some(Number.isFinite)
    if (!gravity && !gyro) return
    if (!session.live) clearTimeout(timeout)
    const now = performance.now()
    const dt = Math.min(100, now - lastEvent)
    lastEvent = now
    // Prefer deliberate twist about the screen normal. A tilt or pitch
    // bend should not also max out vibrato. Some devices report one axis.
    const weight = Number.isFinite(r?.alpha) ? 0.15 : 1
    const speed = gyro ? Math.hypot(r.alpha || 0, weight * (r.beta || 0), weight * (r.gamma || 0)) : 0
    rotation = ease(speed, 16, 175)
    if (gravity) {
      const { x, y, z, angle } = gravity
      if (!baseline || angle !== baseline.angle) {
        tilt = roll = 0.5
        if (baseline) spin = rotation = 0
        const d = Math.hypot(y, z)
        // Near edge-on, there is no reliable pitch axis to calibrate.
        const sign = Math.sign(Math.abs(y) > Math.abs(z) ? y : z)
        baseline = d < 0.2 ? null : { x, y, z, angle, d, sign }
        filtered = gravity
      } else {
        // Filter before mapping. Project onto fixed tangents at the original
        // grip, so approaching the edge cannot flip atan2 by half a turn.
        const f = filtered
        const dx = x - f.x, dy = y - f.y, dz = z - f.z
        // Also bound one-sample shocks on devices without linear acceleration.
        const distance = Math.max(1e-6, Math.hypot(dx, dy, dz))
        const gain = Math.min(1 - Math.exp(-dt / 48), (0.0026 * dt) / distance)
        f.x += dx * gain
        f.y += dy * gain
        f.z += dz * gain
        const b = baseline
        const dot = f.x * b.x + f.y * b.y + f.z * b.z
        tilt = axis((f.y * b.z - f.z * b.y) / b.d)
        roll = axis(-b.sign * (f.x - b.x * dot) / b.d)
      }
    }
    session.ready()
  }
  window.addEventListener('devicemotion', motion)
  session.cleanup.push(() => {
    window.removeEventListener('devicemotion', motion)
    clearTimeout(timeout)
  })
  session.read = (values, now) => {
    const target = now - lastEvent > 85 ? 0 : rotation
    spin = follow(spin, target, now - last, target > spin ? 42 : 110)
    last = now
    values.tilt = tilt
    values.roll = roll
    values.rotation = spin
  }
}

export class Sensors {
  constructor(onStatus = () => {}) {
    this.onStatus = onStatus
    this.sessions = new Map()
  }

  // Start the permission request synchronously in the button gesture.
  async enable(key) {
    if (!Object.hasOwn(names, key) || this.sessions.has(key)) return
    const session = {
      cleanup: [],
      active: () => this.sessions.get(key) === session,
      ready: () => {
        if (!session.active() || session.live) return
        session.live = true
        this.onStatus(key, 'on', '')
      },
      fail: (error, message) => {
        if (!session.active()) return
        this.disable(key, message || problem(key, error))
      },
    }
    this.sessions.set(key, session)
    this.onStatus(key, 'pending', '')
    try {
      if (key === 'motion') await motionInput(session)
      else await cameraInput(session)
    } catch (error) {
      session.fail(error)
    }
  }

  disable(key, error) {
    const session = this.sessions.get(key)
    if (!session) return
    this.sessions.delete(key)
    for (const release of session.cleanup.reverse()) release()
    this.onStatus(key, error ? 'error' : 'off', error || '')
  }

  stopAll() {
    for (const key of this.sessions.keys()) this.disable(key)
  }

  read() {
    const values = { tilt: 0.5, rotation: 0, roll: 0.5, light: 0.5, movement: 0 }
    const now = performance.now()
    for (const session of this.sessions.values()) {
      if (!session.live) continue
      try {
        session.read(values, now)
      } catch (error) {
        session.fail(error)
      }
    }
    return values
  }
}
