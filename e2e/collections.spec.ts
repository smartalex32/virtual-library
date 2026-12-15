import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function addBook(page: Page, title: string, author: string) {
  await page.getByLabel('Book title').fill(title)
  await page.getByLabel('Author', { exact: true }).fill(author)
  await page.getByRole('checkbox').check()
  await button(page, 'Add to library').click()
  await expect(page.getByRole('status')).toContainText(title)
}

async function setGenre(page: Page, title: string, genre: string) {
  await button(page, `Display options · ${title}`).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: /(Add|Edit) genre/ }).click()
  await dialog.getByLabel('Genre name').fill(genre)
  await dialog.getByRole('button', { name: 'Save genre' }).click()
  await dialog.getByRole('button', { name: 'Close display options' }).click()
}

async function setOverallRating(page: Page, title: string, rating: string) {
  await button(page, `Reading history · ${title}`).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Edit overall rating' }).click()
  await dialog.getByLabel('Overall rating').selectOption(rating)
  await dialog.getByRole('button', { name: 'Save rating' }).click()
  await dialog.getByRole('button', { name: 'Close reading history' }).click()
}

test('overlapping manual and saved-filter collections share one copy and stay intact across edits and removals offline', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)

  await addBook(page, 'A Wizard of Earthsea', 'Ursula K. Le Guin')
  await addBook(page, 'The Tombs of Atuan', 'Ursula K. Le Guin')

  // Place one physical copy on Shelf 1, position 1.
  await button(page, 'Place on shelf · A Wizard of Earthsea').press('Enter')
  await page.getByRole('radio', { name: 'Shelf 1, position 1', exact: true }).check()
  await button(page, 'Confirm placement').press('Enter')
  await expect(page.getByText('1 on display', { exact: true })).toBeVisible()

  await setGenre(page, 'A Wizard of Earthsea', 'Fantasy')
  await setGenre(page, 'The Tombs of Atuan', 'Fantasy')
  await setOverallRating(page, 'A Wizard of Earthsea', '4.5')
  await setOverallRating(page, 'The Tombs of Atuan', '4.25')

  // Create both a manual collection and a saved-filter collection containing the placed title.
  await button(page, 'Collections').press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Collections' })).toBeFocused()

  await dialog.getByRole('button', { name: 'New manual collection' }).press('Enter')
  await dialog.getByLabel('Collection name').fill('Winter Reads')
  await dialog.getByRole('checkbox', { name: /A Wizard of Earthsea/ }).check()
  await dialog.getByRole('button', { name: 'Create manual collection' }).press('Enter')
  await expect(dialog.getByText('Titles in this collection (1)')).toBeVisible()
  await expect(dialog.getByText('1 physical copy · Shelf 1, position 1')).toBeVisible()

  await dialog.getByRole('button', { name: 'Back to collections' }).press('Enter')
  await dialog.getByRole('button', { name: 'New saved filter' }).press('Enter')
  await dialog.getByLabel('Collection name').fill('Top Fantasy')
  await dialog.getByLabel('Genre').fill('Fantasy')
  await dialog.getByLabel('Minimum overall rating').selectOption('4')
  await expect(dialog.getByText('Currently matches 2 titles')).toBeVisible()
  await dialog.getByRole('button', { name: 'Create saved filter' }).press('Enter')
  await expect(dialog.getByText('Titles in this collection (2)')).toBeVisible()
  await expect(dialog.getByText('Also in: Winter Reads')).toBeVisible()

  await dialog.getByRole('button', { name: 'Close collections' }).press('Enter')
  await expect(button(page, 'Collections')).toBeFocused()

  const earthseaRow = page.getByRole('listitem').filter({ hasText: 'A Wizard of Earthsea' })
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Manual · Winter Reads')
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Filter · Top Fantasy')
  await expect(page.getByText('1 placed + 1 waiting · 2 intended')).toBeVisible()
  await expect(page.getByText('1 on display', { exact: true })).toBeVisible()

  // Persistence across reload while offline.
  await page.reload()
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Manual · Winter Reads')
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Filter · Top Fantasy')
  await expect(page.getByText('1 on display', { exact: true })).toBeVisible()

  // Inspecting the book lets the reader browse other titles in a shared collection.
  await page.getByRole('button', { name: /Inspect A Wizard of Earthsea/ }).click()
  const inspectDialog = page.getByRole('dialog', { name: 'Inspect book' })
  await inspectDialog.getByLabel('Browse related books').selectOption({ label: 'The Tombs of Atuan' })
  await expect(inspectDialog.getByRole('heading', { name: 'The Tombs of Atuan' })).toBeVisible()
  await inspectDialog.getByRole('button', { name: 'Back to catalog' }).click()

  // Changing eligibility updates only the saved filter.
  await setOverallRating(page, 'A Wizard of Earthsea', '3')
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Manual · Winter Reads')
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).not.toContainText('Top Fantasy')
  await expect(earthseaRow).toContainText('Shelf 1, position 1')

  // Restoring eligibility puts it back in the saved filter automatically.
  await setOverallRating(page, 'A Wizard of Earthsea', '4.5')
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Filter · Top Fantasy')

  // Removing from the manual list leaves the saved filter, reading history, and physical copy intact.
  await button(page, 'Collections · A Wizard of Earthsea').click()
  const bookCollections = page.getByRole('dialog')
  await bookCollections.getByRole('button', { name: 'Remove A Wizard of Earthsea from Winter Reads' }).click()
  await expect(bookCollections.getByText('Not in list')).toBeVisible()
  await bookCollections.getByRole('button', { name: 'Close collections' }).click()
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).not.toContainText('Winter Reads')
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Filter · Top Fantasy')
  await expect(earthseaRow).toContainText('Overall · 4.5 / 5')
  await expect(earthseaRow).toContainText('Shelf 1, position 1')
  await expect(page.getByText('1 on display', { exact: true })).toBeVisible()

  // Re-add to manual, then remove from the saved filter without losing manual membership, history, or placement.
  await button(page, 'Collections · A Wizard of Earthsea').click()
  await bookCollections.getByRole('button', { name: 'Add A Wizard of Earthsea to Winter Reads' }).click()
  await bookCollections.getByRole('button', { name: 'Remove A Wizard of Earthsea from Top Fantasy' }).click()
  await expect(bookCollections.getByText('Excluded', { exact: true })).toBeVisible()
  await bookCollections.getByRole('button', { name: 'Close collections' }).click()
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Manual · Winter Reads')
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).not.toContainText('Top Fantasy')
  await expect(earthseaRow).toContainText('Overall · 4.5 / 5')
  await expect(earthseaRow).toContainText('Shelf 1, position 1')

  // Re-include in saved filter.
  await button(page, 'Collections · A Wizard of Earthsea').click()
  await bookCollections.getByRole('button', { name: 'Include A Wizard of Earthsea in Top Fantasy' }).click()
  await bookCollections.getByRole('button', { name: 'Close collections' }).click()
  await expect(earthseaRow.getByLabel('Collections for A Wizard of Earthsea')).toContainText('Filter · Top Fantasy')
})

