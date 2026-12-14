import { expect, test } from '@playwright/test'

test('pause, reopen and cancel a large import offline, then save a selection and see its history once', async ({ page, context }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)
  await page.reload()
  const dialog = page.getByRole('dialog')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const start = async () => {
    await button('Import CSV').click()
    const picker = page.waitForEvent('filechooser')
    await button('Choose CSV').click()
    await (await picker).setFiles({
      name: 'books.csv', mimeType: 'text/csv',
      buffer: Buffer.from('Title,Author,Finished\n' + Array.from({ length: 500 }, (_, i) =>
        `Volume ${i + 1},Writer,2024`).join('\n')),
    })
    await dialog.getByLabel('Source name').fill('Notebook')
  }
  await start()
  // Respond as soon as the progress bar appears, even on fast machines.
  await dialog.evaluate(el => {
    const observer = new MutationObserver(() => {
      const pause = [...el.querySelectorAll('button')].find(b => b.textContent === 'Pause review')
      if (el.querySelector('progress') && pause) {
        observer.disconnect()
        pause.click()
      }
    })
    observer.observe(el, { subtree: true, childList: true })
  })
  await button('Review rows').click()
  await expect(page.getByText(/Review paused/)).toBeVisible()
  await page.reload()
  await button('Import CSV').click()
  await expect(dialog).toContainText('of 500 rows checked')
  await button('Resume review').click()
  await expect(dialog).toContainText('500 new')
  await button('Cancel').click()
  await page.reload()
  await expect(page.getByText('Your shelf is waiting')).toBeVisible()
  await start()
  await button('Review rows').click()
  const last = dialog.getByRole('checkbox', { name: /Volume 500$/ })
  await last.check()
  await button('Save & close').click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await button('Import CSV').click()
  await expect(dialog).toContainText('1 selected')
  await button('Resume review').click()
  await expect(last).toBeChecked()
  await button('Import selected (1)').click()
  await expect(dialog).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('listitem')).toHaveCount(1)
  await expect(button('Reading history · Volume 500')).toBeVisible()
  await button('Import CSV').click()
  await dialog.getByText('Import history (1)').click()
  await expect(dialog).toContainText('Notebook')
  await expect(dialog).toContainText('1 added · 0 updated')
  await expect(button('Resume review')).toHaveCount(0)
})
