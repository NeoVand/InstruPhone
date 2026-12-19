// Estimate a pinch relative to palm size, with separate thresholds for
// closing and reopening. A single noisy observation cannot strike a note.
export class Pinch {
  update(sample, now) {
    if (!Array.isArray(sample) || sample.length !== 3 || !sample.every(Number.isFinite)) {
      this.closing = false
      return
    }
    const [x, y, gap] = sample
    const previous = this.read(now)
    const follow = previous ? 1 - Math.exp(-(now - this.last) / 65) : 1
    const closed = previous?.closed ? gap < 0.49 : !!this.closing && gap < 0.32 && !!previous
    this.closing = gap < 0.32
    const smooth = (key, value) => previous ? previous[key] + (value - previous[key]) * follow : value
    this.point = {
      x: smooth('x', Math.max(0, Math.min(1, (x - 0.15) / 0.7))),
      y: smooth('y', Math.max(0, Math.min(1, (y - 0.1) / 0.8))),
      closed,
    }
    this.last = now
  }

  read(now) {
    return now - this.last < 245 ? this.point : null
  }
}

export function handTracker(video, session) {
  const bridge = globalThis.webkit?.messageHandlers?.hand
  if (!bridge) return () => {}
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return () => {}
  const pinch = new Pinch()
  let busy = false
  let last = -Infinity
  session.cleanup.push(() => { canvas.width = canvas.height = 0 })

  // The browser and the native camera bridge share a single opt-in stream.
  // Drop frames while Vision is working. Camera exposure still runs at 24 Hz.
  return (values, now) => {
    values.hand = pinch.read(now)
    if (busy || now - last < 75 || !video.videoWidth || video.readyState < 2) return
    last = now
    const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight))
    const w = Math.round(video.videoWidth * scale)
    const h = Math.round(video.videoHeight * scale)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    ctx.drawImage(video, 0, 0, w, h)
    busy = true
    canvas.toBlob(async blob => {
      try {
        if (!blob || !session.active()) return
        const bytes = new Uint8Array(await blob.arrayBuffer())
        if (bytes.length > 60000 || !session.active()) return
        const pose = await bridge.postMessage(btoa(String.fromCharCode(...bytes)))
        if (session.active()) pinch.update(pose, performance.now())
      } catch {
        // Keep light and wave input usable if hand recognition is unavailable.
      } finally {
        busy = false
      }
    }, 'image/jpeg', 0.77)
  }
}