test('collections dialogs stay overflow-free on narrow mobile viewports', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await addBook(page, 'The Long Way to a Small, Angry Planet', 'Becky Chambers')
  await setGenre(page, 'The Long Way to a Small, Angry Planet', 'Science Fiction')

  const assertNoOverflow = async () => {
    const overflow = await page.evaluate(() => {
      const dialog = document.querySelector('.collections-dialog')
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        dialog: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
      }
    })
    expect(overflow).toEqual({ page: 0, dialog: 0 })
  }

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 568 })
    await button(page, 'Collections').click()
    await assertNoOverflow()

    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: 'New saved filter' }).click()
    await assertNoOverflow()
    await dialog.getByRole('button', { name: 'Cancel' }).click()

    if (width === 390) {
      await dialog.getByRole('button', { name: 'New manual collection' }).click()
      await dialog.getByLabel('Collection name').fill('Cozy Sci-Fi')
      await dialog.getByRole('checkbox', { name: /Angry Planet/ }).check()
      await dialog.getByRole('button', { name: 'Create manual collection' }).click()
      await assertNoOverflow()
    } else {
      await dialog.getByRole('button', { name: 'Open Cozy Sci-Fi' }).click()
      await assertNoOverflow()
    }
    await dialog.getByRole('button', { name: 'Close collections' }).click()
    await assertNoOverflow()
  }
})
