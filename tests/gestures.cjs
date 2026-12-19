const { chromium } = require('playwright')
const assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  try {
    const p = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 393, height: 852 },
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.addInitScript(() => {
      // Headless browsers cannot answer the interactive motion prompt.
      if (window.DeviceMotionEvent?.requestPermission)
        DeviceMotionEvent.requestPermission = async () => 'granted'
      // Match the iOS Vision bridge. Feed it the simulated camera stream,
      // returning palm-relative distances controlled by this test.
      window.webkit = { messageHandlers: { hand: {
        postMessage: async jpeg => jpeg.startsWith('/9j/') ? window.testPose : null,
      } } }
    })
    p.setDefaultTimeout(4200)
    await p.goto('http://localhost:3000')
    const tap = (key) => p.locator('[data-input="' + key + '"]').tap()
    const state = (key, s) => p.waitForSelector('[data-input="' + key + '"][aria-pressed="' + s + '"]')
    assert.equal(await p.locator('[data-input]').count(), 3)
    await tap('camera')
    await state('camera', true)
    await tap('motion')
    await p.waitForSelector('[data-input="motion"][data-state="pending"]')
    const motion = () =>
      p.evaluate(() => {
        const ev = new Event('devicemotion')
        ev.accelerationIncludingGravity = { x: 0, y: 2, z: 9 }
        ev.rotationRate = { alpha: 140, beta: 60, gamma: 0 }
        window.dispatchEvent(ev)
      })
    await motion()
    await state('motion', true)
    await p.locator('#assignment').tap()
    assert.equal(await p.locator('#depth').inputValue(), '32')
    assert.equal(await p.locator('#control').inputValue(), '50')
    await p.locator('[data-mode="LFO"]').tap()
    await p.locator('#depth').fill('40')
    await p.locator('#control').fill('2.5')
    assert.equal(await p.innerText('#control-value'), '2.5 Hz')
    await p.locator('[data-mode="Pitch"]').tap()
    assert.equal(await p.innerText('#depth-value'), '±40¢')
    await p.locator('#center').tap()
    await motion()
    await p.locator('[data-mode="LFO"]').tap()
    assert.equal(await p.locator('#depth').inputValue(), '40')
    await p.locator('#motion-close').tap()
    assert.equal(await p.innerText('#assignment'), 'LFO')
    await p.evaluate(() => { window.testPose = [0.34, 0.55, 0.95] })
    await p.waitForSelector('#hand:visible')
    await p.evaluate(() => { window.testPose = [0.34, 0.55, 0.18] })
    await p.waitForSelector('.key.pressed')
    assert.equal(await p.innerText('.key.pressed'), 'D3')
    await p.evaluate(() => { window.testPose = [0.68, 0.5, 0.21] })
    await p.waitForFunction(() => document.querySelector('.key.pressed')?.textContent === 'A3')
    await p.evaluate(() => { window.testPose = null })
    await p.waitForSelector('.pressed', { state: 'detached' })
    console.log('Camera pinch, slide and tracking loss passed')
    await tap('camera')
    await tap('touch')
    await state('touch', false)
    await motion()
    await p.waitForSelector('.pressed')
    await p.waitForSelector('.pressed', { state: 'detached' })
    console.log('All sensors and hands-free passed')
    await tap('motion')
    await state('motion', false)
    await tap('touch')
    await state('touch', true)
    const cdp = await p.context().newCDPSession(p)
    const dispatch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    const contacts = [
      { x: 34, y: 375, id: 1 },
      { x: 157, y: 409, id: 2 },
      { x: 220, y: 329, id: 3 },
    ]
    const arrow = await p.locator('#next').boundingBox()
    const second = { x: arrow.x + arrow.width / 2, y: arrow.y + arrow.height / 2, id: 4 }
    await dispatch('touchStart', [contacts[0]])
    await p.evaluate(() => window.instruContacts([[4,34,375,23]]))
    await p.waitForTimeout(110)
    const force = () => p.locator('.finger').evaluate(el => parseFloat(el.style.getPropertyValue('--force')))
    const before = await force()
    await p.evaluate(() => window.instruContacts([[4,34,375,43]]))
    await p.waitForTimeout(130)
    assert.ok(await force() > before + .2)
    await p.evaluate(() => window.instruContacts([]))
    await dispatch('touchStart', [contacts[0], second])
    await dispatch('touchEnd', [second])
    await p.waitForTimeout(180)
    assert.equal(await p.innerText('#preset'), 'Flux')
    assert.equal(await p.innerText('.key.pressed'), 'C3')
    await dispatch('touchEnd', [])
    console.log('Second finger switched voice over a sustained note')
    await dispatch('touchStart', contacts)
    console.log(await p.locator('.pressed').allTextContents())
    assert.equal(await p.locator('.pressed').count(), 3)
    contacts[0].y -= 40
    contacts[2].x += 80
    await dispatch('touchMove', contacts)
    await p.waitForTimeout(100)
    console.log(await p.locator('.pressed').allTextContents())
    assert.equal(await p.locator('.pressed').last().innerText(), 'A3')
    await dispatch('touchEnd', [])
    assert.equal(await p.locator('.pressed').count(), 0)
    console.log('Three-finger chord and legato slide passed.')
    await p.evaluate(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(new DOMException('Denied', 'NotAllowedError'))
    })
    await tap('camera')
    await p.waitForSelector('[data-input="camera"][data-state="error"]')
    console.log(await p.locator('#toast').textContent())
    assert.match(await p.locator('#toast').textContent(), /denied/)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
})()
