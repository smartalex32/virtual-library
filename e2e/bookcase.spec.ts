import { expect, test, type Page } from '@playwright/test'

test.use({ channel: 'chromium', actionTimeout: 25_000, reducedMotion: 'reduce', viewport: { width: 800, height: 520 } })
const webglJourneyTimeout = process.env.CI ? 150_000 : 60_000

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const plan = (page: Page) => page.getByRole('dialog', { name: 'Floor plan' })
const arrange = (page: Page) => page.getByRole('region', { name: 'Arrange bookcases' })
const tehanu = (page: Page) => page.getByRole('img', { name: /Shelf 2, position 5 · Tehanu/ })
const gifts = (page: Page) => page.getByRole('img', { name: /Shelf 1, position 2 · Gifts/ })

async function shelve(page: Page, title: string, position: string) {
  await page.getByLabel('Book title').fill(title)
  await page.getByLabel('Author').fill('Ursula K. Le Guin')
  await page.getByRole('checkbox', { name: 'I finished this book' }).check()
  await button(page, 'Add to library').click()
  await button(page, `Place on shelf · ${title}`).click()
  await page.getByRole('radio', { name: position }).check()
  await button(page, 'Confirm placement').click()
  await expect(button(page, `Move · ${title}`)).toBeVisible()
}

async function loadBookcase(page: Page) {
  await page.goto('/')
  await shelve(page, 'Tehanu', 'Shelf 2, position 5')
  await shelve(page, 'Gifts', 'Shelf 1, position 2')
}

async function explore(page: Page) {
  await button(page, 'Explore').click()
  await expect(button(page, 'Entrance')).toHaveAttribute('aria-current', 'location', { timeout: 25_000 })
}

/** Walk to the bookcase, face it, and pick the spine in the middle of the view. */
async function expectTehanuInRoom(page: Page) {
  await button(page, 'Bookcase').click()
  await expect(button(page, 'Bookcase')).toHaveAttribute('aria-current', 'location')
  await button(page, 'Face bookcase').click()
  await page.getByLabel('Reading Nook view').click({ position: { x: 393, y: 231 } })
  await expect(page.getByRole('dialog')).toContainText('Tehanu · Ursula K. Le Guin')
  await expect(page.getByRole('dialog')).toContainText('Shelf 2, position 5')
}

test('a loaded bookcase moves from the floor plan and its books follow in both views', async ({ page }) => {
  test.setTimeout(webglJourneyTimeout)
  await loadBookcase(page)
  await expect(page.getByText('Right wall · facing West')).toBeVisible()
  await button(page, 'Floor plan').click()

  // Standing in the entrance is refused before anything is saved.
  await plan(page).getByRole('combobox', { name: 'Facing' }).selectOption('north')
  await plan(page).getByLabel('X position in metres').fill('-0.3')
  await plan(page).getByLabel('Z position in metres').fill('1.165')
  await expect(plan(page).getByText(/^Blocked doorway: .*Entrance door/)).toBeVisible()
  await expect(button(page, 'Confirm move')).toBeDisabled()

  // The same position by keyboard steps, then a tap on the plan, both only previews.
  await plan(page).getByLabel('Place').selectOption('left-front')
  await expect(plan(page).getByText(/^Left wall · facing East\. .*2 books will move with it/)).toBeVisible()
  await button(page, 'Move north 0.10 m').press('Enter')
  await expect(plan(page).getByLabel('Z position in metres')).toHaveValue('0.35')
  const drawing = plan(page).getByRole('img', { name: /Floor plan of the Reading Nook/ })
  const box = (await drawing.boundingBox())!
  await drawing.click({ position: { x: box.width / 2, y: box.height * .9 } })
  await expect(plan(page).getByText(/^Blocked doorway/)).toBeVisible()

  await plan(page).getByLabel('Place').selectOption('front-left')
  await button(page, 'Confirm move').click()
  await expect(plan(page).getByText('Moved Walnut bookcase to Front wall · facing North. 2 books moved with it.')).toBeVisible()
  await button(page, 'Close floor plan').click()
  await expect(button(page, 'Floor plan')).toBeFocused()

  await page.reload()
  await expect(page.getByText('Front wall · facing North')).toBeVisible()
  await expect(tehanu(page)).toBeVisible()
  await expect(gifts(page)).toBeVisible()
  await explore(page)
  await expectTehanuInRoom(page)
})

