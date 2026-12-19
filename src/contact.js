// A fingertip's footprint is a proxy for pressure. Condition each contact
// independently so a wide thumb doesn't drown out a neighboring fingertip.
const clamp = value => Math.max(0, Math.min(1, value))

export class Contact {
  constructor(event, now) {
    this.time = now
    this.target = this.pressure = 0.5
    this.pointer(event)
    this.pressure = this.target
  }

  pointer(event) {
    this.x = event.clientX
    this.y = event.clientY
    if (event.pointerType === 'pen' && event.pressure > 0) {
      this.target = event.pressure
    } else if (event.pointerType === 'touch' && this.native == null) {
      this.width(Math.sqrt(event.width * event.height))
    }
  }

  width(diameter) {
    if (!(diameter > 2 && diameter < 128)) return
    if (this.base == null) {
      this.base = diameter
      this.strike = 0.5 + 0.28 * Math.tanh((diameter - 31) / 15)
    }
    // Give flattening a fingertip more weight than its initial size. A small
    // dead band suppresses quantization noise from the capacitive sensor.
    const delta = diameter - this.base
    const change = Math.sign(delta) * Math.max(0, Math.abs(delta) - 0.85)
    this.target = clamp(this.strike + 0.52 * Math.tanh(change / Math.max(9, this.base * 0.32)))
  }

  read(now, sensitivity = 100) {
    const ms = this.target > this.pressure ? 24 : 54
    this.pressure += (this.target - this.pressure) * (1 - Math.exp(-Math.max(0, now - this.time) / ms))
    this.time = Math.max(this.time, now)
    return clamp(0.5 + (this.pressure - 0.5) * sensitivity / 100)
  }
}

// UIKit and Pointer Events use different identifiers. Match once at contact,
// then keep each pairing even when two fingers cross. Ignore unrelated controls.
export function matchContacts(contacts, rows) {
  const used = new Set()
  for (const c of contacts) {
    const row = rows.find(r => r[0] === c.native)
    if (row) {
      used.add(row[0])
      c.width(row[3])
    } else c.native = null
  }
  const pairs = []
  for (const c of contacts) {
    if (c.native != null) continue
    for (const row of rows) {
      if (used.has(row[0])) continue
      const distance = Math.hypot(c.x - row[1], c.y - row[2])
      if (distance < 32) pairs.push({ c, row, distance })
    }
  }
  pairs.sort((a, b) => a.distance - b.distance)
  for (const { c, row } of pairs) {
    if (c.native != null || used.has(row[0])) continue
    c.native = row[0]
    used.add(row[0])
    // Native and web touch widths can be in different units.
    c.base = null
    c.width(row[3])
  }
}

// A second finger doesn't reliably generate a click while the first one
// holds a string. Switch on contact and keep native keyboard activation.
export function onPress(button, apply) {
  let handledTouch = false
  button.onpointerdown = event => {
    handledTouch = event.pointerType === 'touch' && !event.isPrimary
    if (handledTouch) {
      event.preventDefault()
      apply()
    }
  }
  button.onclick = event => {
    if (!handledTouch || event.detail === 0) apply()
    handledTouch = false
  }
}
