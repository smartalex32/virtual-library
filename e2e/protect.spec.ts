import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function finish(page: Page, title: string) {
  await page.getByLabel('Book title').fill(title)
  await page.getByLabel('Author').fill('Ursula K. Le Guin')
  await page.getByRole('checkbox').check()
  await button(page, 'Add to library').click()
  await expect(page.getByRole('status')).toContainText(title)
}

async function placeQuick(page: Page, title: string, positionLabel: string) {
  await button(page, 'Place on shelf · ' + title).click()
  await page.getByRole('radio', { name: positionLabel, exact: true }).check()
  await button(page, 'Confirm placement').click()
  await expect(page.getByRole('img', { name: new RegExp(`${positionLabel} · ${title} by`) })).toBeVisible()
}

test('locks, reserved gaps and compaction survive reload and preserve undo/redo offline', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)

  await finish(page, 'A Wizard of Earthsea')
  await placeQuick(page, 'A Wizard of Earthsea', 'Shelf 1, position 1')

  await finish(page, 'The Tombs of Atuan')
  await placeQuick(page, 'The Tombs of Atuan', 'Shelf 2, position 2')

  await finish(page, 'The Farthest Shore')
  await placeQuick(page, 'The Farthest Shore', 'Shelf 2, position 4')

  await finish(page, 'Tehanu')
  await placeQuick(page, 'Tehanu', 'Shelf 2, position 7')

  await button(page, 'Protect shelves').click()
  const dialog = page.getByRole('dialog', { name: 'Protect & compact shelves' })
  await expect(dialog).toBeVisible()

  await button(page, 'Lock Shelf 1').click()
  await expect(dialog.getByRole('button', { name: 'Unlock Shelf 1' })).toBeVisible()

  await dialog.getByRole('button', { name: 'Shelf 2' }).click()
  await dialog.getByRole('button', { name: 'Lock The Farthest Shore' }).click()
  await expect(dialog.getByRole('button', { name: 'Unlock The Farthest Shore' })).toBeVisible()

  await dialog.getByLabel('From left (mm)').fill('120')
  await dialog.getByLabel('Width (mm)').fill('30')
  await dialog.getByLabel('Earmark (optional)').fill('Sequel')
  await button(page, 'Reserve gap').click()
  await expect(dialog.getByText('position 5 · 30 mm')).toBeVisible()
  await expect(dialog.getByText('Sequel').first()).toBeVisible()

  await button(page, 'Close shelf protection').click()
  await page.reload()

  const nook = page.getByRole('region', { name: 'Reading Nook' })
  await expect(nook.getByRole('img', { name: 'Shelf 1 locked' })).toBeVisible()
  await expect(nook.getByRole('img', { name: /Shelf 2, position 4 · The Farthest Shore .* · Locked/ })).toBeVisible()
  await expect(nook.getByRole('img', { name: 'Reserved gap, position 5 · Sequel' })).toBeVisible()

  await button(page, 'Protect shelves').click()
  await dialog.getByRole('button', { name: 'Shelf 2' }).click()
  await button(page, 'Preview compaction').click()
  await expect(dialog.getByText('“The Tombs of Atuan” moves from 30 to 0 mm.')).toBeVisible()
  await expect(dialog.getByText('“Tehanu” moves from 180 to 150 mm.')).toBeVisible()
  await expect(dialog.getByText('Locked books and reserved space stay in place.')).toBeVisible()
  await button(page, 'Confirm compaction').click()
  await expect(dialog.getByRole('status')).toContainText('Compacted Shelf 2')
  await button(page, 'Close shelf protection').click()

  await expect(nook.getByRole('img', { name: /Shelf 2, position 1 · The Tombs of Atuan/ })).toBeVisible()
  await expect(nook.getByRole('img', { name: /Shelf 2, position 4 · The Farthest Shore .* · Locked/ })).toBeVisible()
  await expect(nook.getByRole('img', { name: 'Reserved gap, position 5 · Sequel' })).toBeVisible()
  await expect(nook.getByRole('img', { name: /Shelf 2, position 6 · Tehanu/ })).toBeVisible()

  await button(page, 'Undo').click()
  await expect(nook.getByRole('img', { name: /Shelf 2, position 2 · The Tombs of Atuan/ })).toBeVisible()
  await expect(nook.getByRole('img', { name: /Shelf 2, position 7 · Tehanu/ })).toBeVisible()
  await button(page, 'Redo').click()
  await expect(nook.getByRole('img', { name: /Shelf 2, position 6 · Tehanu/ })).toBeVisible()
  await page.reload()
  await expect(nook.getByRole('img', { name: /Shelf 2, position 6 · Tehanu/ })).toBeVisible()
})

test('blocked moves respect protection, offer alternatives, and carry protection into Shelf Focus', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')

  await finish(page, 'Lavinia')
  await placeQuick(page, 'Lavinia', 'Shelf 2, position 4')

  await button(page, 'Protect shelves').click()
  const dialog = page.getByRole('dialog', { name: 'Protect & compact shelves' })
  await button(page, 'Lock Shelf 1').click()
  await dialog.getByRole('button', { name: 'Shelf 2' }).click()
  await dialog.getByRole('button', { name: 'Lock Lavinia' }).click()
  await dialog.getByLabel('From left (mm)').fill('120')
  await dialog.getByLabel('Earmark (optional)').fill('Next volume')
  await button(page, 'Reserve gap').click()
  await button(page, 'Close shelf protection').click()

  // Cannot move a locked book.
  await button(page, 'Move · Lavinia').click()
  await expect(page.getByText('This book is locked. Unlock it before moving.')).toBeVisible()
  await expect(button(page, 'Confirm move')).toBeDisabled()
  await button(page, 'Cancel').click()

  // An unshelved copy blocked by locked Shelf 1 or reserved gap gets valid alternatives.
  await finish(page, 'The Dispossessed')
  await button(page, 'Place on shelf · The Dispossessed').click()
  await expect(page.getByRole('radio', { name: /^Shelf 1/ })).toHaveCount(0)
  await expect(page.getByRole('radio', { name: 'Shelf 2, position 5' })).toHaveCount(0)
  await button(page, 'Snap or fine-tune').click()
  await expect(page.getByText(/Shelf 1 is locked/)).toBeVisible()
  await button(page, 'Use Shelf 2, position 1').click()
  await expect(page.getByRole('combobox', { name: 'Shelf' })).toHaveValue('2')
  await page.getByLabel('From left (mm)').fill('120')
  await expect(page.getByText('This space is reserved for “Next volume”.')).toBeVisible()
  await expect(button(page, 'Confirm placement')).toBeDisabled()
  await page.getByRole('button', { name: /^Use Shelf 2, position / }).click()
  await button(page, 'Confirm placement').click()

  await page.reload()
  await expect(page.getByRole('img', { name: /Shelf 2, position 4 · Lavinia .* · Locked/ })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Reserved gap, position 5 · Next volume' })).toBeVisible()

  await button(page, 'Focus shelf').click()
  const focus = page.getByRole('dialog', { name: 'Shelf Focus' })
  await expect(focus.getByRole('button', { name: /Inspect Lavinia .* · Locked/ })).toBeVisible()
  await expect(focus.getByRole('img', { name: 'Reserved gap, position 5 · Next volume' })).toBeVisible()
  const overflow = await focus.evaluate(el => el.scrollWidth > el.clientWidth)
  expect(overflow).toBe(false)
})
