import { expect, test } from '@playwright/test'

test('map, cancel, confirm selected completions and review the same CSV offline', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const preview = async () => {
    await button('Import CSV').click()
    const chooser = page.waitForEvent('filechooser')
    await button('Choose CSV').click()
    await (await chooser).setFiles({
      name: 'books.csv', mimeType: 'text/csv',
      buffer: Buffer.from('Writer,Name,Date\n"Le Guin, Ursula",Tehanu,2000-02-29\n小川,雪,\n,Lost,1999\nA,Owned,unknown'),
    })
    await dialog.getByRole('combobox', { name: 'Title' }).selectOption('1')
    await dialog.getByRole('combobox', { name: 'Author' }).selectOption('0')
    await dialog.getByRole('combobox', { name: 'Finish date' }).selectOption('2')
    await button('Review rows').click()
    await expect(dialog).toContainText('Row 4 · Invalid')
    await expect(dialog).toContainText('Missing author.')
    await expect(dialog.getByRole('button', { name: /Import selected/ })).toBeDisabled()
  }
  await preview()
  await expect(dialog).toContainText('3 new · 0 skipped · 1 invalid')
  await dialog.getByRole('checkbox').first().check()
  await button('Cancel').click()
  await expect(button('Import CSV')).toBeFocused()
  await page.reload()
  await expect(page.getByText('Your shelf is waiting')).toBeVisible()
  await preview()
  await dialog.getByRole('checkbox').first().check()
  await button('Change columns').click()
  await button('Review rows').click()
  await expect(button('Import selected (0)')).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /Tehanu/ }).check()
  await dialog.getByRole('checkbox', { name: /雪/ }).check()
  await button('Import selected (2)').click()
  await expect(page.getByText('Imported 2 completed books.')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await expect(page.getByText(/2 completions/)).toBeVisible()
  for (const [title, date] of [['Tehanu', '2000-02-29'], ['雪', 'Unknown']]) {
    await button('Reading history · ' + title).click()
    await expect(dialog).toContainText('Finished · ' + date)
    await page.keyboard.press('Escape')
  }
  await preview()
  await expect(dialog).toContainText('1 new · 2 skipped · 1 invalid')
  await expect(dialog.getByRole('checkbox')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.getByText(/2 completions/)).toBeVisible()
})

test('review a mixed read, separate a work and re-import the same evidence on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  async function review(source: string, edition: string) {
    await button('Import CSV').click()
    const chooser = page.waitForEvent('filechooser')
    await button('Choose CSV').click()
    await (await chooser).setFiles({ name: 'log.csv', mimeType: 'text/csv',
      buffer: Buffer.from('Title,Author,Finished,Format,Edition,Rating,Scale\nTehanu,Le Guin,2024-02-29,' + edition) })
    await dialog.getByLabel('Source name').fill(source)
    await button('Review rows').click()
  }
  async function apply() {
    await dialog.getByRole('checkbox').check()
    await button('Import selected (1)').click()
    await expect(dialog).toHaveCount(0)
  }
  await review('Notebook', 'Print,Paperback,4,5')
  await apply()
  await review('Player', 'Audiobook,Unabridged,8.30,10')
  await expect(dialog).toContainText('mixed-format')
  await expect(dialog.getByRole('checkbox')).toBeDisabled()
  await dialog.getByLabel('Save row 2 as').selectOption('0')
  await apply()
  await page.reload()
  await button('Reading history · Tehanu').click()
  await expect(dialog).toContainText('Print · Paperback + Audiobook · Unabridged')
  await dialog.getByText('Source records (2)').click()
  await expect(dialog.getByText('Original rating · 8.30 / 10')).toBeVisible()
  await button('Separate work · Player · Row 2').click()
  await button('Cancel').click()
  await dialog.getByText('Source records (2)').click()
  await button('Separate work · Player · Row 2').click()
  await button('Confirm separation').click()
  await expect(dialog).toContainText('Moved to a separate work')
  await button('Close reading history').click()
  await expect(page.getByRole('listitem')).toHaveCount(2)
  await review('Player', 'Audiobook,Unabridged,8.30,10')
  await expect(dialog).toContainText('Already imported')
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
})

