import { icon, loadIcons } from './icons.js'
import { voices, scales, names } from './music.js'
import { onPress } from './contact.js'
import { motionDefaults } from './motion.js'
import { Instrument } from './audio.js'
import { performanceSurface } from './play.js'

const $ = (selector) => document.querySelector(selector)
const settings = { voice: 0, scale: 'Pentatonic', root: 0, octave: 0, volume: 80, space: 38, response: 100, motion: motionDefaults(), chords: false }
const sheet = $('#sheet')
const body = $('#sheet-body')
const record = $('#record')
let notice, timer, startTime, takeURL, takeFile

function toast(text) {
  clearTimeout(notice)
  const el = $('#toast')
  el.textContent = text
  el.classList.toggle('visible', Boolean(text))
  notice = setTimeout(() => el.classList.remove('visible'), 3500)
}

loadIcons()
const synth = new Instrument(settings, toast)
const surface = performanceSurface(synth, settings, toast)
let unmuted = settings.volume

function changeVoice(i) {
  settings.voice = (i + voices.length) % voices.length
  const name = voices[settings.voice][0]
  $('#preset span').textContent = name
  $('#preset').setAttribute('aria-label', 'Choose voice, ' + name)
  document.documentElement.dataset.voice = voices[settings.voice][3]
  synth.configure()
  surface.voice()
}

onPress($('#prev'), () => changeVoice(settings.voice - 1))
onPress($('#next'), () => changeVoice(settings.voice + 1))

function setVolume(volume) {
  settings.volume = volume
  if (volume) unmuted = volume
  $('#volume').value = volume
  $('#volume').style.setProperty('--fill', volume + '%')
  $('#mute').innerHTML = icon(volume ? 'speaker' : 'muted')
  $('#mute').setAttribute('aria-label', volume ? 'Mute' : 'Unmute')
  $('#sound').innerHTML = icon(volume ? 'settings' : 'muted')
  $('#sound').setAttribute('aria-label', volume ? 'Sound settings' : 'Sound settings, muted')
  synth.volume()
}

function guide() {
  const rows = [
    [
      'touch',
      'Touch',
      'Touch lightly for a soft note. Flatten a fingertip to swell and brighten it. Slide up for more power, sideways to change notes. Tap the scale name to play whole chords with one finger.',
    ],
    [
      'motion',
      'Motion',
      'Tip the phone to sweep a gentle filter. Tap the effect beside the scale for cutoff and depth, a pulsing LFO or pitch bend. Tap Recenter to set your current grip as neutral.',
    ],
    [
      'camera',
      'Camera',
      'Wave over the front camera to layer a high octave over a held note. Shade the lens to soften the sound.' +
        (window.webkit?.messageHandlers?.hand
          ? ' Show your palm. When the ring appears, pinch thumb and index finger and move sideways to play. Open to release.'
          : ''),
    ],
  ]
  return (
    rows
      .map(
        ([key, title, copy]) =>
          `<div class="tip">${icon(key)}<div><h3>${title}</h3><p>${copy}</p></div></div>`,
      )
      .join('') +
    `<div class="more"><h3>Hands free</h3><p>Switch off Touch to let motion or a wave of your hand play notes.</p>
    <h3>Playing on a keyboard</h3><p>Start at A and play across the middle row. Use Z, X, C and V for extra notes on wider scales. Hold Shift for brighter notes.</p>
    <h3>On your device</h3><p>Sensor data stays on this device. Record captures up to two minutes of instrument audio. Save your take before recording again.</p>
    <h3>Recordings behind the voices</h3>
    <p>Salamander Grand Piano by Alexander Holm, adapted from Tone.js under CC BY 3.0. Cello, harp and flute from Versilian Studios Chamber Orchestra 2 Community Edition, CC0.</p></div>`
  )
}

