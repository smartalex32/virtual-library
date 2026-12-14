import { expect, test, type Locator } from '@playwright/test'

// Count the text lines an element's own text occupies, from the line boxes of
// its text rather than its element boxes.
const textLines = (el: Element) => {
  const range = document.createRange()
  range.selectNodeContents(el)
  return new Set([...range.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top + r.height / 2))).size
}

// Text line boxes of a group, merged per line and sorted top to bottom.
const lineBoxes = (group: Locator) => group.evaluate(el => {
  const range = document.createRange()
  range.selectNodeContents(el)
  const lines: { top: number; bottom: number }[] = []
  for (const r of [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0).sort((a, b) => a.top - b.top)) {
    const last = lines.at(-1)
    if (last && r.top < last.bottom - 2) last.bottom = Math.max(last.bottom, r.bottom)
    else lines.push({ top: r.top, bottom: r.bottom })
  }
  return lines
})

// Separators found at the start of a wrapped line, with the text after them.
const strandedSeparators = (group: Locator) => group.evaluate(el => {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const chars: { char: string; top: number; left: number }[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (let i = 0; i < node.textContent!.length; i++) {
      const char = node.textContent![i]
      if (!char.trim()) continue
      const range = document.createRange()
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      const rect = range.getClientRects()[0]
      if (rect) chars.push({ char, top: Math.round(rect.top), left: rect.left })
    }
  }
  return chars.flatMap((c, i) => c.char === '·' && i > 0 && c.top !== chars[i - 1].top
    ? [chars.slice(i, i + 12).map(c => c.char).join('')] : [])
})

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
  await page.addScriptTag({ content: `window.textLines = ${textLines}` })
  const broken = await pieces.evaluateAll(els => els.flatMap(el =>
    (window as unknown as { textLines: (el: Element) => number }).textLines(el) === 1 ? [] : [el.textContent]))
  expect(broken).toEqual([])
  // Parenthesised and closing punctuation stays on the date's line.
  expect(await reason.locator('.together').allTextContents()).toEqual(['(2000-03-08).'])
  await expect(matched.locator('.together').last()).toHaveText('2000-02-29.')
  expect(await strandedSeparators(saved)).toEqual([])
  if (width === 844) await expectCompactDetails(dialog)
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
  await page.addScriptTag({ content: `window.textLines = ${textLines}` })
  const lines = (text: string) => dialog.locator('.together', { hasText: text }).evaluate(el =>
    (window as unknown as { textLines: (el: Element) => number }).textLines(el))
  for (const short of ['2025-08-03', '2024-01-15', '4.25 / 5']) expect(await lines(short)).toBe(1)
  expect(await dialog.evaluate(el => [el, el.querySelector('.csv-body')!, ...el.querySelectorAll('.csv-row')]
    .every(box => box.scrollWidth <= box.clientWidth))).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: test.info().outputPath('long-values-320.png'), fullPage: true })
})

// Incoming details read as one compact block beside a taller saved read.
async function expectCompactDetails(dialog: Locator) {
  const row = dialog.locator('.csv-row.match').last()
  const incoming = await lineBoxes(row.locator('.incoming'))
  const side = await row.locator('.match-side').boundingBox()
  expect(incoming.length).toBeGreaterThan(4)
  expect(side!.height).toBeGreaterThan(incoming.at(-1)!.bottom - incoming[0].top + 100)
  const gaps = incoming.slice(1).map((line, i) => Math.round(line.top - incoming[i].bottom))
  expect(Math.max(...gaps), JSON.stringify(gaps)).toBeLessThan(16)
  expect(incoming[0].top - side!.y).toBeLessThan(16)
  expect(await dialog.evaluate(el => [el, el.querySelector('.csv-body')!, ...el.querySelectorAll('.csv-row')]
    .every(box => box.scrollWidth <= box.clientWidth))).toBe(true)
}

