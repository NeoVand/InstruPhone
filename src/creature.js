import { Painter } from './paint.js'

// Duration of the actual most recent foreground passes, available to the
// local Debug check without loading a second full-size simulation.
export const renderStats = { frames: 0, workMs: 0, scale: 0 }

// Only one outstanding frame. On a busy device skip frames, never queue up
// old gestures, and keep the main thread free for input and inference.
export class Creature {
  constructor(canvas) {
    this.canvas = canvas
    this.reduce = matchMedia('(prefers-reduced-motion: reduce)')
    this.index = 0
    this.water = window.webkit?.messageHandlers?.tide
    document.documentElement.classList.toggle('metal', !!this.water)
    if (canvas.transferControlToOffscreen && window.Worker) {
      try {
        this.worker = new Worker(new URL('./paint.js', import.meta.url), { type: 'module' })
        const target = canvas.transferControlToOffscreen()
        this.worker.onmessage = ({ data }) => {
          this.measure(data)
          this.busy = false
          if (this.next) {
            this.busy = true
            this.worker.postMessage({ frame: this.next })
            this.next = null
          }
        }
        this.worker.onerror = () => this.fallback()
        this.worker.postMessage({ canvas: target, transparent: true }, [target])
        return
      } catch {
        this.fallback()
      }
    } else this.painter = new Painter(canvas, true)
  }
  measure(ms) {
    if (!Number.isFinite(ms) || !this.size) return
    renderStats.frames++
    renderStats.workMs += ms
    renderStats.scale = this.size[2]
    // Discard cold start. Only step down after a consistently slow window.
    // A fixed scene scale and the same joints survive a change in pixel count.
    if (this.reduce.matches || this.size[2] <= 1 || ++this.samples <= 6) return
    this.times.push(ms)
    if (this.times.length < 20) return
    const median = this.times.sort((a, b) => a - b)[10]
    this.times.length = 0
    if (median < 19) return
    const scale = Math.max(1, this.size[2] * (median >= 30 ? 0.75 : 0.86))
    this.size[2] = scale
    this.samples = 0
    if (this.worker) this.worker.postMessage({ size: this.size })
    else this.painter.resize(...this.size)
  }
  fallback() {
    this.worker?.terminate()
    this.worker = null
    this.busy = false
    const next = this.canvas.cloneNode()
    this.canvas.replaceWith(next)
    this.canvas = next
    this.size = null
    this.painter = new Painter(next, true)
    this.resize()
  }
  preset(index) {
    this.index = index
    this.last = -1000
  }
  resize(box = document.querySelector('#field').getBoundingClientRect()) {
    const h = this.canvas.clientHeight || 1
    const voice = document.querySelector('.voice').getBoundingClientRect()
    this.layout = {
      top: voice.bottom / h,
      bottom: (box.bottom - Math.min(82, box.height * 0.15)) / h,
      fieldTop: box.top / h,
      fieldHeight: (box.height - 33) / h,
    }
    // Dim the outer glow as it passes behind the instrument controls.
    const style = this.canvas.style
    const { top, bottom, fieldTop, fieldHeight } = this.layout
    style.setProperty('--ceiling', top * 76 + '%')
    style.setProperty('--start', (top + 0.04) * 100 + '%')
    style.setProperty('--finish', (bottom - 0.025) * 100 + '%')
    style.setProperty('--floor', (fieldTop + fieldHeight + 0.018) * 100 + '%')
    const size = [
      Math.max(1, this.canvas.clientWidth),
      Math.max(34, this.canvas.clientHeight),
      Math.min(
        devicePixelRatio,
        1.55,
        Math.sqrt(1080000 / (this.canvas.clientWidth * this.canvas.clientHeight)),
      ),
    ]
    if (this.size && size[0] === this.size[0] && size[1] === this.size[1] && this.dpr === devicePixelRatio) return
    this.dpr = devicePixelRatio
    this.samples = 0
    this.times = []
    this.next = null
    this.size = size
    if (this.worker) this.worker.postMessage({ size })
    else this.painter.resize(...size)
    this.last = -1000
  }
  draw(ms, points, values) {
    if (ms - this.last < (points.length || values.level > 0.04 ? 13 : 25)) return
    const reduced = this.reduce.matches
    const quiet = values.level < 0.01 && values.movement < 0.01 && (values.pressure || 0) < 0.01
    if (reduced && !points.length && !this.active && this.last >= 0) {
      if (ms - this.last < 100 || (this.reduced && quiet && this.quiet && this.light === values.light)) return
    }
    if (this.water && (ms - (this.posted ?? -Infinity) >= (points.length ? 13 : 30) || this.last < 0)) {
      this.posted = ms
      const { level, low, high, attack, pressure, light, movement, tilt, roll, rotation } = values
      const { fieldTop, fieldHeight } = this.layout
      // Only the small control stream crosses into Metal. Keep image data
      // and the audio render thread independent of the GPU frame rate.
      this.water.postMessage({
        voice: this.index, reduced, level, low, high, attack, pressure, light, movement, tilt, roll, rotation,
        points: points.slice(0, 8).map(p =>
          [p.x, fieldTop + p.y * fieldHeight, p.intensity, Math.max(0, ms - p.start) / 1000]),
      })
    }
    this.reduced = reduced
    this.light = values.light
    this.quiet = quiet
    this.last = ms
    this.active = points.length > 0
    // Motion colors the water and the sound. Never use accelerometer noise
    // to drive body position, camera angle or the simulated current.
    const scene = { ...values, tilt: 0.5, roll: 0.5, rotation: 0 }
    const frame = [reduced ? 0 : ms, points, this.index, reduced, scene, this.layout]
    if (this.busy) {
      this.next = frame
    } else if (this.worker) {
      this.busy = true
      this.worker.postMessage({ frame })
    } else {
      const start = performance.now()
      this.painter.draw(...frame)
      this.measure(performance.now() - start)
    }
  }
}
