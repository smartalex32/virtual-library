import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const spine = (page: Page, label: RegExp | string) =>
  page.getByRole('region', { name: 'Reading Nook' }).getByRole('img', { name: label })

async function finish(page: Page, title: string, author: string) {
  await page.getByLabel('Book title', { exact: true }).fill(title)
  await page.getByLabel('Author', { exact: true }).fill(author)
  await page.getByRole('checkbox').check()
  await button(page, 'Add to library').click()
  await expect(page.getByRole('status')).toContainText(title)
}

async function setMetadata(page: Page, title: string, fields: { genre?: string; series?: string }) {
  await button(page, `Display options · ${title}`).click()
  const dialog = page.locator('dialog.display-options')
  if (fields.genre) {
    await dialog.getByRole('button', { name: 'Add genre' }).click()
    await dialog.getByLabel('Genre name').fill(fields.genre)
    await dialog.getByRole('button', { name: 'Save genre' }).click()
  }
  if (fields.series) {
    await dialog.getByRole('button', { name: 'Add series' }).click()
    await dialog.getByLabel('Series name').fill(fields.series)
    await dialog.getByRole('button', { name: 'Save series' }).click()
  }
  await dialog.getByRole('button', { name: 'Close display options' }).click()
}

async function placeQuick(page: Page, title: string, positionLabel: string) {
  await button(page, 'Place on shelf · ' + title).click()
  await page.getByRole('radio', { name: positionLabel, exact: true }).check()
  await button(page, 'Confirm placement').click()
  await expect(spine(page, new RegExp(`${positionLabel} · ${title} by`))).toBeVisible()
}

