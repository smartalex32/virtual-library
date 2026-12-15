import { expect, test, type Page } from '@playwright/test'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const spine = (page: Page, label: RegExp | string) =>
  page.getByRole('region', { name: 'Reading Nook' }).getByRole('img', { name: label })

async function finish(page: Page, title: string) {
  await page.getByLabel('Book title').fill(title)
  await page.getByLabel('Author').fill('Ursula K. Le Guin')
  await page.getByRole('checkbox').check()
  await button(page, 'Add to library').click()
  await expect(page.getByRole('status')).toContainText(title)
}

async function placeQuick(page: Page, title: string, positionLabel: string) {
  await button(page, 'Place on shelf · ' + title).press('Enter')
  await page.getByRole('radio', { name: positionLabel, exact: true }).check()
  await button(page, 'Confirm placement').press('Enter')
  await expect(spine(page, new RegExp(`${positionLabel} · ${title} by`))).toBeVisible()
}

test('move, align, save, and individually inspect a group offline by keyboard with undo/redo and reload', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)

  const titles = ['A Wizard of Earthsea', 'The Tombs of Atuan', 'The Farthest Shore']
  for (const [i, title] of titles.entries()) {
    await finish(page, title)
    await placeQuick(page, title, `Shelf 1, position ${i + 1}`)
  }

  await button(page, 'Move group').press('Enter')
  await expect(page.getByRole('heading', { name: 'Move or align a group' })).toBeFocused()
  await button(page, 'Select Shelf 1').press('Enter')
  await expect(page.getByText('Select books (3 selected)')).toBeVisible()

  // Inspect a group member individually without losing selection or moving anything.
  const inspectMiddle = page.getByRole('button', { name: 'Inspect The Tombs of Atuan', exact: true })
  await inspectMiddle.press('Enter')
  const inspectDialog = page.getByRole('dialog', { name: 'Inspect book' })
  await expect(inspectDialog).toContainText('Shelf 1, position 2')
  await expect(inspectDialog).toContainText('The Tombs of Atuan')
  await page.keyboard.press('Escape')
  await expect(inspectDialog).toHaveCount(0)
  await expect(inspectMiddle).toBeFocused()
  await expect(page.getByText('Select books (3 selected)')).toBeVisible()

  // Save the group by name, distribute evenly on Shelf 1, and verify undo/redo/reload.
  await page.getByLabel('Group name (optional)').fill('Earthsea')
  await button(page, 'Save group').press('Enter')
  await expect(page.getByText('Saved group: “Earthsea”')).toBeVisible()

  await page.getByRole('combobox', { name: 'Alignment' }).selectOption('distribute')
  await expect(page.getByText('Order: “A Wizard of Earthsea” → “The Tombs of Atuan” → “The Farthest Shore”')).toBeVisible()
  await button(page, 'Confirm alignment').press('Enter')
  await expect(page.getByText('Moved 3 books as a group to Shelf 1.')).toBeVisible()

  await expect(spine(page, /Shelf 1, position 1 · A Wizard of Earthsea by/)).toBeVisible()
  await expect(spine(page, /Shelf 1, 135 mm from left · The Tombs of Atuan by/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 10 · The Farthest Shore by/)).toBeVisible()

  await button(page, 'Undo').press('Enter')
  await expect(spine(page, /Shelf 1, position 2 · The Tombs of Atuan by/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 3 · The Farthest Shore by/)).toBeVisible()

  await button(page, 'Redo').press('Enter')
  await expect(spine(page, /Shelf 1, 135 mm from left · The Tombs of Atuan by/)).toBeVisible()
  await page.reload()
  await expect(spine(page, /Shelf 1, 135 mm from left · The Tombs of Atuan by/)).toBeVisible()

  // Select a strict subset of a saved group and choose another shelf: permission is required before splitting.
  await button(page, 'Move group').press('Enter')
  await page.getByRole('checkbox', { name: /A Wizard of Earthsea/ }).check()
  await page.getByRole('checkbox', { name: /The Tombs of Atuan/ }).check()
  await page.getByRole('combobox', { name: 'Destination shelf' }).selectOption('3')
  await expect(page.getByText('Moving only part of saved group “Earthsea” splits it across shelves.')).toBeVisible()
  await expect(button(page, 'Confirm split move')).toBeDisabled()
  await button(page, 'Select full group').press('Enter')
  await expect(page.getByText('Select books (3 selected)')).toBeVisible()
  await page.getByRole('combobox', { name: 'Destination shelf' }).selectOption('2')
  await page.getByRole('combobox', { name: 'Alignment' }).selectOption('center')
  await expect(page.getByText('Move 3 books together to Shelf 2, 105–195 mm.')).toBeVisible()
  await button(page, 'Confirm move').press('Enter')
  await expect(page.getByText('Moved 3 books as a group to Shelf 2.')).toBeVisible()

  await expect(spine(page, /Shelf 2, 105 mm from left · A Wizard of Earthsea by/)).toBeVisible()
  await expect(spine(page, /Shelf 2, 135 mm from left · The Tombs of Atuan by/)).toBeVisible()
  await expect(spine(page, /Shelf 2, 165 mm from left · The Farthest Shore by/)).toBeVisible()

  await page.reload()
  await expect(spine(page, /Shelf 2, 165 mm from left · The Farthest Shore by/)).toBeVisible()

  await button(page, 'Focus shelf').press('Enter')
  const focus = page.getByRole('dialog', { name: 'Shelf Focus' })
  await expect(focus.getByText('Shelf 2 of 3')).toBeVisible()
  await focus.getByRole('button', { name: /Inspect The Farthest Shore/ }).press('Enter')
  await expect(page.getByRole('dialog', { name: 'Inspect book' })).toContainText('Shelf 2, 165 mm from left · Group “Earthsea”')
})

