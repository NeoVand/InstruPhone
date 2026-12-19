// Only run on request from a Debug build. Neither sensor input nor speakers
// are required. The only connection to the output is capture.js's silent tap.
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
// didFinish can arrive before WebKit has finished running ES modules.
for (let i = 0; i < 100 && !document.querySelector('.key'); i++) await wait(30)
const result = {
  secure: isSecureContext,
  keys: document.querySelectorAll('.key').length,
  cameraAPI: !!navigator.mediaDevices?.getUserMedia,
  contactBridge: window.instruContactBridge === true && typeof window.instruContacts === 'function',
  motionAPI: !!window.DeviceMotionEvent,
  metal: document.documentElement.classList.contains('metal'),
  handBridge: !!window.webkit?.messageHandlers?.hand,
}
let worker
try {
  worker = new Worker('/src/paint.js', { type: 'module' })
  const canvas = document.createElement('canvas').transferControlToOffscreen()
  const ack = new Promise(resolve => {
    worker.onmessage = event => resolve(Number.isFinite(event.data))
    worker.onerror = () => resolve(false)
  })
  worker.postMessage({ canvas }, [canvas])
  worker.postMessage({ size: [160, 320, 1] })
  worker.postMessage({ frame: [16, [], 0, false] })
  result.worker = await Promise.race([ack, wait(3000).then(() => false)])
} catch (error) {
  result.workerError = String(error)
} finally {
  worker?.terminate()
}

const context = new AudioContext()
try {
  context.resume().catch(() => {})
  const { Recorder } = await import(location.origin + '/src/recorder.js')
  await context.audioWorklet.addModule('/voice.js')
  const synth = new AudioWorkletNode(context, 'instru-voice', {
    numberOfInputs: 0, outputChannelCount: [2],
  })
  const { loadSample } = await import(location.origin + '/src/samples.js')
  const { wave } = await import(location.origin + '/src/partials.js')
  const { voices } = await import(location.origin + '/src/music.js')
  for (const [bank, key] of [['piano', 54], ['cello', 53], ['harp', 52], ['flute', 64]]) {
    const sample = await loadSample(bank, key)
    synth.port.postMessage(sample, [sample.pcm.buffer])
  }
  const recorder = new Recorder(context, synth)
  result.peaks = {}
  let wav
  for (const [name, , index] of voices) {
    const freq = 164.814
    const table = index >= 8 ? wave(index, freq, 0.08, 0.48, context.sampleRate) : null
    synth.port.postMessage({ type: 'panic' })
    synth.port.postMessage({ type: 'preset', index })
    await recorder.start()
    synth.port.postMessage({ type: 'on', freq, id: 1, table })
    await wait(180)
    const take = await recorder.stop()
    const signal = new Int16Array(await take.arrayBuffer(), 44)
    result.peaks[name] = signal.reduce((a,b) => Math.max(a, Math.abs(b)), 0)
    if (!wav) wav = take
  }
  const { renderStats } = await import(location.origin + '/src/creature.js')
  const baseline = { ...renderStats }
  const then = performance.now()
  await wait(750)
  const count = renderStats.frames - baseline.frames
  result.paintFPS = Math.round(count * 1000 / (performance.now() - then))
  result.paintMs = Math.round((renderStats.workMs - baseline.workMs) / Math.max(1, count))
  result.paintScale = renderStats.scale
  result.audio = context.state
  const bytes = await wav.arrayBuffer()
  result.channels = new DataView(bytes).getUint16(22, true)
  result.bytes = bytes.byteLength
  result.peak = new Int16Array(bytes, 44).reduce((a, b) => Math.max(a, Math.abs(b)), 0)
  if (checkExport) {
    const link = document.createElement('a')
    link.download = 'InstruPhone-01.wav'
    link.href = URL.createObjectURL(wav)
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 5000)
  }
} catch (error) {
  result.audioError = String(error)
} finally {
  context.close()
}
return JSON.stringify(result)
