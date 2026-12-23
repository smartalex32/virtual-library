import { expect, test, type Page } from '@playwright/test'

test.use({ channel: 'chromium', actionTimeout: 25_000 })

const samplePng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)

async function addAndPlace(page: Page, title: string, author: string, positionLabel: string) {
  await page.getByLabel('Book title').fill(title)
  await page.getByLabel('Author').fill(author)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Add to library' }).click()
  await page.getByRole('button', { name: `Place on shelf · ${title}` }).click()
  await page.getByRole('radio', { name: positionLabel, exact: true }).check()
  await page.getByRole('button', { name: 'Confirm placement' }).click()
}

test('personalize binding, preserve neighbors on catalog dimension edits, preview and undo resize, and restore automatic look offline', async ({ page, context }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)

  await addAndPlace(page, 'The Left Hand of Darkness', 'Ursula K. Le Guin', 'Shelf 1, position 1')
  await addAndPlace(page, 'A Wizard of Earthsea', 'Ursula K. Le Guin', 'Shelf 1, position 2')
  await expect(page.getByText('2 on display')).toBeVisible()

  const nook = page.getByRole('region', { name: 'Reading Nook' })
  await expect(nook.getByRole('img', { name: /Shelf 1, position 1 · The Left Hand of Darkness/ })).toBeVisible()
  await expect(nook.getByRole('img', { name: /Shelf 1, position 2 · A Wizard of Earthsea/ })).toBeVisible()

  // Customize cover, spine lettering, material, format mark, wear, and artwork.
  await page.getByRole('button', { name: 'Display options · The Left Hand of Darkness' }).click()
  await page.getByRole('dialog', { name: 'Display options' }).getByRole('button', { name: 'Personalize binding' }).click()

  const bindingDialog = page.getByRole('dialog', { name: 'Personalize binding' })
  await expect(bindingDialog).toBeVisible()
  await bindingDialog.getByRole('radio', { name: 'Midnight Indigo' }).check()
  await bindingDialog.getByLabel('Cover style').selectOption('audiobook-square')
  await bindingDialog.getByLabel('Spine lettering').selectOption('modern-sans')
  await bindingDialog.getByLabel('Material').selectOption('leather')
  await bindingDialog.getByLabel('Format mark').selectOption('audiobook')
  await bindingDialog.getByLabel('Wear').selectOption('well-loved')
  await bindingDialog.getByLabel('Cover artwork (optional)').setInputFiles({
    name: 'cover.png',
    mimeType: 'image/png',
    buffer: samplePng,
  })
  await expect(bindingDialog.getByLabel('Frame square art without stretching')).toBeChecked()
  await bindingDialog.getByRole('button', { name: 'Save binding' }).click()
  await expect(bindingDialog.getByRole('status')).toContainText('Binding customization saved.')

  // Correcting catalog dimensions updates the record WITHOUT shifting placed neighbors.
  await bindingDialog.getByLabel('Thickness (mm)').fill('48')
  await bindingDialog.getByLabel('Height (mm)').fill('195')
  await bindingDialog.getByLabel('Depth (mm)').fill('140')
  await bindingDialog.getByRole('button', { name: 'Save dimensions' }).click()
  await expect(bindingDialog.getByRole('status')).toContainText('Placed neighbors stayed in place.')
  await expect(bindingDialog).toContainText('Recorded size (48 × 195 × 140 mm) differs from placed shelf size.')

  await page.keyboard.press('Escape')
  await expect(bindingDialog).toBeHidden()
  await page.getByRole('button', { name: 'Close display options' }).click()

  // Neighbor on Shelf 1 stays at position 2 (30 mm) after offline reload.
  await page.reload()
  await expect(nook.getByRole('img', { name: /Shelf 1, position 2 · A Wizard of Earthsea/ })).toBeVisible()

  // Inspect shows personalized binding, exact completion count, and recorded dimensions.
  await page.getByRole('button', { name: /Inspect The Left Hand of Darkness/ }).click()
  const inspectDialog = page.getByRole('dialog', { name: 'Inspect book' })
  await expect(inspectDialog).toContainText('1 completed read')
  await expect(inspectDialog).toContainText('30 × 220 × 150 mm · Midnight Indigo')
  await expect(inspectDialog).toContainText('Recorded size · 48 × 195 × 140 mm')
  await expect(inspectDialog.locator('.volume')).toHaveAttribute('data-palette', 'indigo')
  await expect(inspectDialog.locator('.volume')).toHaveAttribute('data-material', 'leather')
  await expect(inspectDialog.locator('.volume')).toHaveAttribute('data-format', 'audiobook')
  await expect(inspectDialog.locator('.volume')).toHaveAttribute('data-wear', 'well-loved')

  // Preview resize from Inspection, cancel without changing fit, then apply resize.
  await inspectDialog.getByRole('button', { name: 'Personalize binding' }).click()
  await expect(bindingDialog).toBeVisible()
  await bindingDialog.getByRole('button', { name: 'Preview resize' }).click()
  await expect(bindingDialog).toContainText('30 × 220 × 150 mm → 48 × 195 × 140 mm')
  await expect(bindingDialog).toContainText('“A Wizard of Earthsea” moves from 30 to 48 mm.')
  await bindingDialog.getByRole('button', { name: 'Cancel resize' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Back to catalog' }).click()
  await expect(nook.getByRole('img', { name: /Shelf 1, position 2 · A Wizard of Earthsea/ })).toBeVisible()

  // Apply resize and verify neighbor shifts, then Undo back to original fit.
  await page.getByRole('button', { name: 'Display options · The Left Hand of Darkness' }).click()
  await page.getByRole('dialog', { name: 'Display options' }).getByRole('button', { name: 'Personalize binding' }).click()
  await bindingDialog.getByRole('button', { name: 'Preview resize' }).click()
  await bindingDialog.getByRole('button', { name: 'Apply resize' }).click()
  await expect(bindingDialog.getByRole('status')).toContainText('Resized “The Left Hand of Darkness”')
  await bindingDialog.getByRole('button', { name: 'Close binding editor' }).click()
  await page.getByRole('button', { name: 'Close display options' }).click()

  await expect(nook.getByRole('img', { name: /Shelf 1, 48 mm from left · A Wizard of Earthsea/ })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(nook.getByRole('img', { name: /Shelf 1, position 2 · A Wizard of Earthsea/ })).toBeVisible()

  // Restore automatic binding while keeping placement intact.
  await page.getByRole('button', { name: 'Display options · The Left Hand of Darkness' }).click()
  await page.getByRole('dialog', { name: 'Display options' }).getByRole('button', { name: 'Personalize binding' }).click()
  await bindingDialog.getByRole('button', { name: 'Restore automatic binding' }).click()
  await expect(bindingDialog.getByRole('status')).toContainText('Automatic binding restored.')
  await expect(bindingDialog).toContainText('Automatic binding')
  await bindingDialog.getByRole('button', { name: 'Close binding editor' }).click()
  await page.getByRole('button', { name: 'Close display options' }).click()
  await expect(nook.getByRole('img', { name: /Shelf 1, position 1 · The Left Hand of Darkness/ })).toBeVisible()
})

test('mobile binding customizer and resize preview have zero horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await addAndPlace(page, 'Piranesi', 'Susanna Clarke', 'Shelf 1, position 1')
  await addAndPlace(page, 'The Tombs of Atuan', 'Ursula K. Le Guin', 'Shelf 1, position 2')

  await page.getByRole('button', { name: 'Display options · Piranesi' }).click()
  await page.getByRole('dialog', { name: 'Display options' }).getByRole('button', { name: 'Personalize binding' }).click()
  const dialog = page.getByRole('dialog', { name: 'Personalize binding' })
  await dialog.getByLabel('Thickness (mm)').fill('52')
  await dialog.getByRole('button', { name: 'Preview resize' }).click()
  await expect(dialog).toContainText('“The Tombs of Atuan” moves from 30 to 52 mm.')

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport)
    const overflow = await page.evaluate(() => {
      const dlg = document.querySelector('dialog.binding-dialog')
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        dialog: dlg ? dlg.scrollWidth - dlg.clientWidth : -1,
      }
    })
    expect(overflow.page).toBe(0)
    expect(overflow.dialog).toBe(0)
  }
})

