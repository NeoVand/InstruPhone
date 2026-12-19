import { Recorder } from './recorder.js'
import { Library } from './samples.js'
import { wave } from './partials.js'
import { voices } from './music.js'
import { Hearing } from './hearing.js'

// Fetch the small worklet in advance. Audio output is only created on demand.
// A site that disallows blob modules can still load the same file directly.
let moduleURL = '/voice.js'
fetch(moduleURL)
  .then((response) => {
    if (response.ok && response.headers.get('Content-Type')?.includes('javascript')) {
      return response.blob().then((blob) => {
        moduleURL = URL.createObjectURL(blob)
      })
    }
  })
  .catch(() => {})

export class Instrument {
  constructor(settings, onError) {
    this.settings = settings
    this.onError = onError
    this.queue = []
    this.hearing = new Hearing()
    this.library = new Library(onError)
    this.spectra = new Map()
    // Some versions of WebKit accept a touch release as user activation
    // even when the initial pointer press could not unlock audio.
    document.addEventListener(
      'touchend',
      () => {
        if (this.context && this.context.state !== 'running') this.resume()
      },
      { passive: true },
    )
  }

  resume() {
    this.context.resume().catch(() => this.onError('Tap again to resume sound.'))
  }

  unlock() {
    if (!this.context) {
      try {
        if (navigator.audioSession) navigator.audioSession.type = 'playback'
      } catch { /* The browser chooses its own audio route. */ }
      const ctx = new AudioContext({ latencyHint: 'interactive' })
      this.context = ctx
      this.output = ctx.createGain()
      this.output.gain.value = this.settings.volume / 100
      this.output.connect(ctx.destination)
      this.hearing.connect(this.output)
      this.recorder = new Recorder(ctx, this.output)
    }
    const ctx = this.context
    if (ctx.state !== 'running') this.resume()
    if (!this.ready) {
      this.ready = this.load(ctx).catch(() => {
        this.ready = null
        this.queue.length = 0
        this.onError(
          window.isSecureContext
            ? 'Audio could not start. Tap a note to retry.'
            : 'Audio needs a secure connection. Open the HTTPS link in Safari.',
        )
      })
    }
    return ctx
  }

  async load(ctx) {
    const url = moduleURL
    try {
      await ctx.audioWorklet.addModule(url)
    } catch (err) {
      if (url === '/voice.js') throw err
      await ctx.audioWorklet.addModule('/voice.js')
    }
    const node = new AudioWorkletNode(ctx, 'instru-voice', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    })
    await this.library.connect(node.port)
    node.onprocessorerror = () => {
      node.disconnect()
      this.library = new Library(this.onError)
      this.node = null
      this.ready = null
      this.onError('Sound was interrupted. Touch a note to restart.')
    }
    this.node = node
    node.connect(this.output)
    this.configure()
    for (const message of this.queue) this.send(message)
    this.queue.length = 0
  }

  configure() {
    if (!this.node) return
    this.send({ type: 'preset', index: voices[this.settings.voice][2] })
    this.send({ type: 'space', value: this.settings.space / 100 })
  }

  volume() {
    if (this.output)
      this.output.gain.setTargetAtTime(this.settings.volume / 100, this.context.currentTime, 0.01)
  }

  // Current post-volume sound, including release tails. Read once per frame.
  listen() {
    return this.hearing.read()
  }

  send(message) {
    if (this.node) {
      const patch = voices[this.settings.voice][2]
      if (message.type === 'off') this.spectra.delete(message.id)
      if (message.type === 'panic') this.spectra.clear()
      if (patch >= 8 && (message.type === 'on' || message.type === 'move')) {
        const age = message.age ?? 0.16
        const last = this.spectra.get(message.id)
        if (message.type === 'on' || last == null || age < last || age - last >= 0.025) {
          const table = wave(patch, message.freq, age, message.morph ?? 0.6, this.context.sampleRate)
          this.spectra.set(message.id, age)
          this.node.port.postMessage({ ...message, table }, [table.buffer])
          return
        }
      }
      this.node.port.postMessage(message)
    } else if (message.type === 'panic') this.queue.length = 0
    else if (this.ready && message.type !== 'move') this.queue.push(message)
  }
}