function chooseVoice() {
  return voices
    .map(
      (
        [title, copy, , palette],
        index,
      ) => `<button class="option" data-voice="${index}" aria-pressed="${index === settings.voice}">
    <i class="swatch swatch-${palette}"></i><span><strong>${title}</strong><small>${copy}</small></span>${icon('check')}</button>`,
    )
    .join('')
}

function tuning() {
  return `<h3>Root note</h3><div class="roots">${names.map((name, index) => `<button data-root="${index}">${name}</button>`).join('')}</div>
    <h3>Scale</h3><div class="scales">${Object.keys(scales)
      .map((name) => `<button class="pill" data-scale="${name}">${name}</button>`)
      .join('')}</div>
    <div class="setting"><h3>Octave</h3><div class="stepper"><button data-octave="-1" aria-label="Octave down">${icon('minus')}</button><output id="octave"></output><button data-octave="1" aria-label="Octave up">${icon('plus')}</button></div></div>
    <div class="setting"><h3>One-finger chords</h3><button class="pill" data-chords aria-label="One-finger chords"></button></div>
    <p>Each string plays three notes in this scale. Hold up to two chords at once.</p>
    <button class="pill dark full" data-close>Done</button>`
}

function syncTuning() {
  $('#scale-button span').textContent = names[settings.root] + ' ' + settings.scale + (settings.chords ? ' · Chords' : '')
  $('[data-chords]').textContent = settings.chords ? 'On' : 'Off'
  $('[data-chords]').setAttribute('aria-pressed', settings.chords)
  $('#scale-button').setAttribute('aria-label', 'Choose scale, ' + $('#scale-button span').textContent)
  for (const prop of ['scale', 'root']) {
    for (const button of body.querySelectorAll('[data-' + prop + ']')) {
      button.setAttribute('aria-pressed', button.dataset[prop] === String(settings[prop]))
    }
  }
  $('#octave').textContent = (settings.octave > 0 ? '+' : '') + settings.octave
  for (const button of body.querySelectorAll('[data-octave]')) {
    button.disabled = Number(button.dataset.octave) === settings.octave
  }
}

function sound() {
  return `<div class="setting"><h3>Volume</h3><button id="mute"></button></div>
    <input type="range" min="0" max="100" id="volume" aria-label="Volume" />
    <label for="space" class="setting"><h3>Reverb</h3><output id="amount">${settings.space}%</output></label>
    <input id="space" type="range" min="0" max="100" value="${settings.space}" style="--fill:${settings.space}%">
    <label for="response" class="setting"><h3>Touch response</h3><output id="response-value">${settings.response}%</output></label>
    <input id="response" type="range" min="0" max="200" value="${settings.response}" style="--fill:${settings.response / 2}%">
    <p>A wider fingertip makes a fuller note. Set to zero to use height alone.</p>
    <div class="setting"><h3>Recordings</h3></div>
    ${takeURL ? '<button class="pill full" data-take>Last recording</button>' : '<p>Tap the red dot to record up to two minutes. Tap again to listen and save a WAV file.</p>'}
    <button class="full guide" data-guide>How to play ${icon('right')}</button>
    <button class="pill dark full" data-close>Done</button>`
}

function recording() {
  return `<audio aria-label="Your recording" controls src="${takeURL}"></audio>
    <p>Save this take before you record again or close InstruPhone.</p>
    <div class="export"><a class="pill dark" download="${takeFile.name}" href="${takeURL}">${icon('download')}Save WAV</a>
    ${navigator.canShare?.({ files: [takeFile] }) ? `<button id="share" class="pill">${icon('share')}Share</button>` : ''}</div>`
}

const panels = {
  voices: ['Choose a voice', chooseVoice],
  scale: ['Key & scale', tuning],
  settings: ['Sound settings', sound],
  guide: ['How to play', guide],
  take: ['Your recording', recording],
}

