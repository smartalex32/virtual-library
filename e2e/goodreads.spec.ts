import { expect, test } from '@playwright/test'

test('review Goodreads shelves offline and repeat the export without duplicating a completion', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  async function review() {
    await button('Import CSV').click()
    const chooser = page.waitForEvent('filechooser')
    await button('Choose CSV').click()
    await (await chooser).setFiles({
      name: 'goodreads_library_export.csv', mimeType: 'text/csv',
      buffer: Buffer.from('Book Id,Title,Author,Exclusive Shelf,Date Read,ISBN\n1,East,A,read,2022/04,="012345678X"\n' +
        '2,West,B,currently-reading,,\n3,North,C,to-read,,\n4,South,D,owned,2020,'),
    })
    await expect(dialog).toContainText('Goodreads library')
    await button('Review rows').click()
    await expect(dialog).toContainText('ISBN · 012345678X')
  }
  await review()
  await expect(dialog).toContainText('Finished · 2022-04')
  await button('Select all new books (3)').click()
  await expect(dialog.getByRole('checkbox', { name: /Save as reading/ })).toBeChecked()
  await expect(dialog.getByRole('checkbox', { name: /Save as planned/ })).toBeChecked()
  await button('Import selected (3)').click()
  await expect(page.getByText(/Saved your Goodreads selection/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('region', { name: /Reading list/ })).toContainText('Reading · 0%')
  await expect(page.getByRole('region', { name: /Reading list/ })).toContainText('Planned')
  await expect(page.getByText(/archived · 1 completion$/)).toBeVisible()
  await button('Track reading · West').click()
  await dialog.getByText('Original reading list entry').click()
  await expect(dialog).toContainText('Exclusive shelf · currently-reading')
  await button('Close reading history').click()
  await review()
  await expect(dialog).toContainText('3 skipped · 1 invalid')
  await expect(button('Import selected (0)')).toBeDisabled()
})
