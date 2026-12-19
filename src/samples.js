// The identical 32 kHz signed stereo recordings ship with the app and the PWA.
// Load the playing register first. Never fetch or decode on the audio thread.
export const banks = {
  piano: [33, 36, 39, 42, 45, 48, 51, 54, 57, 60, 63, 66, 69, 72, 75, 78, 81, 84],
  cello: [36, 40, 43, 47, 50, 53, 57, 60, 64, 67, 71, 74, 77],
  harp: [38, 41, 45, 48, 52, 55, 59, 62, 65, 69, 72, 76, 79, 83],
  flute: [60, 64, 69, 72, 76, 81, 84],
}

// Generated with node training/loops.mjs. Strides are in stereo frames.
export const loops = {
  cello: {36:55096,40:60556,43:50588,47:79950,50:51247,53:79933,57:60923,60:71428,64:67191,67:54488,71:57541,74:75062,77:52023},
  flute: {60:49682,64:53243,69:50197,72:64455,76:71733,81:57709,84:56944},
}

export function samplePath(bank, midi) {
  return bank === 'piano' ? '/piano/' + midi + '.pcm' : '/acoustic/' + bank + midi + '.pcm'
}

export async function loadSample(bank, midi) {
  const response = await fetch(samplePath(bank, midi))
  if (!response.ok) throw Error('Missing ' + bank + ' ' + midi)
  const buffer = await response.arrayBuffer()
  if (buffer.byteLength !== (bank === 'piano' ? 1024000 : 512000)) throw Error('Incomplete recording')
  return { type: 'sample', bank, midi, loop: loops[bank]?.[midi], pcm: new Int16Array(buffer) }
}

export class Library {
  constructor(report) {
    this.report = report
    this.pending = []
    const jobs = []
    for (const [bank, notes] of Object.entries(banks)) {
      for (const midi of notes) {
        const distance = Math.abs(midi - (bank === 'flute' ? 66 : 54))
        jobs.push({ bank, midi, priority: distance + (bank === 'piano' ? 0 : 7) })
      }
    }
    jobs.sort((a, b) => a.priority - b.priority)
    // Cap concurrent requests so the worklet and sensor modules can still load.
    const load = async () => {
      while (jobs.length) {
        const { bank, midi } = jobs.shift()
        try {
          const sample = await loadSample(bank, midi)
          if (this.port) this.transfer(sample)
          else this.pending.push(sample)
        } catch {
          if (!this.failed) this.report('Some recordings are unavailable. Reload to retry.')
          this.failed = true
        }
      }
    }
    this.first = loadSample('piano', 48).then(sample => {
      if (this.port) this.transfer(sample)
      else this.pending.push(sample)
    }).catch(() => this.report('Piano recording unavailable. Reload to retry.'))
    jobs.splice(jobs.findIndex(j => j.bank === 'piano' && j.midi === 48), 1)
    load()
    load()
  }

  transfer(sample) {
    this.port.postMessage(sample, [sample.pcm.buffer])
  }

  async connect(port) {
    await Promise.race([this.first, new Promise(resolve => setTimeout(resolve, 80))])
    this.port = port
    for (const sample of this.pending) this.transfer(sample)
    this.pending.length = 0
  }
}
