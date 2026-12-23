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
    const problems = await dialog(page).evaluate(modal => {
      const found: string[] = []
      const edge = modal.getBoundingClientRect()
      if (edge.left < 0 || edge.right > innerWidth || edge.top < 0 || edge.bottom > innerHeight) found.push('dialog leaves the screen')
      for (const area of [modal, modal.querySelector('.customize-body')!]) {
        if (area.scrollWidth > area.clientWidth) found.push('scrolls sideways')
      }
      for (const control of modal.querySelectorAll<HTMLElement>('button, select, input')) {
        control.scrollIntoView({ block: 'center' })
        const name = control.getAttribute('aria-label') ?? control.textContent
        const target = control.matches('[type=radio]') ? control.closest('label')! : control
        const box = target.getBoundingClientRect()
        if (box.width < 44 || box.height < 44) found.push(`${name} is ${box.width} × ${box.height}`)
        if (box.left < edge.left || box.right > edge.right) found.push(`${name} is clipped`)
        if (control.matches('button') && control.scrollWidth > control.clientWidth + 1) found.push(`${name} overflows`)
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        if (!hit || !target.contains(hit)) found.push(`${name} is covered`)
      }
      return found
    })
    expect(problems, `${width} × ${height}`).toEqual([])
  }
})
