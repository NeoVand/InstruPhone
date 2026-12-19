// Optional browser suite. Build the app with npm run build first.
// Run with node tests/mobile.cjs [chromium|webkit] and Playwright available.
const { chromium, webkit } = require('playwright')
const assert = require('node:assert/strict')
const engine = process.argv[2] === 'webkit' ? webkit : chromium
const executablePath = engine === chromium ? process.env.CHROME : process.env.WEBKIT
const options = executablePath ? { executablePath } : {}

async function main() {
  const browser = await engine.launch(options)
  const { appServer } = await import('../server.js')
  const server = appServer(true)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  try {
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
    })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(5500)
    await page.goto(origin)
    const tap = (sel) => page.locator(sel).tap()
    const count = (sel) => page.locator(sel).count()
    await page.waitForSelector('.key')
    assert.equal(await count('.key'), 6)
    await page.waitForFunction(async () => Boolean(navigator.serviceWorker.controller))
    await tap('#record')
    await page.waitForSelector('#record.active')
    await page.mouse.move(45, 395)
    await page.mouse.down()
    await page.waitForTimeout(120)
    assert.equal(await page.innerText('.key.pressed'), 'C3')
    await page.mouse.move(235, 311, { steps: 5 })
    await page.waitForTimeout(100)
    assert.equal(await page.innerText('.key.pressed'), 'G3')
    await page.keyboard.down('a')
    await page.keyboard.down('d')
    assert.equal(await count('.key.pressed'), 3)
    await page.waitForTimeout(250)
    await page.mouse.up()
    await page.keyboard.up('a')
    await page.keyboard.up('d')
    assert.equal(await count('.finger'), 0)
    await tap('#record')
    await page.waitForSelector('audio')
    const wav = await page.evaluate(async () => {
      const response = await fetch(document.querySelector('audio').src)
      const data = await response.arrayBuffer()
      const samples = new Int16Array(data, 44)
      return {
        length: samples.length,
        peak: samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0),
      }
    })
    assert.ok(wav.peak > 1000 && wav.peak < 32767 && wav.length > 20000)
    console.log('Slide + chord recorded', wav)
    await tap('#close')
    await tap('#next')
    assert.equal(await page.innerText('#preset'), 'Flux')
    await tap('#preset')
    await tap('[data-voice="2"]')
    await tap('#scale-button')
    await tap('[data-root="2"]')
    await tap('[data-scale="Minor"]')
    await tap('[data-octave="1"]')
    await tap('[data-chords]')
    assert.equal(await page.getAttribute('[data-chords]', 'aria-pressed'), 'true')
    await tap('[data-close]')
    assert.equal(await count('.key'), 8)
    assert.equal(await page.innerText('.key:first-child'), 'D4')
    assert.match(await page.innerText('#scale-button'), /Chords/)
    await page.keyboard.down('a')
    await tap('#next')
    assert.equal(await page.innerText('#preset'), 'Harp')
    assert.equal(await count('.key.pressed'), 1)
    await page.keyboard.up('a')
    await tap('[data-dialog="settings"]')
    await tap('#mute')
    assert.equal(await page.inputValue('#volume'), '0')
    await tap('#mute')
    assert.equal(await page.inputValue('#volume'), '80')
    await page.locator('#response').fill('155')
    assert.equal(await page.innerText('#response-value'), '155%')
    await page.locator('#space').fill('65')
    assert.equal(await page.innerText('#amount'), '65%')
    await tap('#close')
    await tap('[data-input="touch"]')
    await page.mouse.move(40, 334)
    await page.mouse.down()
    assert.equal(await count('.finger'), 0)
    await page.mouse.up()
    await tap('[data-input="touch"]')
    await page.waitForSelector('[data-input="touch"][aria-pressed="true"]')
    // Stop the actual origin. Browser network emulation sometimes short-circuits
    // service worker navigation before it gets to the cache in WebKit.
    server.close()
    server.closeAllConnections()
    await page.reload()
    await page.waitForSelector('.key')
    await tap('#record')
    await page.waitForSelector('#record.active')
    await page.touchscreen.tap(122, 402)
    await page.waitForTimeout(200)
    await tap('#record')
    await page.waitForSelector('audio')
    const peak = await page.evaluate(async () => {
      const response = await fetch(document.querySelector('audio').src)
      return new Int16Array(await response.arrayBuffer(), 44).reduce(
        (peak, sample) => Math.max(peak, Math.abs(sample)),
        0,
      )
    })
    assert.ok(peak > 500)
    await tap('#close')

    console.log('Offline reopen and touch passed, peak', peak)
    for (const [width, height] of [
      [320, 568],
      [375, 667],
      [390, 844],
      [844, 390],
      [568, 320],
      [768, 1024],
      [820, 620],
      [880, 620],
      [1024, 768],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(100)
      const fits = await page.evaluate(() => {
        const rect = (el) => el.getBoundingClientRect()
        const controls = [...document.querySelectorAll('header button, footer button')]
        const overlaps = (r, s) => r.x < s.right && r.right > s.x && r.y < s.bottom && r.bottom > s.y
        return (
          controls.every(
            (el) =>
              rect(el).right <= innerWidth + 1 &&
              rect(el).bottom <= innerHeight + 1 &&
              controls.every((other) => other === el || !overlaps(rect(el), rect(other))),
          ) && rect(document.querySelector('#field')).height >= 120
        )
      })
      assert.ok(fits, 'controls must fit ' + width + 'x' + height)
    }
    assert.deepEqual(errors, [])
    console.log(engine.name(), 'passed')
  } finally {
    if (server.listening) server.close()
    await browser.close()
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
