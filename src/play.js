import { clamp, harmony, notes, rock, shape, step, voices } from './music.js'
import { motionControls, motionPanel } from './motion.js'
import { Contact, matchContacts, onPress } from './contact.js'
import { Sensors } from './sensors.js'
import { Creature } from './creature.js'

const shortcuts = "asdfghjkl;'zxcv"
const remote = -1
const field = document.querySelector('#field')
const cameraGuide = document.querySelector('#hand')
const strings = document.querySelector('#strings')
const touches = document.querySelector('#touches')
const sheet = document.querySelector('#sheet')
const buttons = Object.fromEntries(
  [...document.querySelectorAll('[data-input]')].map((b) => [b.dataset.input, b]),
)

export function performanceSurface(instrument, settings, toast) {
  const playing = new Map()
  const tails = []
  const sensors = new Sensors(status)
  const creature = new Creature(document.querySelector('#organism'))
  const panel = motionPanel(settings.motion, () => sensors.sessions.get('motion')?.recenter?.())
  const contacts = new Map()
  let nativeRows = []
  window.instruContacts = rows => {
    nativeRows = rows
    matchContacts([...contacts.values()], rows)
  }
  let values = sensors.read()
  let mapped = values, modDepth = 0, modRate = 0
  let keys, lastKey, box
  let touch = true
  let previewTimer
  const preview = -1000
  const vision = !!window.webkit?.messageHandlers?.hand
  const enabled = (key) => buttons[key].getAttribute('aria-pressed') === 'true'

  function hint() {
    let message = 'Touch a string and slide'
    if (!touch)
      message = enabled('motion')
        ? 'Tilt and turn to play'
        : enabled('camera')
          ? 'Wave in front of the camera'
          : 'Choose an input below'
    else if (enabled('motion')) message = 'Tap ' + settings.motion.mode + ' to shape motion'
    else if (enabled('camera')) message = vision ? 'Pinch in the air to play' : 'Wave over a held note'
    field.classList.remove('played')
    document.querySelector('#hint').textContent = message
  }

  function status(key, state, message) {
    const button = buttons[key]
    button.dataset.state = state
    button.setAttribute('aria-pressed', state === 'on')
    button.setAttribute('aria-busy', state === 'pending')
    hint()
    if (state === 'error') toast(message)
    if (key === 'camera') cameraGuide.hidden = true
    if (key === 'motion') panel.setEnabled(state === 'on')
    if (state === 'pending') toast('Waiting for ' + key + ' access…')
    if (state === 'on')
      toast(
        {
          motion: '',
          camera: vision ? 'Show your palm. Pinch thumb and index finger to play.' : 'Wave over a held note to add an octave.',
        }[key],
      )
    if (state === 'off') toast('')
  }

  for (const [key, button] of Object.entries(buttons)) {
    onPress(button, () => {
      if (key === 'touch') {
        touch = !touch
        updateKeys()
        button.setAttribute('aria-pressed', touch)
        releaseAll()
        hint()
        toast(touch ? 'Touch on' : 'Touch off')
      } else if (sensors.sessions.has(key)) sensors.disable(key)
      else {
        instrument.unlock()
        sensors.enable(key)
      }
    })
  }

  function rekey() {
    releaseAll()
    keys = notes(settings, innerWidth >= 740)
    lastKey = Math.floor(keys.length / 2)
    strings.replaceChildren()
    keys.forEach(({ label, root }, index) => {
      const el = document.createElement('button')
      el.className = root ? 'key root' : 'key'
      el.setAttribute('aria-label', 'Play ' + label)
      el.setAttribute('aria-keyshortcuts', shortcuts[index])
      const text = document.createElement('span')
      text.textContent = label
      el.append(text)
      strings.append(el)
      keys[index].ratios = harmony(settings.scale, index).map(n => {
        const ratio = 2 ** (n / 12)
        // Invert high harmonies before bending so the upper pitch stays
        // in the useful range of the synth without a register jump mid-bend.
        return keys[index].freq * ratio > 1840 ? ratio / 2 : ratio
      })
      el.onclick = (e) => {
        // Keyboard and VoiceOver activation don't have pointer contacts.
        if (e.detail === 0) {
          const id = -100 - index
          const p = start(id, (index + 0.5) / keys.length, 0.5)
          setTimeout(() => {
            if (playing.get(id) === p) end(id)
          }, 440)
        }
      }
    })
    updateKeys()
    creature.preset(voices[settings.voice][3])
  }

  function resize() {
    box = field.getBoundingClientRect()
    for (const p of playing.values()) locate(p)
    const count = notes(settings, innerWidth >= 740).length
    if (keys?.length !== count) rekey()
    creature.resize(box)
  }

  function updateKeys() {
    field.classList.toggle('sounding', playing.size > 0)
    const active = new Set(Array.from(playing.values(), (p) => p.index))
    keys.forEach((_, i) => {
      const key = strings.children[i]
      key.classList.toggle('pressed', active.has(i))
    })
  }

  function render(p, type, now) {
    // When roll chooses the string, keep its pitch in tune.
    const steer = p.id === remote && !values.hand && enabled('motion')
    const contact = contacts.get(p.id)
    if (contact) {
      p.pressure = contact.read(now, settings.response)
      if (p.marker) p.marker.style.setProperty('--force', p.pressure.toFixed(3))
    }
    const data = shape(p, steer ? { ...mapped, roll: 0.5 } : mapped, now, keys[p.index].freq)
    data.age = Math.max(0, now - p.articulation) / 1000
    instrument.send({ type, ...data, energy: data.energy * (p.chord ? 0.76 : 1) })
    if (p.chord) {
      keys[p.index].ratios.forEach((ratio, i) => {
        instrument.send({
          type, ...data, id: p.chord[i], freq: data.freq * ratio,
          x: clamp(p.x + (i ? 0.16 : -0.16)), energy: data.energy * (i ? 0.42 : 0.49),
        })
      })
    }
    p.intensity = data.energy
    p.vibrato = data.vibrato
  }

  function locate(p) {
    p.marker.style.left = p.x * 100 + '%'
    p.marker.style.top = p.y * Math.max(1, box.height - 33) + 'px'
  }

  function start(id, x, y, pressure = 0.5, strength = 1) {
    if (!touch && id !== remote) {
      lastKey = step(x, keys.length)
      updateKeys()
      toast('Turn on Touch to play with your fingers.')
      return
    }
    if (id !== remote) {
      instrument.unlock()
      end(remote)
    }
    stopPreview()
    if (playing.has(id)) end(id)
    if (playing.size >= (settings.chords ? 2 : 8)) end(playing.keys().next().value)
    const now = performance.now()
    const index = step(x, keys.length)
    if (id !== remote) lastKey = index
    const p = {
      id,
      x,
      y,
      index,
      pressure,
      speed: 0,
      strike: clamp(0.12 + 0.53 * pressure + 0.35 * (1 - y)),
      start: now,
      articulation: now,
      moved: now,
      strength,
      chord: settings.chords ? [id + '/third', id + '/fifth'] : null,
    }
    render(p, 'on', now)
    playing.set(id, p)
    field.classList.add('played')
    p.marker = document.createElement('div')
    p.marker.className = 'finger'
    locate(p)
    touches.append(p.marker)
    updateKeys()
    return p
  }

  function move(p, x, y, pressure, now) {
    const speed = Math.hypot((x - p.x) * box.width, (y - p.y) * box.height) / Math.max(5, now - p.moved)
    p.speed = clamp(speed * 0.84) * 0.62 + p.speed * 0.38
    if (p.id !== remote) p.bend = rock(p, now, (x - p.x) * box.width)
    p.pressure = pressure
    p.x = x
    p.y = y
    p.moved = now
    const next = step(x, keys.length, p.index)
    if (p.index !== next) {
      p.bend = 0
      p.articulation = now
      p.index = next
      if (p.id !== remote) lastKey = next
      updateKeys()
    }
    locate(p)
  }

  function end(id) {
    const p = playing.get(id)
    if (!p) return
    instrument.send({ type: 'off', id })
    if (p.chord) for (const note of p.chord) instrument.send({ type: 'off', id: note })
    contacts.delete(id)
    p.marker.remove()
    playing.delete(id)
    updateKeys()
    tails.push({
      id: p.id,
      index: p.index,
      x: p.x,
      y: p.y,
      intensity: p.intensity,
      start: p.start,
      end: performance.now(),
    })
  }

  function releaseAll() {
    for (const id of playing.keys()) end(id)
    stopPreview()
  }

  function stopPreview() {
    if (!previewTimer) return
    clearTimeout(previewTimer)
    previewTimer = null
    instrument.send({ type: 'off', id: preview })
  }

  // Audition the same pitch across voices, or play the new voice under
  // fingers that are already down. Never start a preview during a take.
  function voice() {
    creature.preset(voices[settings.voice][3])
    stopPreview()
    const now = performance.now()
    for (const p of playing.values()) {
      p.articulation = now
      render(p, 'on', now)
    }
    if (playing.size || !settings.volume || !touch || instrument.recorder?.take) return
    instrument.unlock()
    instrument.send({ type: 'on', id: preview, freq: keys[lastKey].freq, energy: 0.49, brightness: 0.62 })
    previewTimer = setTimeout(stopPreview, 520)
  }

  function coords(e) {
    const x = clamp((e.clientX - box.left) / box.width)
    const y = clamp((e.clientY - box.top) / Math.max(1, box.height - 33))
    // Coordinates are independent of each finger’s contact surface.
    return [x, y]
  }

  field.onpointerdown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    box = field.getBoundingClientRect()
    field.setPointerCapture(e.pointerId)
    if (!touch) return start(e.pointerId, ...coords(e))
    const now = performance.now()
    const contact = new Contact(e, now)
    contacts.set(e.pointerId, contact)
    if (nativeRows.length) matchContacts([...contacts.values()], nativeRows)
    start(e.pointerId, ...coords(e), contact.read(now, settings.response))
  }
  field.onpointermove = (e) => {
    const p = playing.get(e.pointerId)
    if (!p) {
      if (!touch && field.hasPointerCapture(e.pointerId)) {
        lastKey = step(coords(e)[0], keys.length, lastKey)
        updateKeys()
      }
      return
    }
    const now = performance.now()
    const contact = contacts.get(e.pointerId)
    contact?.pointer(e)
    move(p, ...coords(e), contact?.read(now, settings.response) ?? 0.5, now)
    render(p, 'move', now)
  }
  field.onpointerup = field.onpointercancel = field.onlostpointercapture = (e) => end(e.pointerId)
  field.oncontextmenu = (e) => e.preventDefault()

  function keyboardIndex(e) {
    // Key codes let a note end even if Shift changed before keyup.
    if (e.code === 'Quote') return 10
    if (e.code === 'Semicolon') return 9
    return shortcuts.indexOf((e.code.startsWith('Key') ? e.code.slice(3) : e.key).toLowerCase())
  }
  addEventListener('keydown', (e) => {
    if (sheet.open || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    const key = keyboardIndex(e)
    if (key < 0 || key >= keys.length) return
    start(-10 - key, (key + 0.5) / keys.length, e.shiftKey ? 0.15 : 0.5)
  })
  addEventListener('keyup', (e) => {
    const key = keyboardIndex(e)
    if (key >= 0) end(-10 - key)
  })
  addEventListener('blur', releaseAll)
  function stop() {
    sensors.stopAll()
    nativeRows = []
    contacts.clear()
    releaseAll()
    instrument.send({ type: 'panic' })
  }
  addEventListener('pagehide', stop)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  addEventListener('resize', resize)
  new ResizeObserver(resize).observe(field)
  resize()

  // With Touch off, turns and visible movement can excite the string directly.
  function handsFree(now) {
    if (playing.size && !playing.has(remote)) return
    const p = playing.get(remote)
    const hand = values.hand
    const force = hand ? (hand.closed ? 0.78 : 0)
      : touch ? 0 : Math.max(values.rotation, values.movement)
    if (sheet.open || force < (p ? 0.045 : 0.42)) return end(remote)
    const x = hand ? hand.x : enabled('motion') ? values.roll : values.light
    const y = hand ? hand.y : 0.8 - 0.68 * force
    const strength = Math.min(1, 1.25 * Math.sqrt(force))
    if (p) {
      p.strength = strength
      const ease = hand ? 1 : 1 - Math.exp(-(now - p.moved) / 36)
      move(p, p.x + (x - p.x) * ease, p.y + (y - p.y) * ease, force, now)
    } else start(remote, x, y, force, strength)
  }

  function frame(now) {
    if (sensors.sessions.size) {
      values = sensors.read()
      const activity = {
        motion: Math.max(Math.abs(values.tilt - 0.5) * 2, values.rotation, Math.abs(values.roll - 0.5) * 2),
        camera: values.hand?.closed ? 1 : Math.max(2 * Math.abs(values.light - 0.5), values.movement),
      }
      for (const key of sensors.sessions.keys()) {
        buttons[key].style.setProperty('--amount', Math.max(0.08, activity[key]))
      }
      cameraGuide.hidden = !values.hand
      if (values.hand) {
        locate({ ...values.hand, marker: cameraGuide })
        cameraGuide.classList.toggle('pinch', values.hand.closed)
      }
    } else if (playing.has(remote) || values !== neutral) {
      end(remote)
      values = neutral
    }
    const motion = enabled('motion')
    mapped = motion ? motionControls(values, settings.motion) : values
    if (motion) panel.draw(now, mapped)
    const depth = mapped.lfo || 0, rate = mapped.rate || 0
    if (instrument.node && (depth !== modDepth || Math.abs(rate - modRate) > 0.001)) {
      instrument.send({ type: 'modulation', depth, rate })
      modDepth = depth
      modRate = rate
    }
    if (values !== neutral) handsFree(now)
    const points = []
    let pressure = 0
    for (const p of playing.values()) {
      render(p, 'move', now)
      pressure = Math.max(pressure, p.pressure)
      points.push({
        id: p.id,
        index: p.index,
        x: p.x,
        y: p.y,
        intensity: p.intensity,
        vibrato: p.vibrato,
        start: p.start,
      })
    }
    while (tails.length && now - tails[0].end > 620) tails.shift()
    for (const p of tails) points.push({ ...p, intensity: p.intensity * Math.exp((p.end - now) / 133) })
    if (!sheet.open) creature.draw(now, points, { ...values, pressure, ...instrument.listen() })
    requestAnimationFrame(frame)
  }
  const neutral = sensors.read()
  requestAnimationFrame(frame)
  return { rekey, releaseAll, voice, stopPreview, closeMotion: panel.close }
}