test('compare order and density presets with preview, preserve protected space and overflow, cancel, confirm, undo/redo, and restore snapshot offline', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)

  // Seed a collection with genres, an unknown-genre book, a multi-volume series, and enough titles to overflow Exhibition density.
  await finish(page, 'Dune', 'Frank Herbert')
  await setMetadata(page, 'Dune', { genre: 'Science Fiction' })
  await placeQuick(page, 'Dune', 'Shelf 1, position 1')

  await finish(page, 'Mystery Without Genre', 'Unknown Author')
  await placeQuick(page, 'Mystery Without Genre', 'Shelf 1, position 2')

  await finish(page, 'A Wizard of Earthsea', 'Ursula K. Le Guin')
  await setMetadata(page, 'A Wizard of Earthsea', { genre: 'Fantasy', series: 'Earthsea' })
  await placeQuick(page, 'A Wizard of Earthsea', 'Shelf 2, position 1')

  await finish(page, 'The Tombs of Atuan', 'Ursula K. Le Guin')
  await setMetadata(page, 'The Tombs of Atuan', { genre: 'Fantasy', series: 'Earthsea' })
  await placeQuick(page, 'The Tombs of Atuan', 'Shelf 2, position 4')

  await finish(page, 'The Farthest Shore', 'Ursula K. Le Guin')
  await setMetadata(page, 'The Farthest Shore', { genre: 'Fantasy', series: 'Earthsea' })
  await placeQuick(page, 'The Farthest Shore', 'Shelf 3, position 2')

  for (let i = 1; i <= 11; i++) {
    const title = `Essay ${String(i).padStart(2, '0')}`
    await finish(page, title, 'Michel de Montaigne')
    await setMetadata(page, title, { genre: 'Essays' })
    if (i <= 5) await placeQuick(page, title, `Shelf 3, position ${i + 2}`)
  }

  // Protect Shelf 1 book at position 1 (Dune) and reserve a gap on Shelf 2.
  await button(page, 'Protect shelves').click()
  const protectDialog = page.getByRole('dialog', { name: 'Protect & compact shelves' })
  await protectDialog.getByRole('button', { name: 'Lock Dune' }).click()
  await protectDialog.getByRole('button', { name: 'Shelf 2' }).click()
  await protectDialog.getByLabel('From left (mm)').fill('180')
  await protectDialog.getByLabel('Width (mm)').fill('30')
  await protectDialog.getByLabel('Earmark (optional)').fill('Future sequel')
  await button(page, 'Reserve gap').click()
  await button(page, 'Close shelf protection').click()

  // Open Organize shelves and verify default preset (Genre, author & series + Balanced).
  await button(page, 'Organize shelves').click()
  const organize = page.getByRole('dialog', { name: 'Organize shelves' })
  await expect(organize).toBeVisible()
  await expect(organize.getByRole('button', { name: /Genre, author & series/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(organize.getByRole('button', { name: /Balanced/ })).toHaveAttribute('aria-pressed', 'true')

  // Unknown genre is skipped without dropping the title; protected space and grouped series are shown.
  await expect(organize.getByText(/Skipping unknown genre data on 1 title without dropping it/)).toBeVisible()
  await expect(organize.getByText('Shelf 1 · Dune locked')).toBeVisible()
  await expect(organize.getByText('Shelf 2 · Reserved gap (30 mm, “Future sequel”)')).toBeVisible()
  await expect(organize.getByRole('region', { name: 'Grouped series' })).toContainText('Earthsea (3 volumes)')

  // Compare Author, Series, Exhibition (triggers overflow), and Maximum presets.
  await organize.getByRole('button', { name: /^Author/ }).click()
  await expect(organize.getByRole('button', { name: /^Author/ })).toHaveAttribute('aria-pressed', 'true')
  await organize.getByRole('button', { name: /^Series/ }).click()
  await expect(organize.getByRole('button', { name: /^Series/ })).toHaveAttribute('aria-pressed', 'true')
  await organize.getByRole('button', { name: /^Exhibition/ }).click()
  await expect(organize.getByRole('region', { name: 'Unshelved overflow' })).toBeVisible()
  await expect(organize.getByText(/remain available as unshelved copies/i)).toBeVisible()

  await organize.getByRole('button', { name: /^Maximum/ }).click()
  await expect(organize.getByRole('region', { name: 'Unshelved overflow' })).toHaveCount(0)

  // Cancelling preserves the exact original arrangement.
  await button(page, 'Cancel').click()
  await expect(organize).toHaveCount(0)
  await expect(spine(page, /Shelf 1, position 1 · Dune .* · Locked/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 2 · Mystery Without Genre/)).toBeVisible()
  await expect(spine(page, /Shelf 2, position 4 · The Tombs of Atuan/)).toBeVisible()

  // Confirm Series + Balanced organization.
  await button(page, 'Organize shelves').click()
  await organize.getByRole('button', { name: /^Series/ }).click()
  await button(page, 'Confirm arrangement').click()
  await expect(organize).toHaveCount(0)

  const nook = page.getByRole('region', { name: 'Reading Nook' })
  await expect(nook).toContainText('Organized shelves by Series (Balanced).')
  await expect(spine(page, /Shelf 1, position 1 · Dune .* · Locked/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 2 · A Wizard of Earthsea/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 3 · The Farthest Shore/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 4 · The Tombs of Atuan/)).toBeVisible()

  // Undo restores original positions; Redo reapplies; reload preserves both arrangement and saved snapshot.
  await button(page, 'Undo').click()
  await expect(spine(page, /Shelf 1, position 2 · Mystery Without Genre/)).toBeVisible()
  await expect(spine(page, /Shelf 2, position 4 · The Tombs of Atuan/)).toBeVisible()

  await button(page, 'Redo').click()
  await expect(spine(page, /Shelf 1, position 2 · A Wizard of Earthsea/)).toBeVisible()

  await page.reload()
  await expect(spine(page, /Shelf 1, position 2 · A Wizard of Earthsea/)).toBeVisible()

  // Restore the automatic pre-organization snapshot from inside Organize shelves.
  await button(page, 'Organize shelves').click()
  await expect(organize.getByRole('region', { name: 'Saved layout snapshots' })).toContainText('Before organizing (Series · Balanced)')
  await organize.getByRole('button', { name: /Restore snapshot Before organizing/ }).click()
  await expect(organize).toHaveCount(0)
  await expect(spine(page, /Shelf 1, position 2 · Mystery Without Genre/)).toBeVisible()
  await expect(spine(page, /Shelf 2, position 4 · The Tombs of Atuan/)).toBeVisible()
})

test('mobile organize dialog shows density overflow without horizontal scroll and supports confirm and undo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')

  for (let i = 1; i <= 16; i++) {
    const title = `Mobile Book ${String(i).padStart(2, '0')}`
    await finish(page, title, 'Reader Author')
    if (i <= 10) await placeQuick(page, title, `Shelf 1, position ${i}`)
  }

  await button(page, 'Organize shelves').click()
  const organize = page.getByRole('dialog', { name: 'Organize shelves' })
  await expect(organize).toBeVisible()

  await organize.getByRole('button', { name: /^Exhibition/ }).click()
  await expect(organize.getByRole('region', { name: 'Unshelved overflow' })).toContainText('Mobile Book 16')

  const overflow = await page.evaluate(() => {
    const dialog = document.querySelector('.organize-dialog')!
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dialog: dialog.scrollWidth - dialog.clientWidth,
    }
  })
  expect(overflow).toEqual({ page: 0, dialog: 0 })

  await button(page, 'Confirm arrangement').click()
  await expect(page.getByRole('region', { name: 'Reading Nook' })).toContainText('1 book remains unshelved.')
  await expect(page.getByRole('region', { name: 'Reading Nook' }).getByText('15 on display')).toBeVisible()

  await button(page, 'Undo').click()
  await expect(page.getByRole('region', { name: 'Reading Nook' }).getByText('10 on display')).toBeVisible()
})
