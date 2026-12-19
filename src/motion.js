import { onPress } from './contact.js'

// One assignment at a time. The default never changes pitch or starts a note.
export function motionDefaults() {
  return { mode: 'Filter', Filter: 32, LFO: 26, Pitch: 20, cutoff: 50, rate: 1.4 }
}

export function motionControls(values, control) {
  const tilt = values.tilt * 2 - 1
  const roll = values.roll * 2 - 1
  const result = { ...values, tilt: 0.5, roll: 0.5, rotation: 0 }
  if (!control) return result
  const { mode, rate, cutoff } = control
  const depth = control[mode] / 100
  if (mode === 'Pitch') {
    // Fine control near center. Limit the full range to a whole tone.
    result.roll += 0.5 * roll * Math.abs(roll) * depth
  } else if (mode === 'LFO') {
    result.lfo = depth
    result.rate = Math.min(10, rate * 2 ** (tilt * 1.25))
  } else {
    result.tilt = Math.max(0, Math.min(1, cutoff / 100 + tilt * 0.5 * depth))
  }
  return result
}

export const technique = {
  Filter: 'Tip to open or soften the filter',
  LFO: 'Tip to change the pulse speed',
  Pitch: 'Roll to bend the pitch',
}

// A nonmodal editor lets a second finger shape the sound of a held note.
export function motionPanel(control, recenter) {
  const get = id => document.getElementById(id)
  const panel = get('motion-panel')
  const trigger = get('assignment')
  const tabs = panel.querySelectorAll('[data-mode]')
  const depth = get('depth')
  const extra = get('control')
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  const trace = get('trace')
  const cursor = get('cursor')

  function show(open) {
    panel.hidden = !open
    if (open) {
      get('field').classList.add('played')
      get('toast').classList.remove('visible')
    }
    trigger.setAttribute('aria-expanded', String(open))
  }

  function update() {
    const { mode } = control
    const speed = mode === 'LFO'
    const pitch = mode === 'Pitch'
    trigger.querySelector('span').textContent = mode
    trigger.setAttribute('aria-label', 'Adjust motion, ' + mode)
    for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.mode === mode))
    get('technique').textContent = technique[mode]
    get('depth-name').textContent = pitch ? 'Range' : 'Depth'
    get('depth-value').textContent = pitch ? '±' + control.Pitch * 2 + '¢' : control[mode] + '%'
    get('control-row').hidden = pitch
    get('control-name').textContent = speed ? 'Rate' : 'Cutoff'
    get('control-value').textContent = speed ? control.rate.toFixed(1) + ' Hz' : control.cutoff + '%'
    depth.value = control[mode]
    extra.min = speed ? 0.2 : 0
    extra.max = speed ? 6 : 100
    extra.step = speed ? 0.1 : 1
    extra.value = speed ? control.rate : control.cutoff
    for (const input of [depth, extra]) {
      const value = (input.value - input.min) / (input.max - input.min)
      input.style.setProperty('--fill', value * 100 + '%')
    }
  }

  let phase = 0, last = 0, drawn
  function draw(now, values) {
    if (panel.hidden || now - last < 32) return
    const { mode } = control
    const speed = mode === 'LFO'
    const pitch = mode === 'Pitch'
    phase = reduce.matches ? 0 : (phase + Math.min(0.05, (now - last) / 1000) * (values.rate || 0)) % 1
    last = now
    const mark = pitch ? values.roll : values.tilt
    const token = mode + mark.toFixed(3)
    if (!speed && token === drawn) return
    drawn = token
    const x = speed ? 0.5 : mark
    const y = t => {
      if (speed) return 20 - 17 * values.lfo * Math.sin(2 * Math.PI * ((t - 0.5) * 2 + phase))
      if (pitch) return 20 - (t - 0.5) * 30
      return 20 + 14 * Math.tanh((t - x) * 10)
    }
    let path = ''
    for (let i = 0; i <= 80; i++) path += (i ? 'L' : 'M') + i * 4 + ' ' + y(i / 80).toFixed(2)
    trace.setAttribute('d', path)
    cursor.setAttribute('cx', 320 * x)
    cursor.setAttribute('cy', y(x))
  }

  for (const tab of tabs) onPress(tab, () => {
    control.mode = tab.dataset.mode
    update()
  })
  depth.oninput = () => { control[control.mode] = +depth.value; update() }
  extra.oninput = () => { control[control.mode === 'LFO' ? 'rate' : 'cutoff'] = +extra.value; update() }
  onPress(trigger, () => show(panel.hidden))
  onPress(get('motion-close'), () => show(false))
  onPress(get('center'), () => {
    recenter()
    get('center').textContent = 'Centered'
    setTimeout(() => { get('center').textContent = 'Recenter' }, 850)
  })
  document.addEventListener('keydown', e => { if (e.key === 'Escape') show(false) })
  update()
  return {
    draw,
    setEnabled(on) {
      trigger.hidden = !on
      if (!on) show(false)
    },
    close() { show(false) },
  }
}
