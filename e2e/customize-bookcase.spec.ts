import { expect, test, type Locator, type Page } from '@playwright/test'

test.use({ channel: 'chromium', actionTimeout: 25_000, reducedMotion: 'reduce', viewport: { width: 800, height: 520 } })
const webglJourneyTimeout = process.env.CI ? 150_000 : 60_000

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Customize bookcase' })
const spine = (page: Page, place: string) => page.locator('.room').getByRole('img', { name: new RegExp(`^${place} by `) })
const bookcase = (page: Page) => page.locator('.room .bookcase')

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

/** Tehanu ends at 300 mm on shelf 2, Gifts stands on shelf 1 and Voices on shelf 3. */
async function loadBookcase(page: Page) {
  await page.goto('/')
  await shelve(page, 'Tehanu', 'Shelf 2, position 10')
  await shelve(page, 'Gifts', 'Shelf 1, position 2')
  await shelve(page, 'Voices', 'Shelf 3, position 4')
}

async function expectOriginal(page: Page) {
  await expect(bookcase(page)).toHaveAttribute('data-finish', 'walnut')
  await expect(bookcase(page).locator('.shelf')).toHaveCount(3)
  await expect(bookcase(page).getByRole('img', { name: /^Divider/ })).toHaveCount(0)
  await expect(spine(page, 'Shelf 2, position 10 · Tehanu')).toBeVisible()
  await expect(spine(page, 'Shelf 1, position 2 · Gifts')).toBeVisible()
  await expect(spine(page, 'Shelf 3, position 4 · Voices')).toBeVisible()
}

async function explore(page: Page) {
  await button(page, 'Explore').click()
  await expect(button(page, 'Entrance')).toHaveAttribute('aria-current', 'location', { timeout: 25_000 })
  await page.evaluate(() => {
    document.querySelector('canvas')!.addEventListener('webglcontextlost', () => { document.title = 'lost' })
  })
}

/** Two shelves, narrower, with a divider where Gifts stands. */
async function draftSmallerCase(page: Page) {
  await button(dialog(page), '2 shelves').click()
  await dialog(page).getByLabel('Width in millimetres', { exact: true }).fill('270')
  await dialog(page).getByLabel('Divider position in millimetres').fill('45')
  await button(dialog(page), 'Add divider').click()
}

/** Controls that are small, clipped, covered, overlapping or cut short, after scrolling each into view. */
const layoutProblems = (container: Locator) => container.evaluate(panel => {
  const found: string[] = []
  const edge = panel.getBoundingClientRect()
  if (edge.left < 0 || edge.right > innerWidth || edge.top < 0 || edge.bottom > innerHeight) found.push('panel leaves the screen')
  for (const area of [panel, ...panel.querySelectorAll('*')]) {
    if (/auto|scroll/.test(getComputedStyle(area).overflowX) && area.scrollWidth > area.clientWidth) {
      found.push(`${area.className || area.tagName} scrolls sideways`)
    }
  }
  const pen = document.createElement('canvas').getContext('2d')!
  const targets: { name: string; target: Element }[] = []
  for (const control of panel.querySelectorAll<HTMLElement>('button, select, input')) {
    control.scrollIntoView({ block: 'center' })
    const name = control.getAttribute('aria-label') ?? control.textContent!
    const target = control.matches('[type=radio]') ? control.closest('label')! : control
    const box = target.getBoundingClientRect()
    if (box.width < 44 || box.height < 44) found.push(`${name} is ${box.width} × ${box.height}`)
    if (box.left < edge.left || box.right > edge.right || box.top < edge.top || box.bottom > edge.bottom) found.push(`${name} is clipped`)
    if (control.matches('button')) {
      if (control.scrollWidth > control.clientWidth + 1) found.push(`${name} overflows`)
      const words = document.createTreeWalker(control, NodeFilter.SHOW_TEXT)
      while (words.nextNode()) {
        // A word broken across lines has more than one box.
        for (const { 0: word, index } of words.currentNode.textContent!.matchAll(/\S+/g)) {
          const range = document.createRange()
          range.setStart(words.currentNode, index)
          range.setEnd(words.currentNode, index + word.length)
          if (new Set([...range.getClientRects()].map(line => line.top)).size > 1) found.push(`${name} breaks “${word}”`)
        }
      }
    }
    if (control instanceof HTMLSelectElement) {
      const style = getComputedStyle(control)
      pen.font = style.font
      // 20 px for the arrow.
      const room = control.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - 20
      for (const option of control.options) {
        if (pen.measureText(option.text).width > room) found.push(`${name} cuts “${option.text}” short`)
      }
    }
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    if (!hit || !target.contains(hit)) found.push(`${name} is covered`)
    for (const other of targets) {
      const rival = other.target.getBoundingClientRect()
      if (Math.min(box.right, rival.right) - Math.max(box.left, rival.left) > 1 &&
          Math.min(box.bottom, rival.bottom) - Math.max(box.top, rival.top) > 1) {
        // Boxes in separate scrollers may cross while out of sight; both must be visible to overlap.
        const x = rival.left + rival.width / 2, y = rival.top + rival.height / 2
        const shown = document.elementFromPoint(x, y)
        if (shown && other.target.contains(shown)) found.push(`${name} overlaps ${other.name}`)
      }
    }
    targets.push({ name, target })
  }
  return found
})

