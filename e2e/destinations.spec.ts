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

async function setGenre(page: Page, title: string, genre: string) {
  await button(page, `Display options · ${title}`).click()
  const dialog = page.locator('dialog.display-options')
  await dialog.getByRole('button', { name: 'Add genre' }).click()
  await dialog.getByLabel('Genre name').fill(genre)
  await dialog.getByRole('button', { name: 'Save genre' }).click()
  await dialog.getByRole('button', { name: 'Close display options' }).click()
}

test('competing collection destinations, manual/assisted/automatic arrivals, and protected areas offline', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)

  // Seed two Fantasy titles (waiting off-shelf initially) and one placed book on Shelf 2.
  await finish(page, 'Existing Book', 'Author Zero')
  await button(page, 'Place on shelf · Existing Book').click()
  await page.getByRole('radio', { name: 'Shelf 2, position 1', exact: true }).check()
  await button(page, 'Confirm placement').click()
  await expect(spine(page, /Shelf 2, position 1 · Existing Book/)).toBeVisible()

  await finish(page, 'A Wizard of Earthsea', 'Ursula K. Le Guin')
  await setGenre(page, 'A Wizard of Earthsea', 'Fantasy')
  await finish(page, 'Piranesi', 'Susanna Clarke')
  await setGenre(page, 'Piranesi', 'Fantasy')

  // Create overlapping Manual + Smart collections.
  await button(page, 'Collections').click()
  const colDialog = page.getByRole('dialog')
  await colDialog.getByRole('button', { name: 'New manual collection' }).click()
  await colDialog.getByLabel('Collection name').fill('Winter Reads')
  await colDialog.getByRole('checkbox', { name: /A Wizard of Earthsea/ }).check()
  await colDialog.getByRole('checkbox', { name: /Piranesi/ }).check()
  await colDialog.getByRole('button', { name: 'Create manual collection' }).click()
  await colDialog.getByRole('button', { name: 'Back to collections' }).click()

  await colDialog.getByRole('button', { name: 'New saved filter' }).click()
  await colDialog.getByLabel('Collection name').fill('Fantasy Shelf')
  await colDialog.getByLabel('Genre').fill('Fantasy')
  await colDialog.getByRole('button', { name: 'Create saved filter' }).click()
  await colDialog.getByRole('button', { name: 'Close collections' }).click()

  // Open Destinations & arrivals: default mode is Assisted; assign both collections at priority 1 to different shelves.
  await button(page, 'Destinations & arrivals').click()
  const dest = page.getByRole('dialog', { name: 'Destinations & arrivals' })
  await expect(dest).toBeVisible()
  await expect(dest.getByRole('button', { name: /^Assisted/ })).toHaveAttribute('aria-pressed', 'true')

  await dest.getByLabel('Destination for Winter Reads').selectOption('shelf:1')
  await dest.getByLabel('Destination for Fantasy Shelf').selectOption('shelf:2')

  // Equal-priority conflict triggers review without extra copies.
  const reviewRegion = dest.getByRole('region', { name: 'Competing destinations review' })
  await expect(reviewRegion).toContainText('A Wizard of Earthsea')
  await expect(reviewRegion).toContainText('Piranesi')

  // Resolve Earthsea via explicit review onto Fantasy Shelf (Shelf 2), then settle remaining conflict by priority.
  await reviewRegion.getByRole('button', { name: 'Place with Fantasy Shelf (Shelf 2)' }).first().click()
  await expect(reviewRegion).toContainText('Reviewed choice: Fantasy Shelf (Shelf 2)')

  await dest.getByLabel('Priority for Winter Reads').selectOption('2')
  // Wait for Piranesi to resolve onto Fantasy Shelf (Shelf 2, priority 1 beats priority 2).
  await expect(dest.getByRole('region', { name: 'Waiting arrivals' })).toContainText('Assigned via “Fantasy Shelf” (priority 1) → Shelf 2')

  // Approve Assisted placements and verify Undo restores waiting state.
  await dest.getByRole('button', { name: /Approve suggested placements \(2\)/ }).click()
  await expect(dest).toHaveCount(0)
  await expect(spine(page, /Shelf 2, position 2 · Piranesi/)).toBeVisible()
  await expect(spine(page, /Shelf 2, position 3 · A Wizard of Earthsea/)).toBeVisible()
  await expect(page.getByRole('region', { name: 'Reading Nook' }).getByText('3 on display')).toBeVisible()

  await button(page, 'Undo').click()
  await expect(page.getByRole('region', { name: 'Reading Nook' }).getByText('1 on display')).toBeVisible()

  // Lock Shelf 3 and reserve a gap on Shelf 2 at position 2 (30 mm) to verify protections.
  await button(page, 'Protect shelves').click()
  const protect = page.getByRole('dialog', { name: 'Protect & compact shelves' })
  await protect.getByRole('button', { name: 'Shelf 2' }).click()
  await protect.getByLabel('From left (mm)').fill('30')
  await protect.getByLabel('Width (mm)').fill('30')
  await protect.getByLabel('Earmark (optional)').fill('Future volume')
  await button(page, 'Reserve gap').click()
  await protect.getByRole('button', { name: 'Shelf 3' }).click()
  await button(page, 'Lock Shelf 3').click()
  await button(page, 'Close shelf protection').click()

  // Switch bookcase to Manual, add a new book -> stays waiting off-shelf.
  await button(page, 'Destinations & arrivals').click()
  await dest.getByRole('button', { name: /^Manual/ }).click()
  await expect(dest.getByRole('status')).toContainText('Manual')
  await dest.getByRole('button', { name: 'Close destinations and arrivals' }).click()

  await finish(page, 'Manual Waiting Title', 'Author One')
  await expect(page.getByRole('status')).toContainText('waiting in Manual mode')
  await expect(page.getByRole('region', { name: 'Reading Nook' }).getByText('1 on display')).toBeVisible()

  // Switch bookcase to Automatic, override Shelf 1 to Manual (Shelf 3 is locked), then add an arrival ->
  // must auto-place ONLY on Shelf 2 at position 3 (skipping locked Shelf 3, Manual Shelf 1, and reserved gap 30..60).
  await button(page, 'Destinations & arrivals').click()
  await dest.getByRole('button', { name: /^Automatic/ }).click()
  await expect(dest.getByRole('status')).toContainText('Automatic')
  await dest.getByLabel('Shelf 1 placement mode').selectOption('manual')
  await expect(dest.getByRole('status')).toContainText('Shelf 1 set to Manual')
  await dest.getByRole('button', { name: 'Close destinations and arrivals' }).click()

  await finish(page, 'Automatic Arrival', 'Author Two')
  await expect(page.getByRole('status')).toContainText('placed automatically on Shelf 2, position 3')
  await expect(spine(page, /Shelf 2, position 3 · Automatic Arrival/)).toBeVisible()
  await expect(spine(page, /Shelf 2, position 1 · Existing Book/)).toBeVisible()

  // Reload and confirm rules, protections, and placement persist.
  await page.reload()
  await expect(spine(page, /Shelf 2, position 3 · Automatic Arrival/)).toBeVisible()
  await button(page, 'Destinations & arrivals').click()
  await expect(dest.getByRole('button', { name: /^Automatic/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(dest.getByLabel('Shelf 1 placement mode')).toHaveValue('manual')
})

test('mobile destinations and arrivals dialog renders without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')

  await finish(page, 'Mobile Arrival', 'Reader Author')

  await expect(button(page, 'Review arrivals')).toBeVisible()
  await button(page, 'Review arrivals').click()
  const dest = page.getByRole('dialog', { name: 'Destinations & arrivals' })
  await expect(dest).toBeVisible()

  const overflow = await page.evaluate(() => {
    const dialog = document.querySelector('.destinations-dialog')!
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dialog: dialog.scrollWidth - dialog.clientWidth,
    }
  })
  expect(overflow).toEqual({ page: 0, dialog: 0 })

  await dest.getByRole('button', { name: /Approve suggested placements \(1\)/ }).click()
  await expect(dest).toHaveCount(0)
  await expect(spine(page, /Shelf 1, position 1 · Mobile Arrival/)).toBeVisible()
})