test('a loaded bookcase moves from inside the room without leaving it', async ({ page }) => {
  test.setTimeout(webglJourneyTimeout)
  await loadBookcase(page)
  await explore(page)
  await page.evaluate(() => {
    document.querySelector('canvas')!.addEventListener('webglcontextlost', () => { document.title = 'lost' })
  })
  await button(page, 'Arrange').click()
  await arrange(page).getByLabel('Place').selectOption('front-right')
  await arrange(page).getByLabel('X position in metres').fill('0')
  await expect(arrange(page).getByText(/^Blocked doorway/)).toBeVisible()
  await expect(button(page, 'Confirm move')).toBeDisabled()

  await arrange(page).getByLabel('Place').selectOption('right-front')
  await button(page, 'Confirm move').click()
  await expect(arrange(page).getByText(/^Moved Walnut bookcase to Right wall · facing West/)).toBeVisible()
  // Escape leaves the arranging mode, not the room.
  await page.keyboard.press('Escape')
  await expect(arrange(page)).toBeHidden()
  await expect(button(page, 'Arrange')).toBeFocused()
  await expectTehanuInRoom(page)
  expect(await page.title()).not.toBe('lost')

  await button(page, 'Organizer').click()
  await expect(tehanu(page)).toBeVisible()
  await expect(gifts(page)).toBeVisible()
  await button(page, 'Floor plan').click()
  await expect(plan(page).getByLabel('Z position in metres')).toHaveValue('0.45')
  await button(page, 'Close floor plan').click()
  await page.getByRole('region', { name: 'Reading Nook' }).getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Shelf change undone.')).toBeVisible()
  await button(page, 'Floor plan').click()
  await expect(plan(page).getByLabel('Z position in metres')).toHaveValue('-1.8')
})

test('removing a loaded bookcase transfers, unshelves or cancels without losing a book', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await loadBookcase(page)
  await button(page, 'Floor plan').click()

  // Cancelling changes nothing.
  await button(page, 'Remove bookcase').click()
  await expect(plan(page).getByText('Walnut bookcase holds 2 books. What should happen to them?')).toBeVisible()
  await expect(button(page, 'Confirm removal')).toBeDisabled()
  await plan(page).getByRole('radio', { name: /Unshelve all 2 books/ }).check()
  await plan(page).getByRole('button', { name: 'Cancel' }).click()
  await button(page, 'Close floor plan').click()
  await expect(tehanu(page)).toBeVisible()
  await expect(gifts(page)).toBeVisible()

  // A second bookcase can take them over exactly where they were.
  await button(page, 'Floor plan').click()
  await button(page, 'Add bookcase').click()
  await plan(page).getByLabel('Place').selectOption('front-left')
  await button(page, 'Confirm new bookcase').click()
  await expect(plan(page).getByText('Added Walnut bookcase 2, Front wall · facing North.')).toBeVisible()
  await plan(page).getByRole('combobox', { name: 'Bookcase' }).selectOption({ index: 0 })
  await button(page, 'Remove bookcase').click()
  await plan(page).getByRole('radio', { name: /Transfer to Walnut bookcase 2.*2 keep the same position/ }).check()
  await button(page, 'Transfer and remove').click()
  await expect(plan(page).getByText('Removed Walnut bookcase. 2 books moved to Walnut bookcase 2.')).toBeVisible()
  await button(page, 'Close floor plan').click()
  await expect(page.getByText('Front wall · facing North')).toBeVisible()
  await expect(tehanu(page)).toBeVisible()
  await expect(gifts(page)).toBeVisible()

  // Unshelving keeps both books in the catalog, and Undo brings the bookcase back.
  await button(page, 'Floor plan').click()
  await button(page, 'Remove bookcase').click()
  await plan(page).getByRole('radio', { name: /Unshelve all 2 books/ }).check()
  await button(page, 'Unshelve and remove').click()
  await button(page, 'Close floor plan').click()
  await expect(page.getByText('No bookcase stands here.')).toBeVisible()
  await expect(page.getByText('0 on display')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Completed books 2' })).toBeVisible()
  await expect(page.getByText('No bookcase', { exact: true })).toHaveCount(2)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Tehanu' })).toBeVisible()
  await button(page, 'Add bookcase').click()
  await button(page, 'Confirm new bookcase').click()
  await button(page, 'Close floor plan').click()
  await page.getByRole('region', { name: 'Reading Nook' }).getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('No bookcase stands here.')).toBeVisible()
})

test('the floor plan shows every control whole on small phones', async ({ page }) => {
  await page.goto('/')
  await button(page, 'Floor plan').click()
  for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height })
    await plan(page).getByLabel('Place').selectOption('front-right')
    const cut = await plan(page).evaluate(dialog => {
      const frame = dialog.getBoundingClientRect()
      const foot = dialog.querySelector('.planner-foot')!.getBoundingClientRect()
      return [...dialog.querySelectorAll('.planner label, .planner button, .planner input, .planner select')].filter(control => {
        const box = control.getBoundingClientRect()
        return box.top < frame.top || box.bottom > frame.bottom || box.left < frame.left || box.right > frame.right ||
          (!control.closest('.planner-foot') && box.bottom > foot.top)
      }).map(control => control.getAttribute('aria-label') ?? control.textContent)
    })
    expect(cut, `${width}×${height}`).toEqual([])
  }
})

test('an unshelved bookcase returns with its books on Undo', async ({ page }) => {
  await loadBookcase(page)
  await button(page, 'Floor plan').click()
  await button(page, 'Remove bookcase').click()
  await plan(page).getByRole('radio', { name: /Unshelve all 2 books/ }).check()
  await button(page, 'Unshelve and remove').click()
  await expect(plan(page).getByText(/2 books unshelved, all still in your catalog/)).toBeVisible()
  await plan(page).getByRole('button', { name: 'Undo' }).click()
  await expect(plan(page).getByText('Change undone.')).toBeVisible()
  await button(page, 'Close floor plan').click()
  await expect(tehanu(page)).toBeVisible()
  await expect(gifts(page)).toBeVisible()
})