for (const [width, height] of [[320, 568], [844, 390]]) {
test(`a near match keeps incoming details together and spaces the save choice from the saved read at ${width}×${height}`, async ({ page }) => {
  await page.setViewportSize({ width, height })
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  async function review(source: string, date: string) {
    await button('Import CSV').click()
    const chooser = page.waitForEvent('filechooser')
    await button('Choose CSV').click()
    await (await chooser).setFiles({ name: 'log.csv', mimeType: 'text/csv',
      buffer: Buffer.from(`Title,Author,Finished,Format,Edition,Rating,Scale\nTehanu,Le Guin,${date},Print,Paperback,4.25,5`) })
    await dialog.getByLabel('Source name').fill(source)
    await button('Review rows').click()
  }
  await review('Notebook', '2000-02-29')
  await dialog.getByRole('checkbox').check()
  await button('Import selected (1)').click()
  await expect(dialog).toHaveCount(0)
  await review('Journal', '2000-03-03')
  await expect(dialog.locator('.match-reason')).toContainText('within three days')
  const saved = dialog.getByRole('region', { name: 'Saved read 1' })
  const label = dialog.getByText('Save row 2 as')
  const [savedLines, labelLines] = [await lineBoxes(saved), await lineBoxes(label)]
  expect(labelLines[0].top - savedLines.at(-1)!.bottom).toBeGreaterThanOrEqual(10)
  expect(await strandedSeparators(saved)).toEqual([])
  if (width === 844) await expectCompactDetails(dialog)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await dialog.locator('.csv-row.match').evaluate(el => el.scrollIntoView({ block: 'start' }))
  await page.screenshot({ path: test.info().outputPath(`near-${width}.png`) })
})
}

test('new, invalid and skipped rows with long values keep their details aligned and readable at 844×390', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto('/')
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const title = 'An exceptionally extensive history of the old river and the red stone bridge by the bright white birches in winter'
  const rating = 'Excellent review with long freeform text and detailed comments on each part of this novel for export from another service'
  const rows = [
    'Title,Author,Finished,Format,Edition,Rating,Scale',
    `${title},Author,Thursday 23 September at 10 in the morning local time,Print,Original,4.2,5`,
    `Ferry,Jansson,2025-08-03,Print,Original,${rating},10`,
    `Ferry,Jansson,2025-08-03,Print,Original,${rating},10`,
  ]
  await button('Import CSV').click()
  const chooser = page.waitForEvent('filechooser')
  await button('Choose CSV').click()
  await (await chooser).setFiles({ name: 'logs.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) })
  await button('Review rows').click()
  await expect(dialog).toContainText('1 new · 1 skipped · 1 invalid')
  await page.evaluate(() => document.fonts.ready)
  for (const status of ['error', 'add', 'skip']) {
    const row = dialog.locator(`.csv-row.${status}`)
    // Every detail starts at the row's left edge, has room for text and wraps
    // into full-width lines rather than one character per line.
    const details = await row.evaluate(el => {
      const left = el.getBoundingClientRect().left
      return [...el.querySelectorAll('.incoming > *')].map(child => {
        const range = document.createRange()
        range.selectNodeContents(child)
        const lines = [...range.getClientRects()].filter(r => r.width > 0)
        const text = (child as HTMLElement).innerText
        return { text: text.slice(0, 30), chars: text.length, offset: Math.round(child.getBoundingClientRect().left - left),
          width: Math.round(child.getBoundingClientRect().width), widest: Math.round(Math.max(...lines.map(r => r.width))),
          lines: new Set(lines.map(r => Math.round(r.top + r.height / 2))).size }
      })
    })
    expect(details.length, status).toBeGreaterThan(3)
    for (const detail of details) {
      expect(detail.offset, JSON.stringify(detail)).toBe(0)
      expect(detail.width, JSON.stringify(detail)).toBeGreaterThan(400)
      expect(detail.chars / detail.lines, JSON.stringify(detail)).toBeGreaterThanOrEqual(Math.min(detail.chars, 30))
    }
    expect(Math.max(...details.map(d => d.widest)), status).toBeGreaterThan(300)
    if (status === 'add') {
      const [confirm, rowBox] = [await row.locator('.confirm-row').boundingBox(), await row.boundingBox()]
      expect(confirm!.x - rowBox!.x).toBeGreaterThan(Math.max(...details.map(d => d.offset + d.width)))
    } else await expect(row.locator('.confirm-row')).toHaveCount(0)
    await row.evaluate(el => el.scrollIntoView({ block: 'start' }))
    await page.screenshot({ path: test.info().outputPath(`landscape-${status}-long.png`) })
  }
  expect(await dialog.evaluate(el => [el, el.querySelector('.csv-body')!, ...el.querySelectorAll('.csv-row')]
    .every(box => box.scrollWidth <= box.clientWidth))).toBe(true)
})
