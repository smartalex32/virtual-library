import { expect, test } from '@playwright/test'

test('curate an earlier-year printable retrospective offline without publishing or leaking excluded material', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)

  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const totalsDialog = page.getByRole('dialog', { name: 'Reading totals' })
  const previewDialog = page.getByRole('dialog', { name: /Printable preview/ })

  const png = await page.getByRole('heading', { level: 1 }).screenshot()

  // Book 1: Piranesi (2021-05, mixed Print + Audiobook, estimated pages, missing audio, rating 4.5, catalog Favorite, 2 memories, 1 with photo)
  await page.getByLabel('Book title').fill('Piranesi')
  await page.getByLabel('Author', { exact: true }).fill('Susanna Clarke')
  await page.getByRole('checkbox').check()
  await button('Add to library').click()
  await button('Reading history · Piranesi').click()
  await button('Edit read 1').click()
  await dialog.getByLabel('Print', { exact: true }).check()
  await dialog.getByLabel('Audiobook', { exact: true }).check()
  await dialog.getByLabel('Finished', { exact: true }).fill('2021-05')
  await dialog.getByLabel('Pages read').fill('245')
  await dialog.getByLabel('Estimated pages').check()
  await dialog.getByLabel('Rating for this read').selectOption({ label: '4.5 stars' })
  await button('Save read').click()
  await button('Close reading history').click()

  await button('Journal · Piranesi').click()
  await button('Favorite').click()
  await button('Write a note').click()
  await dialog.getByLabel('Note', { exact: true }).fill('Kept note about the statues and tides.')
  await dialog.getByLabel('Event date').fill('2021-05-12')
  await button('Save note').click()
  await button('Add photo').click()
  await dialog.getByLabel('Private photo').setInputFiles({ name: 'tides.png', mimeType: 'image/png', buffer: png })
  await dialog.getByLabel('Caption').fill('Sea tide photo')
  await button('Save photo').click()

  await button('Write a note').click()
  await dialog.getByLabel('Note', { exact: true }).fill('Secret second note left unchecked.')
  await dialog.getByLabel('Event date').fill('2021-05-13')
  await button('Save note').click()
  await button('Close journal').click()

  // Book 2: Earthsea (2021 year-only, Print missing pages, rating 3, private memory)
  await page.getByLabel('Book title').fill('A Wizard of Earthsea')
  await page.getByLabel('Author', { exact: true }).fill('Ursula K. Le Guin')
  await page.getByRole('checkbox').check()
  await button('Add to library').click()
  await button('Reading history · A Wizard of Earthsea').click()
  await button('Edit read 1').click()
  await dialog.getByLabel('Print', { exact: true }).check()
  await dialog.getByLabel('Finished', { exact: true }).fill('2021')
  await dialog.getByLabel('Rating for this read').selectOption({ label: '3 stars' })
  await button('Save read').click()
  await button('Close reading history').click()

  await button('Journal · A Wizard of Earthsea').click()
  await button('Write a note').click()
  await dialog.getByLabel('Note', { exact: true }).fill('Excluded book memory should never leak.')
  await dialog.getByLabel('Event date').fill('2021')
  await button('Save note').click()
  await button('Close journal').click()

  // Book 3: Dune (~2021 approximate date, must stay out of dated year selector and totals)
  await page.getByLabel('Book title').fill('Dune')
  await page.getByLabel('Author', { exact: true }).fill('Frank Herbert')
  await page.getByRole('checkbox').check()
  await button('Add to library').click()
  await button('Reading history · Dune').click()
  await button('Edit read 1').click()
  await dialog.getByLabel('Finished', { exact: true }).fill('~2021')
  await button('Save read').click()
  await button('Close reading history').click()

  // Book 4: Undated book
  await page.getByLabel('Book title').fill('Tehanu')
  await page.getByLabel('Author', { exact: true }).fill('Ursula K. Le Guin')
  await page.getByRole('checkbox').check()
  await button('Add to library').click()

  // Track requests during offline retrospective curation and preview to verify zero publish requests.
  const requests: string[] = []
  page.on('request', req => requests.push(req.url()))

  await button('Reading totals').click()
  await button('Retrospective').click()

  const yearSelect = totalsDialog.getByLabel('Retrospective year')
  await expect(yearSelect.locator('option')).toHaveText(['2021'])
  await expect(totalsDialog).toContainText('1 month-only read, 1 year-only read')
  await expect(totalsDialog).toContainText('1 approximate finish marked Around 2021 (~2021)')
  await expect(totalsDialog).toContainText('1 undated read in your catalog')
  await expect(totalsDialog).toContainText('Audio durations at 1× are missing for 1 included audiobook read')
  await expect(totalsDialog).toContainText('Page counts are missing for 1 included print or ebook read')

  // Uncheck A Wizard of Earthsea -> its memory checkbox disables and stays excluded.
  await totalsDialog.locator('.retrospective-pick-row', { hasText: 'A Wizard of Earthsea' }).getByRole('checkbox').uncheck()
  const excludedMemoryRow = totalsDialog.locator('.retrospective-memory-pick', { hasText: 'Excluded book memory should never leak.' })
  await expect(excludedMemoryRow.getByRole('checkbox')).toBeDisabled()

  // Select only the first Piranesi memory, leaving its photo and second note unchecked.
  const keptMemoryRow = totalsDialog.locator('.retrospective-memory-pick', { hasText: 'Kept note about the statues and tides.' })
  await keptMemoryRow.getByRole('checkbox').first().check()
  await expect(keptMemoryRow.getByLabel(/Include photo/)).not.toBeChecked()

  await button('Preview printable retrospective').click()
  await expect(previewDialog).toBeVisible()
  await expect(previewDialog).toContainText('Private preview · Nothing is published or shared')
  await expect(previewDialog).toContainText('2021 in Books')
  await expect(previewDialog).toContainText('Favorite books (1)')
  await expect(previewDialog).toContainText('Piranesi')
  await expect(previewDialog).toContainText('2021-05')
  await expect(previewDialog).toContainText('May 2021')
  await expect(previewDialog).toContainText('245 pages (estimated)')
  await expect(previewDialog).toContainText('0 reads missing pages')
  await expect(previewDialog).toContainText('Audio length missing')
  await expect(previewDialog).toContainText('Kept note about the statues and tides.')
  // Excluded book, its coverage notes, its memory, unchecked second note, ratings, and unapproved photo must be absent.
  await expect(previewDialog).not.toContainText('A Wizard of Earthsea')
  await expect(previewDialog).not.toContainText('Page counts are missing')
  await expect(previewDialog).not.toContainText('Excluded book memory should never leak.')
  await expect(previewDialog).not.toContainText('Secret second note left unchecked.')
  await expect(previewDialog).not.toContainText('Dune')
  await expect(previewDialog).not.toContainText('4.5 / 5')
  await expect(previewDialog).not.toContainText('Sea tide photo')
  await expect(previewDialog.getByRole('img', { name: 'Sea tide photo' })).toHaveCount(0)

  // Verify printable behavior: window.print trigger and print media hides app shell & .no-print controls.
  await page.evaluate(() => {
    (window as unknown as { __printed?: number }).__printed = 0
    window.print = () => { (window as unknown as { __printed?: number }).__printed! += 1 }
  })
  await button('Print retrospective').click()
  expect(await page.evaluate(() => (window as unknown as { __printed?: number }).__printed)).toBe(1)

  await page.emulateMedia({ media: 'print' })
  await expect(previewDialog.locator('.retrospective-sheet')).toBeVisible()
  await expect(previewDialog.locator('.no-print')).toBeHidden()
  await expect(page.locator('header').first()).toBeHidden()
  await page.emulateMedia({ media: 'screen' })

  await button('Back to curation').click()
  await expect(previewDialog).toHaveCount(0)
  await expect(button('Preview printable retrospective')).toBeFocused()

  // Now opt into the photo and ratings and verify both appear cleanly without download links.
  await keptMemoryRow.getByLabel(/Include photo/).check()
  await totalsDialog.getByLabel('Include read ratings').check()
  await button('Preview printable retrospective').click()
  await expect(previewDialog).toContainText('4.5 / 5')
  const photo = previewDialog.getByRole('img', { name: 'Sea tide photo' })
  await expect(photo).toBeVisible()
  await expect(photo).toHaveJSProperty('complete', true)
  await expect.poll(() => photo.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(previewDialog.getByRole('link', { name: /Download/ })).toHaveCount(0)
  expect(requests.filter(url => !url.startsWith('blob:'))).toEqual([])

  await button('Close printable preview').click()
  await button('Close reading totals').click()

  // Reload and confirm curation/preview mutated nothing in the catalog.
  await page.reload()
  await expect(page.getByRole('heading', { name: /Completed books 4/ })).toBeVisible()
})