test('a new finish keeps every book in place in the organizer and the room', async ({ page }) => {
  test.setTimeout(webglJourneyTimeout)
  await loadBookcase(page)
  await button(page, 'Customize bookcase').click()
  await expect(button(dialog(page), 'Apply changes')).toBeDisabled()
  await button(dialog(page), 'Ebonized oak').click()
  await expect(dialog(page).getByText('Only the finish changes. All 3 books keep their exact places.')).toBeVisible()
  await button(dialog(page), 'Apply finish').click()
  await expect(page.getByText('Refinished Walnut bookcase. Every book stayed in place.')).toBeVisible()
  await expect(button(page, 'Customize bookcase')).toBeFocused()
  await expect(bookcase(page)).toHaveAttribute('data-finish', 'ebonized-oak')
  await expect(spine(page, 'Shelf 2, position 10 · Tehanu')).toBeVisible()

  // Refinish it again from inside the room, which stays open behind the dialog.
  await explore(page)
  await button(page, 'Arrange').click()
  const arrange = page.getByRole('region', { name: 'Arrange bookcases' })
  await button(arrange, 'Customize bookcase').click()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
  await expect(button(arrange, 'Customize bookcase')).toBeFocused()
  await button(arrange, 'Customize bookcase').click()
  await button(dialog(page), 'Aged pine').click()
  await button(dialog(page), 'Apply finish').click()
  await expect(arrange.getByText('Refinished Walnut bookcase. Every book stayed in place.')).toBeVisible()
  await expect(page.getByText('3 on display').last()).toBeVisible()
  expect(await page.title()).not.toBe('lost')
  await button(arrange, 'Done').click()
  await button(page, 'Organizer').click()
  await expect(bookcase(page)).toHaveAttribute('data-finish', 'aged-pine')
  await expect(spine(page, 'Shelf 2, position 10 · Tehanu')).toBeVisible()
  await expect(spine(page, 'Shelf 1, position 2 · Gifts')).toBeVisible()
})

test('a structural change previews displaced books, cancels exactly, applies everywhere and undoes', async ({ page }) => {
  test.setTimeout(webglJourneyTimeout)
  await loadBookcase(page)
  await button(page, 'Customize bookcase').click()
  await draftSmallerCase(page)
  const displaced = dialog(page).getByRole('list', { name: 'Displaced books' })
  await expect(displaced.getByRole('listitem')).toHaveCount(3)
  await expect(displaced.getByRole('listitem').filter({ hasText: 'Tehanu' })).toContainText('Past the narrowed width')
  await expect(displaced.getByRole('listitem').filter({ hasText: 'Gifts' })).toContainText('Blocked by the divider at 45 mm.')
  await expect(displaced.getByRole('listitem').filter({ hasText: 'Voices' })).toContainText('Shelf 3 is removed.')
  await expect(displaced.getByText(/^Moves to Shelf [12]/)).toHaveCount(3)
  await dialog(page).getByRole('radio', { name: /Unshelve displaced books/ }).check()
  await expect(displaced.getByText('Becomes unshelved · stays in catalog')).toHaveCount(3)

  // Cancelling, and coming back after a reload, both show the case as it was.
  await button(dialog(page), 'Cancel').click()
  await expectOriginal(page)
  await page.reload()
  await expectOriginal(page)

  await explore(page)
  await button(page, 'Arrange').click()
  await button(page, 'Customize bookcase').last().click()
  await draftSmallerCase(page)
  await button(dialog(page), 'Apply changes').click()
  await expect(page.getByRole('region', { name: 'Arrange bookcases' }).getByText('Customized Walnut bookcase. 3 books moved to open space.')).toBeVisible()
  await button(page, 'Done').click()
  await button(page, 'Bookcase').click()
  await expect(button(page, 'Bookcase')).toHaveAttribute('aria-current', 'location')
  expect(await page.title()).not.toBe('lost')
  await button(page, 'Organizer').click()

  const expectCustomized = async () => {
    await expect(bookcase(page).locator('.shelf')).toHaveCount(2)
    await expect(bookcase(page).getByRole('img', { name: 'Divider, 45 mm from left' })).toBeVisible()
    await expect(bookcase(page).getByRole('img', { name: / by Ursula K\. Le Guin/ })).toHaveCount(3)
  }
  await expectCustomized()
  await button(page, 'Focus shelf').click()
  // It opens on whichever book comes first in the catalog's own order.
  await expect(page.getByText(/^Shelf [12] of 2$/)).toBeVisible()
  if (await page.getByText('Shelf 2 of 2').isVisible()) await button(page, 'Previous shelf').click()
  await expect(page.getByText('Shelf 1 of 2')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('img', { name: 'Divider, 45 mm from left' })).toBeVisible()
  await button(page, 'Exit Shelf Focus').click()

  await page.getByRole('region', { name: 'Reading Nook' }).getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByText('Shelf change undone.')).toBeVisible()
  await expectOriginal(page)
  await page.getByRole('region', { name: 'Reading Nook' }).getByRole('button', { name: 'Redo' }).click()
  await expectCustomized()
  await page.reload()
  await expectCustomized()
})

