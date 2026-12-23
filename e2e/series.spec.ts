import { expect, test, type Page } from '@playwright/test'

test.use({ channel: 'chromium', actionTimeout: 25_000 })

const titles = ['A Wizard of Earthsea', 'The Tombs of Atuan', 'The Farthest Shore']
const viewports = [
  { width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 },
]

/** Three books side by side on Shelf 1, each at its own height. */
async function shelveTrilogy(page: Page) {
  await page.goto('/')
  for (const [i, title] of titles.entries()) {
    await page.getByLabel('Book title').fill(title)
    await page.getByLabel('Author').fill('Ursula K. Le Guin')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Add to library' }).click()
    await page.getByRole('button', { name: `Place on shelf · ${title}` }).click()
    await page.getByRole('radio', { name: `Shelf 1, position ${i + 1}`, exact: true }).check()
    await page.getByRole('button', { name: 'Confirm placement' }).click()
  }
  for (const [title, height] of [[titles[0], 190], [titles[2], 205]] as const) {
    await page.getByRole('button', { name: `Display options · ${title}` }).click()
    await page.getByRole('dialog', { name: 'Display options' }).getByRole('button', { name: 'Personalize binding' }).click()
    const binding = page.getByRole('dialog', { name: 'Personalize binding' })
    await binding.getByLabel('Height (mm)').fill(String(height))
    await binding.getByRole('button', { name: 'Preview resize' }).click()
    await binding.getByRole('button', { name: 'Apply resize' }).click()
    await expect(binding.getByRole('status')).toContainText('Resized')
    await binding.getByRole('button', { name: 'Close binding editor' }).click()
    await page.getByRole('button', { name: 'Close display options' }).click()
  }
}

