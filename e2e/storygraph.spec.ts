import { expect, test } from '@playwright/test'

test('review StoryGraph rereads separately offline and reopen the original scores', async ({ page, context }) => {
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
    await (await chooser).setFiles('e2e/fixtures/storygraph-redacted.csv')
    await expect(dialog).toContainText('StoryGraph library')
    await button('Review rows').click()
    await expect(dialog).toContainText('Original rating · 4.25 / 5')
  }
  await review()
  await dialog.getByRole('checkbox', { name: /Row 2 · Read 1/ }).check()
  await expect(dialog.getByRole('checkbox', { name: /Row 2 · Read 2/ })).not.toBeChecked()
  await button('Select all new entries (10)').click()
  await button('Import selected (10)').click()
  await expect(page.getByText(/Saved your StoryGraph selection/)).toBeVisible()
  await page.reload()
  await expect(page.getByText(/archived · 6 completions/)).toBeVisible()
  await button('Reading history · Example 1').click()
  await dialog.getByText('Source records (1)').last().click()
  await expect(dialog.getByText('Original rating · 4.25 / 5')).toBeVisible()
  await button('Close reading history').click()
  await review()
  await expect(dialog).toContainText('10 skipped · 0 invalid')
  await expect(button('Import selected (0)')).toBeDisabled()
})

test('keep generic mapping available for logs with reading status and date columns', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Import CSV' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choose CSV' }).click()
  await (await chooser).setFiles({
    name: 'log.csv', mimeType: 'text/csv',
    buffer: Buffer.from('Title,Author,Finished,Read Status,Dates Read\nOne,A,2021,finished,2021'),
  })
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('combobox', { name: 'Finish date' })).toHaveValue('2')
  await dialog.getByRole('button', { name: 'Review rows' }).click()
  await expect(dialog).toContainText('Finished · 2021')
})
