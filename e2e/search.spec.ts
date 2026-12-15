import { expect, test } from '@playwright/test'

test('search and inspect placed and unshelved books by keyboard offline', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await context.setOffline(true)

  async function add(title: string, author: string) {
    await page.getByLabel('Book title').fill(title)
    await page.getByLabel('Author', { exact: true }).fill(author)
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Add to library' }).click()
    await expect(page.getByRole('listitem').first()).toContainText(title)
  }

  await add('銀河鉄道の夜', '宮沢賢治')
  await page.getByRole('button', { name: /Place on shelf/ }).click()
  await page.getByRole('radio', { name: 'Shelf 2, position 7' }).check()
  await page.getByRole('button', { name: 'Confirm placement' }).click()
  await expect(page.getByText('1 on display')).toBeVisible()
  const longTitle = 'حكايات من مكتبة المدينة القديمة ورحلة طويلة بين الكتب حتى نهاية الشتاء'
  await add(longTitle, 'ليلى حسن')
  await page.reload()

  const search = page.getByRole('searchbox')
  const results = page.getByRole('listitem')
  const details = page.getByRole('dialog', { name: 'Inspect book' })
  await expect(search).toBeVisible()
  await page.getByRole('button', { name: 'Add to library' }).press('Tab')
  await expect(page.getByRole('button', { name: 'Plan to read' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Reading totals' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(search).toBeFocused()
  await page.keyboard.insertText('نهاية الشتاء')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Unshelved')
  await page.keyboard.press('Enter')
  await expect(details.getByRole('heading')).toHaveText(longTitle)
  await expect(details).toContainText('Unshelved')
  await expect(details).not.toContainText(/Shelf|position/i)
  await page.keyboard.press('Escape')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('نهاية الشتاء')

  await search.fill('宮沢')
  await expect(results).toHaveCount(1)
  await expect(results).toContainText('Shelf 2, position 7')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  const inspect = results.getByRole('button', { name: /Inspect 銀河鉄道の夜/ })
  await expect(inspect).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(details.getByRole('heading')).toHaveText('銀河鉄道の夜')
  await expect(details).toContainText('Shelf 2, position 7')
  await page.keyboard.press('Enter')
  await expect(inspect).toBeFocused()

  await search.fill('no such book')
  await expect(results).toHaveCount(0)
  await expect(page.getByText(/No matches/)).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Clear search' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('')
  await expect(results).toHaveCount(2)
  await expect(page.getByText('1 on display')).toBeVisible()
})

test('a narrow phone can inspect a long result and return to the same search', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true })
  try {
    await page.goto('/')
    const title = '雪'.repeat(80) + '夜の図書館'
    await page.getByLabel('Book title').fill(title)
    await page.getByLabel('Author').fill('小川')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Add to library' }).tap()
    const search = page.getByRole('searchbox')
    await search.fill('夜の図書館')
    await page.getByRole('button', { name: /^Inspect / }).tap()
    const details = page.getByRole('dialog')
    await expect(details.getByRole('heading')).toHaveText(title)
    for (const viewport of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
      await page.setViewportSize(viewport)
      await expect(details.getByRole('button', { name: 'Zoom in' })).toBeInViewport({ ratio: 1 })
      await expect(details.getByRole('button', { name: 'Back to catalog' })).toBeInViewport({ ratio: 1 })
    }
    await details.getByRole('button', { name: 'Back to catalog' }).tap()
    await expect(search).toHaveValue('夜の図書館')
    await search.press('Escape')
    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
  } finally {
    await page.close()
  }
})