function openPanel(name) {
  surface.closeMotion()
  surface.releaseAll()
  const [title, render] = panels[name]
  $('#sheet-title').textContent = title
  body.innerHTML = render()
  if (name === 'scale') syncTuning()
  if (name === 'settings') {
    setVolume(settings.volume)
    $('#volume').oninput = e => setVolume(+e.target.value)
    $('#mute').onclick = () => setVolume(settings.volume ? 0 : unmuted)
    $('#response').oninput = e => {
      settings.response = +e.target.value
      e.target.style.setProperty('--fill', settings.response / 2 + '%')
      $('#response-value').textContent = settings.response + '%'
    }
    $('#space').oninput = (e) => {
      settings.space = +e.target.value
      e.target.style.setProperty('--fill', settings.space + '%')
      $('#amount').textContent = settings.space + '%'
      synth.configure()
    }
  }
  if ($('#share'))
    $('#share').onclick = async () => {
      try {
        await navigator.share({ files: [takeFile] })
      } catch (err) {
        if (err.name !== 'AbortError') $('dialog p').textContent = 'Sharing failed. Try Save WAV instead.'
      }
    }
  if (!sheet.open) sheet.showModal()
  body.scrollTop = 0
}

for (const button of document.querySelectorAll('[data-dialog]'))
  button.onclick = () => openPanel(button.dataset.dialog)
$('#close').onclick = () => sheet.close()
sheet.onclose = () => {
  body.replaceChildren()
}
sheet.onclick = (e) => {
  if (e.target === sheet) {
    const b = sheet.getBoundingClientRect()
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      sheet.close()
  }
}
body.onclick = (e) => {
  const button = e.target.closest('button')
  if (!button) return
  const data = button.dataset
  if ('close' in data) return sheet.close()
  if ('guide' in data) return openPanel('guide')
  if ('voice' in data) {
    changeVoice(+data.voice)
    sheet.close()
  } else if ('take' in data) openPanel('take')
  else if ('root' in data || 'scale' in data || 'octave' in data || 'chords' in data) {
    if ('chords' in data) settings.chords = !settings.chords
    if ('root' in data) settings.root = +data.root
    if ('scale' in data) settings.scale = data.scale
    if ('octave' in data) settings.octave += +data.octave
    syncTuning()
    surface.rekey()
  }
}

function clock() {
  const seconds = Math.floor((performance.now() - startTime) / 1000)
  if (seconds >= 120) return stopTake()
  $('#record span:last-child').textContent =
    String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
}

async function stopTake() {
  if (!timer) return
  clearInterval(timer)
  timer = null
  record.disabled = true
  record.classList.remove('active')
  record.setAttribute('aria-label', 'Record performance')
  $('#record span:last-child').textContent = 'Record'
  try {
    const blob = await synth.recorder.stop()
    if (takeURL) URL.revokeObjectURL(takeURL)
    const name = 'InstruPhone-' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.wav'
    takeFile = new File([blob], name, { type: blob.type })
    takeURL = URL.createObjectURL(takeFile)
    openPanel('take')
  } catch {
    toast('Could not finish the recording. Try a longer take.')
  } finally {
    record.disabled = false
  }
}
record.onclick = async () => {
  if (timer) return stopTake()
  if (!settings.volume) return toast('Turn up the volume before recording.')
  record.disabled = true
  try {
    surface.stopPreview()
    synth.unlock()
    await synth.ready
    if (!synth.node) return
    await synth.recorder.start()
    startTime = performance.now()
    record.classList.add('active')
    record.setAttribute('aria-label', 'Stop recording')
    timer = setInterval(clock, 200)
    clock()
    if (document.hidden) stopTake()
  } catch {
    toast('Recording unavailable. Play a note, then try again.')
  } finally {
    record.disabled = false
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopTake()
})

if ('serviceWorker' in navigator && document.querySelector('meta[name="offline"]')) {
  navigator.serviceWorker
    .register('/offline.js', { updateViaCache: 'none' })
    .catch(() => toast('Offline mode unavailable. Keep this page open to play.'))
}