async function coordinate(page: Page, panorama = 'mountain-ridge') {
  await page.getByRole('button', { name: 'Coordinate series', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Coordinate a series' })
  if (!await dialog.getByRole('button', { name: /3 books/ }).count()) {
    await dialog.getByRole('button', { name: 'Select Shelf 1' }).click()
    await dialog.getByLabel('Set / group name (optional)').fill('Earthsea')
    await dialog.getByLabel('Palette').selectOption('indigo')
    await dialog.getByLabel('Numbering').selectOption('volume')
    await dialog.getByLabel('Panorama design').selectOption(panorama)
  } else await dialog.getByRole('button', { name: /3 books/ }).click()
  return dialog
}

const spine = (page: Page, title: string) =>
  page.getByRole('region', { name: 'Reading Nook' }).getByRole('img', { name: new RegExp(`· ${title} by`) })

async function expectHeights(page: Page, heights: number[]) {
  await page.getByRole('button', { name: 'Coordinate series', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Coordinate a series' })
  await dialog.getByRole('button', { name: /3 books/ }).click()
  await expect(dialog).toContainText(`Now ${heights.map(h => `${h} mm`).join(', ')}`)
  await dialog.getByRole('button', { name: 'Close series coordinator' }).click()
}

async function expectContinuous(spines: ReturnType<Page['locator']>[]) {
  let previous = 0
  let right = -1
  for (const [i, item] of spines.entries()) {
    await expect(item).toHaveAttribute('data-series-number', `Vol. ${i + 1}`)
    expect(Number(await item.getAttribute('data-slice-start'))).toBeCloseTo(previous, 5)
    previous = Number(await item.getAttribute('data-slice-end'))
    const box = (await item.boundingBox())!
    if (i) expect(Math.abs(box.x - right)).toBeLessThan(2)
    right = box.x + box.width
  }
  expect(previous).toBe(1)
}

test('coordinates a panoramic series offline and keeps each volume openable', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  await shelveTrilogy(page)

  const dialog = await coordinate(page)
  await expect(dialog.locator('.series-alignment')).toContainText('Heights differ')
  await dialog.getByRole('button', { name: 'Apply bindings' }).click()
  await expect(dialog.getByRole('status').first()).toContainText('Books stayed in place.')
  await expect(dialog).toContainText('Now 190 mm, 220 mm, 205 mm')

  await dialog.getByRole('button', { name: 'Tallest' }).click()
  await dialog.getByRole('button', { name: 'Preview height change' }).click()
  await dialog.getByRole('button', { name: 'Apply height change' }).click()
  await expect(dialog.locator('.series-alignment')).toHaveText('Panorama aligned across 3 upright books on Shelf 1')

  const inspect = dialog.getByRole('button', { name: `Inspect ${titles[1]}` })
  await inspect.click()
  const inspection = page.getByRole('dialog', { name: 'Inspect book' })
  await expect(inspection).toContainText('Series · Earthsea · Vol. 2 of 3')
  await inspection.getByRole('button', { name: 'Back to series' }).click()
  await expect(inspect).toBeFocused()
  await dialog.getByRole('button', { name: 'Close series coordinator' }).click()

  await page.reload()
  await expectContinuous(titles.map(title => spine(page, title)))
  await expect(spine(page, titles[1])).toHaveAttribute('aria-label', `Shelf 1, position 2 · ${titles[1]} by Ursula K. Le Guin`)

  await page.getByRole('button', { name: 'Focus shelf' }).click()
  const focus = page.getByRole('dialog', { name: 'Shelf Focus' })
  const bindings = titles.map(title => focus.getByRole('button', { name: new RegExp(`Inspect ${title} by`) }))
  for (const [i, binding] of bindings.entries()) {
    await expect(binding).toHaveAttribute('data-series-number', `Vol. ${i + 1}`)
    await expect(binding.locator('.spine-panorama')).toHaveCount(1)
  }
  await bindings[2].click()
  await expect(page.getByRole('dialog', { name: 'Inspect book' })).toContainText('Series · Earthsea · Vol. 3 of 3')
  await page.getByRole('button', { name: 'Return book' }).click()
  await page.getByRole('button', { name: 'Exit Shelf Focus' }).click()
  await expect(spine(page, titles[2])).toHaveAttribute('aria-label', new RegExp('Shelf 1, position 3'))
})

test('shows height conflicts, keeps measurements on cancel, and undoes a match', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await shelveTrilogy(page)
  let dialog = await coordinate(page)
  await dialog.getByRole('button', { name: 'Apply bindings' }).click()
  await dialog.getByLabel('Target height (mm)').fill('240')
  await dialog.getByRole('button', { name: 'Preview height change' }).click()
  await expect(dialog.getByRole('alert')).toContainText('stands 240 mm tall, but the shelf clears 225 mm')
  await expect(dialog.locator('[data-fit="over"]')).toHaveCount(3)
  await expect(dialog.getByRole('button', { name: 'Apply height change' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel height change' }).click()
  await expect(dialog.getByLabel('Target height (mm)')).toHaveValue('190')
  await dialog.getByRole('button', { name: 'Close series coordinator' }).click()

  // A locked volume blocks the change too.
  await page.getByRole('button', { name: 'Protect shelves' }).click()
  const protection = page.getByRole('dialog').filter({ hasText: 'Protect' })
  await protection.getByRole('button', { name: `Lock ${titles[1]}` }).click()
  await page.getByRole('button', { name: 'Close shelf protection' }).click()
  dialog = await coordinate(page)
  await dialog.getByLabel('Target height (mm)').fill('205')
  await dialog.getByRole('button', { name: 'Preview height change' }).click()
  await expect(dialog.getByRole('alert')).toContainText('This book is locked')
  await expect(dialog.getByRole('button', { name: 'Apply height change' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel height change' }).click()
  await dialog.getByRole('button', { name: 'Close series coordinator' }).click()
  await page.reload()
  await expectHeights(page, [190, 220, 205])

  await page.getByRole('button', { name: 'Protect shelves' }).click()
  await protection.getByRole('button', { name: `Unlock ${titles[1]}` }).click()
  await page.getByRole('button', { name: 'Close shelf protection' }).click()
  dialog = await coordinate(page)
  await dialog.getByLabel('Target height (mm)').fill('205')
  await dialog.getByRole('button', { name: 'Preview height change' }).click()
  await expect(dialog.locator('.series-heights')).toContainText('190 → 205 mm')
  await expect(dialog.locator('.series-heights')).toContainText('220 → 205 mm')
  await dialog.getByRole('button', { name: 'Apply height change' }).click()
  await expect(dialog).toContainText('Now 205 mm, 205 mm, 205 mm')
  await dialog.getByRole('button', { name: 'Close series coordinator' }).click()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('button', { name: 'Redo' })).toBeEnabled()
  await expectHeights(page, [190, 220, 205])
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
  await page.reload()
  await expectHeights(page, [205, 205, 205])
})

test('series coordinator has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize(viewports[0])
  await shelveTrilogy(page)
  const dialog = await coordinate(page, 'constellation')
  await dialog.getByLabel('Target height (mm)').fill('240')
  await dialog.getByRole('button', { name: 'Preview height change' }).click()
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    const overflow = await page.evaluate(() => [document.documentElement, document.querySelector('dialog.series-dialog')!]
      .map(element => element.scrollWidth - element.clientWidth))
    expect(overflow, `${viewport.width}×${viewport.height}`).toEqual([0, 0])
  }
})

test('3D Reading Nook draws the coordinated series and picks a member', async ({ page }) => {
  test.setTimeout(process.env.CI ? 150_000 : 60_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  // The app ships no favicon, and full Chromium asks for one at unpredictable times.
  page.on('console', message => {
    if (message.type() === 'error' && !message.location().url.endsWith('/favicon.ico')) errors.push(message.text())
  })
  await page.setViewportSize({ width: 800, height: 520 })
  await shelveTrilogy(page)
  const dialog = await coordinate(page, 'gothic-arcade')
  await dialog.getByRole('button', { name: 'Apply bindings' }).click()
  await dialog.getByRole('button', { name: 'Close series coordinator' }).click()

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'Explore' }).click()
  await expect(page.getByRole('button', { name: 'Entrance' })).toHaveAttribute('aria-current', 'location', { timeout: 25_000 })
  await page.getByRole('button', { name: 'Bookcase', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Face bookcase' }).press('Enter')
  // Sweep the middle of the view until the ray meets the top shelf's set.
  const canvas = page.getByLabel('Reading Nook view')
  const selection = page.locator('.explore .selection')
  search: for (let y = 120; y <= 300; y += 30) {
    for (let x = 160; x <= 400; x += 40) {
      await canvas.click({ position: { x, y } })
      if (await selection.count()) break search
    }
  }
  await expect(selection).toContainText('Ursula K. Le Guin')
  await expect(selection).toContainText('Shelf 1')
  expect(errors).toEqual([])
})