test.describe('3D Explore personalized bindings', () => {
  test('3D Reading Nook renders personalized covers, sizes, and desk bindings cleanly', async ({ page }) => {
    test.setTimeout(process.env.CI ? 150_000 : 60_000)
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.message))
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })

    await page.setViewportSize({ width: 1280, height: 800 })
    await page.goto('/')
    await addAndPlace(page, 'Book One', 'Author A', 'Shelf 2, position 5')
    await page.getByRole('button', { name: 'Move · Book One' }).click()
    await page.getByRole('combobox', { name: 'Orientation' }).selectOption('face-out')
    await page.getByRole('spinbutton', { name: 'From left (mm)' }).fill('30')
    await page.getByRole('button', { name: 'Confirm move' }).click()

    await page.getByRole('button', { name: 'Display options · Book One' }).click()
    await page.getByRole('dialog', { name: 'Display options' }).getByRole('button', { name: 'Personalize binding' }).click()
    const dlg = page.getByRole('dialog', { name: 'Personalize binding' })
    await dlg.getByRole('radio', { name: 'Claret Plum' }).check()
    await dlg.getByLabel('Material').selectOption('velvet')
    await dlg.getByLabel('Format mark').selectOption('audiobook')
    await dlg.getByLabel('Cover artwork (optional)').setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: samplePng,
    })
    await dlg.getByRole('button', { name: 'Save binding' }).click()
    await expect(dlg.getByRole('status')).toContainText('Binding customization saved.')
    await dlg.getByLabel('Thickness (mm)').fill('26')
    await dlg.getByLabel('Height (mm)').fill('195')
    await dlg.getByRole('button', { name: 'Preview resize' }).click()
    await dlg.getByRole('button', { name: 'Apply resize' }).click()
    await expect(dlg.getByRole('status')).toContainText('Resized')
    await dlg.getByRole('button', { name: 'Close binding editor' }).click()
    await page.getByRole('button', { name: 'Close display options' }).click()

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.getByRole('button', { name: 'Explore' }).click()
    await expect(page.getByRole('button', { name: 'Entrance' })).toHaveAttribute('aria-current', 'location', { timeout: 25_000 })
    await page.getByRole('button', { name: 'Bookcase', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Bookcase', exact: true })).toHaveAttribute('aria-current', 'location', { timeout: 25_000 })
    await page.getByRole('button', { name: 'Face bookcase' }).press('Enter')
    await expect(page.getByLabel('Reading Nook view')).toBeVisible()
    expect(errors).toEqual([])
  })
})
