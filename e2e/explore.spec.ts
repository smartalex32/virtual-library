import { test, expect, type Page } from '@playwright/test'

// Full Chromium supports pointer lock. The standalone headless shell rejects it.
test.use({ channel: 'chromium', actionTimeout: 25_000 })

// Software WebGL on hosted runners makes each frame slower. Allow time for
// the full journey while keeping individual actions and assertions bounded.
const webglJourneyTimeout = process.env.CI ? 150_000 : 60_000

async function shelve(page: Page) {
  await page.goto('/')
  await page.getByLabel('Book title').fill('Tehanu')
  await page.getByLabel('Author').fill('Ursula K. Le Guin')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Add to library' }).click()
  await page.getByRole('button', { name: /Place on shelf/ }).click()
  await page.getByRole('radio', { name: 'Shelf 2, position 5' }).check()
  await page.getByRole('button', { name: 'Confirm placement' }).click()
  await expect(page.getByText('1 on display')).toBeVisible()
}

test('Explore failure keeps the same saved organizer available and focused', async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof get>) {
      return args[0] === 'webgl2' ? null : get.apply(this, args)
    } as typeof get
  })
  await shelve(page)
  const enter = page.getByRole('button', { name: 'Explore' })
  await enter.click()
  await expect(page.getByRole('region', { name: 'Reading Nook' }).getByRole('alert')).toContainText('3D unavailable')
  await expect(enter).toBeFocused()
  await expect(page.getByRole('img', { name: /Shelf 2, position 5 · Tehanu/ })).toBeVisible()
  await expect(page.getByLabel('Book title')).toBeEditable()
})

test('keyboard travel and picking work offline, and graphics loss returns to the organizer', async ({ page, context }) => {
  test.setTimeout(webglJourneyTimeout)
  await page.setViewportSize({ width: 800, height: 520 })
  await shelve(page)
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  await page.reload()
  const enter = page.getByRole('button', { name: 'Explore' })
  await enter.press('Enter')
  const canvas = page.getByLabel('Reading Nook view')
  await expect(page.getByRole('button', { name: 'Entrance' })).toHaveAttribute('aria-current', 'location', { timeout: 25_000 })
  await expect(canvas).toBeFocused()
  await page.getByRole('button', { name: 'Free look' }).click()
  await expect(page.getByText('Esc to release mouse')).toBeVisible()
  await page.mouse.move(500, 240)
  await page.keyboard.press('Escape')
  await expect(page.getByText('Esc to release mouse')).toBeHidden()
  await page.keyboard.down('w')
  await expect(page.getByRole('button', { name: 'Entrance' })).not.toHaveAttribute('aria-current', 'location')
  await page.keyboard.up('w')
  await page.getByRole('button', { name: 'Bookcase', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Face bookcase' }).press('Enter')
  await canvas.click({ position: { x: 393, y: 231 } })
  await expect(page.getByRole('dialog')).toContainText('Tehanu · Ursula K. Le Guin')
  await expect(page.getByRole('dialog')).toContainText('Shelf 2, position 5')
  await canvas.evaluate(element => (element as HTMLCanvasElement).getContext('webgl2')!
    .getExtension('WEBGL_lose_context')!.loseContext())
  await expect(page.getByRole('region', { name: 'Reading Nook' }).getByRole('alert')).toContainText('3D unavailable')
  await expect(page.getByRole('img', { name: /Shelf 2, position 5 · Tehanu/ })).toBeVisible()
})

test.describe('phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

  async function enterNook(page: Page) {
    test.setTimeout(webglJourneyTimeout)
    await shelve(page)
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    await button('Explore').tap()
    await expect(button('Entrance')).toHaveAttribute('aria-current', 'location', { timeout: 25_000 })
    return { button, touch: await page.context().newCDPSession(page) }
  }

  test('a drag never activates a zone or spine and travel preserves the view', async ({ page }) => {
    const { button, touch } = await enterNook(page)
    async function drag(x: number, y: number, endX: number, endY: number) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: endX, y: endY }] })
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await drag(195, 350, 340, 778)
    await expect(button('Entrance')).toHaveAttribute('aria-current', 'location')
    await button('Bookcase').tap()
    await expect(button('Bookcase')).toHaveAttribute('aria-current', 'location')
    // Still looking down. Travel alone must not rotate the camera to the case.
    await page.touchscreen.tap(187, 392)
    await expect(page.getByRole('dialog')).not.toContainText('Tehanu')
    await button('Face bookcase').tap()
    // Leave and return to the very same spine. Even a zero net turn was a drag.
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 187, y: 392 }] })
    for (const x of [108, 187]) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 392 }] })
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.getByRole('dialog')).not.toContainText('Tehanu')
    await page.touchscreen.tap(187, 392)
    await expect(page.getByRole('dialog')).toContainText('Shelf 2, position 5')
    await button('Bookcase').tap()
    await expect(page.getByRole('dialog')).not.toContainText('Tehanu')
    await button('Zoom in').tap()
    await page.touchscreen.tap(179, 392)
    await expect(page.getByRole('dialog')).toContainText('Tehanu')
    await button('Zoom out').tap()
  })

  test('joystick allows a second thumb to look and stops when Controls opens', async ({ page }) => {
    const { button, touch } = await enterNook(page)
    // Holding the stick must not monopolize touch input. Turn with the other thumb.
    await button('Controls').tap()
    await page.getByLabel('Show joystick').check()
    await button('Done').tap()
    await button('Bookcase').tap()
    await button('Face bookcase').tap()
    const stick = { id: 1, x: 59, y: 637 }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stick] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [stick, { id: 2, x: 170, y: 330 }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [stick, { id: 2, x: 280, y: 330 }] })
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.touchscreen.tap(187, 392)
    await expect(page.getByRole('dialog')).not.toContainText('Tehanu')
    await button('Face bookcase').tap()
    await page.touchscreen.tap(187, 392)
    await expect(page.getByRole('dialog')).toContainText('Tehanu')

    // Opening Controls while walking removes the joystick before touchend.
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...stick, y: 608 }] })
    await expect(button('Bookcase')).not.toHaveAttribute('aria-current', 'location')
    await button('Controls').press('Enter')
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await button('Done').tap()
    await page.setViewportSize({ width: 844, height: 390 })
    await button('Window').tap()
    await expect(button('Window')).toHaveAttribute('aria-current', 'location')
    await button('Face window').tap()
    await expect(button('Window')).toHaveAttribute('aria-current', 'location')
    await button('Armchair').tap()
    await expect(button('Armchair')).toHaveAttribute('aria-current', 'location')
    await button('Organizer').tap()
    await expect(page.getByRole('img', { name: /Shelf 2, position 5 · Tehanu/ })).toBeVisible()
  })
})
