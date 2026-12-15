import { test, expect, type Page } from '@playwright/test'

async function finish(page: Page, title: string) {
  await page.getByLabel('Book title').fill(title)
  await page.getByLabel('Author').fill('Ursula K. Le Guin')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Add to library' }).click()
  await expect(page.getByRole('status')).toContainText(title)
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const spine = (page: Page, label: RegExp | string) =>
  page.getByRole('region', { name: 'Reading Nook' }).getByRole('img', { name: label })

async function stack(page: Page, titles: string[]) {
  for (const [index, title] of titles.entries()) {
    await finish(page, title)
    await button(page, 'Place on shelf · ' + title).press('Enter')
    if (!index) await page.getByRole('radio', { name: 'Shelf 1, position 1', exact: true }).check()
    await button(page, 'Snap or fine-tune').press('Enter')
    await page.getByRole('combobox', { name: 'Orientation' }).selectOption('stacked')
    if (index) await page.getByRole('combobox', { name: 'Snap beside' })
      .selectOption({ label: `Stack on “${titles[index - 1]}” · 0 mm` })
    await button(page, 'Confirm placement').press('Enter')
    await expect(page.getByText(`${index + 1} on display`)).toBeVisible()
  }
}

test('a guest previews every orientation with its width, height and depth by keyboard offline', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  await finish(page, 'Tehanu')
  await button(page, 'Place on shelf · Tehanu').press('Enter')
  await page.getByRole('radio', { name: 'Shelf 1, position 1', exact: true }).check()
  await page.getByRole('button', { name: 'Confirm placement' }).press('Enter')
  await expect(page.getByText('1 on display')).toBeVisible()

  await button(page, 'Move · Tehanu').press('Enter')
  const orientation = page.getByRole('combobox', { name: 'Orientation' })
  const snap = page.getByRole('combobox', { name: 'Snap beside' })
  // Nothing to snap beside yet, so the first enabled control is the orientation.
  await expect(snap).toBeDisabled()
  await expect(orientation).toBeFocused()
  const shelf = page.getByRole('group', { name: 'Shelf arrangement' })
  const feedback = page.locator('.clearance')
  const expected = {
    upright: ['30', '220', '150'],
    leaning: ['97', '219', '150'],
    'face-out': ['150', '220', '30'],
    angled: ['111', '220', '141'],
    stacked: ['220', '30', '150'],
  }
  for (const [name, [width, height, depth]] of Object.entries(expected)) {
    await orientation.selectOption(name)
    await page.getByRole('spinbutton', { name: 'From left (mm)' }).fill('1')
    await expect(feedback).toContainText(`Width ${width} of 300 mm`)
    await expect(feedback).toContainText(`Height ${height} of 225 mm`)
    await expect(feedback).toContainText(`Depth ${depth} of 180 mm`)
    await expect(shelf.getByRole('img')).toHaveAttribute('data-orientation', name)
  }
  // A copy too wide for the remaining shelf is refused with the limit it exceeds.
  await page.getByRole('spinbutton', { name: 'From left (mm)' }).fill('90')
  await expect(page.getByText('Enter a whole number from 0 to 80 mm.')).toBeVisible()
  await expect(button(page, 'Confirm move')).toBeDisabled()

  await orientation.selectOption('leaning')
  await page.getByRole('spinbutton', { name: 'From left (mm)' }).fill('40')
  await button(page, 'Confirm move').press('Enter')
  await expect(page.getByText('Moved “Tehanu” on Shelf 1, 40 mm from left · Leaning.')).toBeVisible()
  await expect(spine(page, /Shelf 1, 40 mm from left · Leaning · Tehanu/)).toBeVisible()
  await page.reload()
  await expect(spine(page, /Shelf 1, 40 mm from left · Leaning · Tehanu/)).toBeVisible()
})

test('removing a middle volume settles the stack with no overlap, by keyboard, and survives undo, redo and reload', async ({ page }) => {
  await page.goto('/')
  await stack(page, ['Base', 'Middle', 'Top'])
  await expect(spine(page, /Shelf 1, position 1 · Stacked \(30 mm up\) · Middle/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 1 · Stacked \(60 mm up\) · Top/)).toBeVisible()

  const rise = async (title: string) => {
    const box = (await spine(page, new RegExp(`· ${title} by`)).boundingBox())!
    return { bottom: box.y + box.height, top: box.y }
  }
  const above = async (upper: string, lower: string) => {
    const [high, low] = [await rise(upper), await rise(lower)]
    expect(high.bottom).toBeLessThanOrEqual(low.top + 1)
  }
  await above('Middle', 'Base')
  await above('Top', 'Middle')

  await button(page, 'Move · Middle').press('Enter')
  // Opening the editor on a stacked volume changes nothing until the reader chooses something.
  await expect(page.getByText('Choose a new position to preview a move.')).toBeVisible()
  await expect(button(page, 'Confirm move')).toBeDisabled()
  const unshelve = button(page, 'Unshelve')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('combobox', { name: 'Orientation' })).toBeFocused()
  await unshelve.focus()
  await page.keyboard.press('Enter')

  const nook = page.getByRole('region', { name: 'Reading Nook' })
  await expect(nook.getByText('2 on display')).toBeVisible()
  await expect(nook).toContainText('Unshelved “Middle”. The book above it settled down the stack.')
  await expect(nook).toBeFocused()
  await expect(spine(page, /Shelf 1, position 1 · Stacked \(30 mm up\) · Top/)).toBeVisible()
  await above('Top', 'Base')
  await expect(button(page, 'Place on shelf · Middle')).toBeVisible()

  await button(page, 'Undo').press('Enter')
  await expect(spine(page, /Stacked \(30 mm up\) · Middle/)).toBeVisible()
  await expect(spine(page, /Stacked \(60 mm up\) · Top/)).toBeVisible()
  await above('Top', 'Middle')
  await button(page, 'Redo').press('Enter')
  await expect(spine(page, /Stacked \(30 mm up\) · Top/)).toBeVisible()
  await expect(nook.getByText('2 on display')).toBeVisible()

  await page.reload()
  await expect(spine(page, /Shelf 1, position 1 · Stacked \(30 mm up\) · Top/)).toBeVisible()
  await expect(spine(page, /Shelf 1, position 1 · Stacked · Base/)).toBeVisible()
  await above('Top', 'Base')
})

test('Shelf Focus shows stacked books in order without sideways overflow on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await stack(page, ['Base', 'Middle', 'Top'])
  await button(page, 'Focus shelf').press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Shelf Focus' })
  const stacked = dialog.getByRole('group', { name: 'Stack of 3 books' })
  await expect(stacked.getByRole('button')).toHaveCount(3)
  const base = await stacked.getByRole('button', { name: /^Inspect Base / }).boundingBox()
  const top = await stacked.getByRole('button', { name: /^Inspect Top .*Stacked \(60 mm up\)/ }).boundingBox()
  expect(top!.y + top!.height).toBeLessThanOrEqual(base!.y + 1)
  await stacked.getByRole('button', { name: /^Inspect Middle / }).press('Enter')
  await expect(page.getByRole('dialog', { name: 'Inspect book' })).toContainText('Stacked (30 mm up)')
  await page.keyboard.press('Escape')

  const overflow = await page.evaluate(() => {
    const view = document.querySelector('dialog.shelf-focus')!
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dialog: view.scrollWidth - view.clientWidth,
    }
  })
  expect(overflow).toEqual({ page: 0, dialog: 0 })
})