test('undersized destination requests permission before splitting, cancel preserves every placement, and mobile stays overflow-free', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')

  for (const [i, title] of ['Left', 'Middle', 'Right'].entries()) {
    await finish(page, title)
    await placeQuick(page, title, `Shelf 1, position ${i + 1}`)
  }
  for (let i = 1; i <= 8; i++) {
    const title = `Filler ${i}`
    await finish(page, title)
    await placeQuick(page, title, `Shelf 2, position ${i}`)
  }

  await button(page, 'Move group').click()
  await button(page, 'Select Shelf 1').click()
  await page.getByRole('combobox', { name: 'Destination shelf' }).selectOption('2')

  await expect(page.getByText('Shelf 2 only has 60 mm of open space, too narrow for this 90 mm group.')).toBeVisible()
  await expect(button(page, 'Move intact to Shelf 3 (0 mm)')).toBeVisible()
  await expect(page.getByText('Shelf 2: “Left”, “Middle” (240–300 mm)')).toBeVisible()
  await expect(page.getByText('Shelf 3: “Right” (0–30 mm)')).toBeVisible()

  const confirmSplit = button(page, 'Confirm split move')
  await expect(confirmSplit).toBeDisabled()

  const overflow = await page.evaluate(() => {
    const editor = document.querySelector('.group-editor')!
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      editor: editor.scrollWidth - editor.clientWidth,
    }
  })
  expect(overflow).toEqual({ page: 0, editor: 0 })

  // Cancelling preserves every placement untouched.
  await button(page, 'Cancel').click()
  for (const [i, title] of ['Left', 'Middle', 'Right'].entries()) {
    await expect(spine(page, new RegExp(`Shelf 1, position ${i + 1} · ${title} by`))).toBeVisible()
  }
  await expect(spine(page, /Shelf 3,/)).toHaveCount(0)
  await page.reload()
  await expect(spine(page, /Shelf 1, position 3 · Right by/)).toBeVisible()

  // Confirming split with explicit permission splits in relative order and supports undo/redo/reload.
  await button(page, 'Move group').click()
  await button(page, 'Select Shelf 1').click()
  await page.getByRole('combobox', { name: 'Destination shelf' }).selectOption('2')
  await page.getByRole('checkbox', { name: 'Allow splitting this group across Shelf 2 and Shelf 3' }).check()
  await expect(confirmSplit).toBeEnabled()
  await confirmSplit.click()
  await expect(page.getByText('Moved 3 grouped books across surfaces in order.')).toBeVisible()

  await expect(spine(page, /Shelf 2, position 9 · Left by/)).toBeVisible()
  await expect(spine(page, /Shelf 2, position 10 · Middle by/)).toBeVisible()
  await expect(spine(page, /Shelf 3, position 1 · Right by/)).toBeVisible()
  await expect(spine(page, /Shelf 1,/)).toHaveCount(0)

  await button(page, 'Undo').click()
  await expect(spine(page, /Shelf 1, position 1 · Left by/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 2 · Middle by/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 3 · Right by/)).toBeVisible()
  await expect(spine(page, /Shelf 3,/)).toHaveCount(0)

  await button(page, 'Redo').click()
  await expect(spine(page, /Shelf 2, position 9 · Left by/)).toBeVisible()
  await expect(spine(page, /Shelf 2, position 10 · Middle by/)).toBeVisible()
  await expect(spine(page, /Shelf 3, position 1 · Right by/)).toBeVisible()

  await page.reload()
  await expect(spine(page, /Shelf 2, position 9 · Left by/)).toBeVisible()
  await expect(spine(page, /Shelf 2, position 10 · Middle by/)).toBeVisible()
  await expect(spine(page, /Shelf 3, position 1 · Right by/)).toBeVisible()
})
