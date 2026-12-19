import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const worker = readFileSync(new URL('../offline.js', import.meta.url), 'utf8')
const config = { cache: 'instruphone-123456789abc', urls: ['/index.html', '/voice.js'] }
const origin = 'https://instrument.example'

function simulate() {
  const handlers = {}
  const events = []
  const keys = [
    config.cache,
    'instruphobe-8c0274d7c9f2',
    'instruphone-0123456789ab',
    'instruphobe-recordings',
    'instruphone-takes',
    'other-0123456789ab',
  ]
  const cache = {
    async addAll(requests) {
      assert.deepEqual(
        requests.map((r) => new URL(r.url).pathname),
        config.urls,
      )
      assert.ok(requests.every((r) => r.cache === 'reload'))
      events.push('cached')
    },
    match: (path) => 'new build ' + path,
  }
  vm.runInNewContext(worker, {
    config,
    URL,
    Request: class extends Request {
      constructor(path, options) {
        super(new URL(path, origin), options)
      }
    },
    self: {
      location: { origin },
      addEventListener: (type, handler) => {
        handlers[type] = handler
      },
      skipWaiting: () => events.push('skip'),
      clients: { claim: () => events.push('claim') },
    },
    caches: {
      async open(key) {
        assert.equal(key, config.cache)
        return cache
      },
      keys: () => keys,
      delete: (key) => events.push('delete ' + key),
    },
  })
  function run(type, request) {
    let result
    const capture = (promise) => {
      result = promise
    }
    handlers[type]({ request, waitUntil: capture, respondWith: capture })
    return result
  }
  return { cache, events, run }
}

test('replace both generations of app cache without reloading open pages or touching takes', async () => {
  const { events, run } = simulate()
  await run('install')
  await run('activate')
  assert.deepEqual(events, [
    'cached',
    'skip',
    'delete instruphobe-8c0274d7c9f2',
    'delete instruphone-0123456789ab',
    'claim',
  ])
  assert.equal(await run('fetch', new Request(origin)), 'new build /index.html')
  assert.equal(await run('fetch', new Request(origin + '/voice.js')), 'new build /voice.js')
})

test('a failed download leaves the previous installation active', async () => {
  const { cache, events, run } = simulate()
  cache.addAll = async () => {
    throw Error('offline')
  }
  await assert.rejects(run('install'), /offline/)
  assert.deepEqual(events, [])
})