for (const [width, height] of [[320, 568], [844, 390], [1440, 900]]) {
test(`a retained source date that supports a match is labelled apart from the shown finish date at ${width}×${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height })
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const title = 'Ein außerordentlich langer Titel über Leuchttürme Gezeiten und Wörterbücher'
  const pocket = 'Pocket log kept on the night train between Rotterdam and Hamburg'
  async function review(source: string, date: string) {
    await button('Import CSV').click()
    const chooser = page.waitForEvent('filechooser')
    await button('Choose CSV').click()
    await (await chooser).setFiles({ name: 'log.csv', mimeType: 'text/csv',
      buffer: Buffer.from(`Title,Author,Finished,Format,Edition,Rating,Scale\n${title},Le Guin,${date},Print,Paperback,4.25,5`) })
    await dialog.getByLabel('Source name').fill(source)
    await button('Review rows').click()
  }
  async function apply(choice?: string) {
    if (choice) await dialog.getByLabel('Save row 2 as').selectOption(choice)
    await dialog.getByRole('checkbox').check()
    await button('Import selected (1)').click()
    await expect(dialog).toHaveCount(0)
  }
  await review('Notebook', '2000-02-29')
  await apply()
  await review(pocket, '2000-03-08')
  await apply('0')
  await review('Journal', '2000-03-08')
  const reason = dialog.locator('.match-reason')
  await expect(reason).toHaveText(`Same edition and date as the ${pocket} record (2000-03-08). Link without adding a completion.`)
  const saved = dialog.getByRole('region', { name: 'Saved read 1' })
  await expect(saved.getByRole('definition').first()).toHaveText('2000-02-29')
  await expect(saved.getByRole('term').first()).toHaveText('Shown finish date')
  const matched = saved.locator('.matched-record')
  await expect(matched).toContainText(`Matching record ${pocket} · 2000-03-08 · Print · Paperback`)
  await expect(matched).toContainText('Linking keeps the shown finish date, 2000-02-29.')
  await expect(dialog.getByLabel('Save row 2 as')).toHaveValue('0')
  // Dates and scores stay whole, and nothing scrolls sideways.
  const pieces = dialog.locator('.together')
  expect(await pieces.count()).toBeGreaterThan(5)
  const broken = await pieces.evaluateAll(els => els.flatMap(el => {
    const lines = new Set([...el.getClientRects()].map(r => Math.round(r.top)))
    return lines.size === 1 ? [] : [el.textContent + ' ' + JSON.stringify([...el.getClientRects()].map(r => [r.x, r.y, r.width, r.height]))]
  }))
  expect(broken).toEqual([])
  expect(await dialog.evaluate(el => [el, el.querySelector('.csv-body')!].every(box => box.scrollWidth <= box.clientWidth))).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const [i, part] of [reason, matched].entries()) {
    await part.evaluate(el => el.scrollIntoView({ block: 'start' }))
    await page.screenshot({ path: test.info().outputPath(`retained-${width}-${i}.png`) })
  }
})
}

test('long finish and rating text wraps inside the review at 320px while short dates and scores stay whole', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const unbroken = 'Finished-on-the-overnight-ferry-somewhere-past-the-lighthouse-0000'
  const rows = [
    'Title,Author,Finished,Format,Edition,Rating,Scale',
    'Lighthouse,Woolf,Thursday 23 September at 10 in the morning local time,Print,Original,4.2,5',
    'Ferry,Jansson,2025-08-03,Print,Original,Excellent review with long freeform text,10',
    `Tides,Carson,${unbroken},Print,Original,${'9'.repeat(48)},${'1'.repeat(40)}`,
    'Harbor,Ozeki,2024-01-15,Print,Original,4.25,5',
  ]
  await button('Import CSV').click()
  const chooser = page.waitForEvent('filechooser')
  await button('Choose CSV').click()
  await (await chooser).setFiles({ name: 'logs.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) })
  await button('Review rows').click()
  await expect(dialog.locator('.csv-row')).toHaveCount(4)
  for (const text of ['Thursday 23 September at 10 in the morning local time', unbroken,
    'Excellent review with long freeform text / 10', `${'9'.repeat(48)} / ${'1'.repeat(40)}`, '2025-08-03', '4.25 / 5'])
    await expect(dialog.locator('.together', { hasText: text })).toHaveCount(1)
  const lines = (text: string) => dialog.locator('.together', { hasText: text }).evaluate(el =>
    new Set([...el.getClientRects()].map(r => Math.round(r.top))).size)
  for (const short of ['2025-08-03', '2024-01-15', '4.25 / 5']) expect(await lines(short)).toBe(1)
  expect(await dialog.evaluate(el => [el, el.querySelector('.csv-body')!, ...el.querySelectorAll('.csv-row')]
    .every(box => box.scrollWidth <= box.clientWidth))).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('long-values-320.png'), fullPage: true })
})