test('the dialog keeps every control whole and in reach on small screens', async ({ page }) => {
  await loadBookcase(page)
  await button(page, 'Customize bookcase').click()
  await button(dialog(page), '4 shelves').click()
  await draftSmallerCase(page)
  await dialog(page).getByLabel('Divider position in millimetres').fill('50')
  await expect(dialog(page).getByText(/^Leave at least 30 mm/)).toBeVisible()
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]]) {
    await page.setViewportSize({ width, height })
    expect(await layoutProblems(dialog(page)), `${width} × ${height}`).toEqual([])
  }
})

test('the Arrange panel fits its Customize button on every screen', async ({ page }) => {
  test.setTimeout(webglJourneyTimeout)
  await page.goto('/')
  await explore(page)
  await button(page, 'Arrange').click()
  const arrange = page.getByRole('region', { name: 'Arrange bookcases' })
  await expect(button(arrange, 'Customize bookcase')).toBeVisible()
  // A typed position makes the longest Place name the selected one.
  await arrange.getByLabel('X position in metres').fill('1.5')
  await expect(arrange.getByLabel('Place', { exact: true })).toHaveValue('')
  await arrange.getByLabel('Facing').selectOption('south')
  // One pass per screen: layoutProblems measures every option of each list, so no facing needs selecting in turn.
  for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]]) {
    await page.setViewportSize({ width, height })
    expect(await layoutProblems(arrange), `${width} × ${height}`).toEqual([])
  }
  expect(await page.title()).not.toBe('lost')
})

test('a shelf too low for the book offers no quick position', async ({ page }) => {
  await loadBookcase(page)
  await button(page, 'Customize bookcase').click()
  await dialog(page).getByLabel('Shelf 1 height in millimetres').fill('150')
  await expect(dialog(page).locator('.status-line').first()).toHaveAttribute('data-status', 'narrow')
  await button(dialog(page), 'Apply changes').click()
  await expect(page.getByText('Customized Walnut bookcase. 1 book moved to open space.')).toBeVisible()
  await page.getByLabel('Book title').fill('Powers')
  await page.getByLabel('Author').fill('Ursula K. Le Guin')
  await page.getByRole('checkbox', { name: 'I finished this book' }).check()
  await button(page, 'Add to library').click()
  await button(page, 'Place on shelf · Powers').click()
  await expect(page.getByRole('radio', { name: /^Shelf 2, position/ }).first()).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Shelf 1, position/ })).toHaveCount(0)
  await button(page, 'Cancel').click()

  // Once every shelf is too low, the shelf editor opens so the book can lie down.
  await button(page, 'Customize bookcase').click()
  for (const shelf of [2, 3]) await dialog(page).getByLabel(`Shelf ${shelf} height in millimetres`).fill('150')
  await dialog(page).getByRole('radio', { name: /Unshelve displaced books/ }).check()
  await button(dialog(page), 'Apply changes').click()
  await button(page, 'Place on shelf · Powers').click()
  await expect(page.getByRole('radio', { name: /^Shelf \d, position/ })).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Orientation' }).selectOption('stacked')
  await button(page, 'Confirm placement').click()
  await expect(button(page, 'Move · Powers')).toBeVisible()
})

test('a long list of displaced books scrolls beside the controls with the drawing in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await loadBookcase(page)
  await button(page, 'Customize bookcase').click()
  await draftSmallerCase(page)
  const status = dialog(page).getByRole('region', { name: 'What changes' })
  const summary = status.locator('.status-line').first()
  await expect(summary).toHaveAttribute('data-status', 'narrow')
  await expect(summary.locator('.lucide-triangle-alert')).toBeVisible()
  const figure = await dialog(page).getByRole('group', { name: 'Bookcase preview' }).boundingBox()
  await button(dialog(page), 'Add divider').scrollIntoViewIfNeeded()
  const last = status.getByRole('listitem').last()
  await last.scrollIntoViewIfNeeded()
  const [item, card, foot] = await Promise.all([last.boundingBox(), status.boundingBox(), dialog(page).locator('.customize-foot').boundingBox()])
  expect(item!.y + item!.height).toBeLessThanOrEqual(card!.y + card!.height + 1)
  expect(card!.y + card!.height).toBeLessThanOrEqual(foot!.y)
  expect(await dialog(page).getByRole('group', { name: 'Bookcase preview' }).boundingBox()).toEqual(figure)
})
