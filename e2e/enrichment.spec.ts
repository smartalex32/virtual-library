import { expect, test, type Page } from '@playwright/test'
import { deflateSync } from 'node:zlib'

test.use({ channel: 'chromium', actionTimeout: 25_000 })

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

function makePng(
  width: number,
  height: number,
  bg: [number, number, number],
  accent: [number, number, number],
): Buffer {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const stride = 1 + width * 3
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    const row = y * stride
    raw[row] = 0
    for (let x = 0; x < width; x++) {
      const border = x < 8 || x >= width - 8 || y < 8 || y >= height - 8
      const band = y > Math.floor(height * 0.25) && y < Math.floor(height * 0.42)
      const [r, g, b] = border || band ? accent : bg
      const p = row + 1 + x * 3
      raw[p] = r
      raw[p + 1] = g
      raw[p + 2] = b
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

// Rectangular print cover artwork (120×180) and square custom cover artwork (120×120).
const samplePng = makePng(120, 180, [29, 58, 74], [224, 180, 102])
const altCoverPng = makePng(120, 180, [110, 44, 35], [238, 206, 135])
const secondPng = makePng(120, 120, [39, 49, 94], [216, 220, 232])

async function addAndPlace(page: Page, title: string, author: string, positionLabel: string) {
  await page.getByLabel('Book title').fill(title)
  await page.getByLabel('Author').fill(author)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Add to library' }).click()
  await page.getByRole('button', { name: `Place on shelf · ${title}` }).click()
  await page.getByRole('radio', { name: positionLabel, exact: true }).check()
  await page.getByRole('button', { name: 'Confirm placement' }).click()
}

test('requires consent before contacting Open Library, switches candidates, preserves reader overrides, and applies selected edition details and cover art', async ({ page }) => {
  let searchRequests = 0
  let coverRequests = 0

  await page.route('https://openlibrary.org/**', async route => {
    searchRequests++
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        docs: [
          {
            key: '/works/OL893415W',
            title: 'Dune: Collector Edition',
            author_name: ['Frank Herbert'],
            edition_key: ['OL7353617M'],
            isbn: ['9780441172719'],
            publisher: ['Ace Books'],
            first_publish_year: 1965,
            number_of_pages_median: 688,
            cover_i: 8231856,
            subject: ['Science fiction'],
            series: ['Dune Chronicles'],
          },
          {
            key: '/works/OL893415W',
            title: 'Dune: Anniversary Edition',
            author_name: ['Frank Herbert'],
            edition_key: ['OL998877M'],
            isbn: ['9780441013593'],
            publisher: ['Chilton Books'],
            first_publish_year: 1965,
            number_of_pages_median: 412,
            cover_i: 5556667,
            subject: ['Science fiction'],
            series: ['Dune Chronicles'],
          },
        ],
      }),
    })
  })

  await page.route('https://covers.openlibrary.org/**', async route => {
    coverRequests++
    const body = route.request().url().includes('5556667') ? altCoverPng : samplePng
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body,
    })
  })

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/')

  await addAndPlace(page, 'Dune', 'Frank Herbert', 'Shelf 1, position 1')
  await addAndPlace(page, 'The Dispossessed', 'Ursula K. Le Guin', 'Shelf 1, position 2')

  // Set reader overrides (genre + binding palette/material/spine) before enrichment.
  await page.getByRole('button', { name: 'Display options · Dune' }).click()
  const displayDialog = page.getByRole('dialog', { name: 'Display options' })
  await displayDialog.getByRole('button', { name: 'Add genre' }).click()
  const editGenreDialog = page.getByRole('dialog', { name: 'Edit genre' })
  await editGenreDialog.getByLabel('Genre name').fill('Classic Sci-Fi')
  await editGenreDialog.getByRole('button', { name: 'Save genre' }).click()
  await expect(displayDialog.getByRole('status')).toContainText('Genre updated.')
  await displayDialog.getByRole('button', { name: 'Personalize binding' }).click()

  const bindingDialog = page.getByRole('dialog', { name: 'Personalize binding' })
  await bindingDialog.getByRole('radio', { name: 'Oxblood' }).check()
  await bindingDialog.getByLabel('Material').selectOption('leather')
  await bindingDialog.getByLabel('Spine lettering').selectOption('bold-display')
  await bindingDialog.getByRole('button', { name: 'Save binding' }).click()
  await expect(bindingDialog.getByRole('status')).toContainText('Binding customization saved.')
  await bindingDialog.getByRole('button', { name: 'Close binding editor' }).click()

  // Verify Enrich edition is also reachable from Display options without contacting providers before consent.
  await displayDialog.getByRole('button', { name: 'Enrich edition' }).click()
  const enrichFromDisplay = page.getByRole('dialog', { name: 'Enrich edition' })
  await expect(enrichFromDisplay).toContainText('Open Library')
  await expect(enrichFromDisplay).toContainText('openlibrary.org')
  expect(searchRequests).toBe(0)
  await enrichFromDisplay.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(enrichFromDisplay).toBeHidden()

  await displayDialog.getByRole('button', { name: 'Close display options' }).click()

  // Open Inspect -> Enrich edition and verify nothing is sent before explicit consent.
  await page.getByRole('button', { name: /Inspect Dune/ }).click()
  const inspectDialog = page.getByRole('dialog', { name: 'Inspect book' })
  await inspectDialog.getByRole('button', { name: 'Enrich edition' }).click()

  const enrichDialog = page.getByRole('dialog', { name: 'Enrich edition' })
  await expect(enrichDialog).toBeVisible()
  await expect(enrichDialog).toContainText('Open Library')
  await expect(enrichDialog).toContainText('openlibrary.org')
  expect(searchRequests).toBe(0)
  expect(coverRequests).toBe(0)

  const lookupBtn = enrichDialog.getByRole('button', { name: 'Look up edition' })
  await expect(lookupBtn).toBeDisabled()
  await enrichDialog.getByRole('checkbox').check()
  await expect(lookupBtn).toBeEnabled()
  await lookupBtn.click()

  await expect(enrichDialog).toContainText('Matched from Open Library')
  await expect(enrichDialog).toContainText('OL7353617M')
  expect(searchRequests).toBe(1)
  expect(coverRequests).toBe(1)

  // Switch between matched candidates and verify cover art fetches once per candidate and caches cleanly.
  const candidateSelect = enrichDialog.getByLabel('Matched editions (2)')
  await candidateSelect.selectOption('1')
  await expect(enrichDialog).toContainText('OL998877M')
  await expect(enrichDialog).toContainText('Chilton Books')
  expect(coverRequests).toBe(2)

  await candidateSelect.selectOption('0')
  await expect(enrichDialog).toContainText('OL7353617M')
  await expect(enrichDialog).toContainText('Ace Books')
  expect(coverRequests).toBe(2)

  // Reader overrides (Title and Genre) stay unchecked by default; new fields are checked.
  const titleCheckbox = enrichDialog.getByRole('checkbox', { name: /Title/ })
  const genreCheckbox = enrichDialog.getByRole('checkbox', { name: /Genre/ })
  const isbnCheckbox = enrichDialog.getByRole('checkbox', { name: /ISBN/ })
  const publisherCheckbox = enrichDialog.getByRole('checkbox', { name: /Publisher/ })
  const coverCheckbox = enrichDialog.getByRole('checkbox', { name: /Use Open Library cover artwork/ })

  await expect(titleCheckbox).not.toBeChecked()
  await expect(genreCheckbox).not.toBeChecked()
  await expect(isbnCheckbox).toBeChecked()
  await expect(publisherCheckbox).toBeChecked()
  await expect(coverCheckbox).toBeChecked()

  await enrichDialog.getByRole('button', { name: 'Apply selected changes' }).click()
  await expect(enrichDialog).toBeHidden()

  // Verify updated metadata, permitted cover artwork, preserved binding style, and ADR 0003 placement dimensions.
  await expect(inspectDialog).toContainText('Print · Ace Books (1965)')
  await expect(inspectDialog).toContainText('Ace Books · 1965')
  await expect(inspectDialog).toContainText('ISBN 9780441172719')
  await expect(inspectDialog).toContainText('688 pages (edition)')
  await expect(inspectDialog).toContainText('Source · Open Library')
  await expect(inspectDialog).toContainText('30 × 220 × 150 mm · Oxblood')
  await expect(inspectDialog).toContainText('Recorded size · 41 × 235 × 160 mm')
  await expect(inspectDialog).toContainText('1 completed read')
  await expect(inspectDialog.locator('.volume')).toHaveAttribute('data-palette', 'oxblood')
  await expect(inspectDialog.locator('.volume')).toHaveAttribute('data-material', 'leather')
  await expect(inspectDialog.locator('.volume')).toHaveAttribute('data-spine-type', 'bold-display')
  await expect(inspectDialog.locator('.cover-art img')).toBeVisible()

  await page.getByRole('button', { name: 'Back to catalog' }).click()

  // Reader's genre override and neighbor's shelf placement survive intact.
  await page.getByRole('button', { name: 'Display options · Dune' }).click()
  await expect(displayDialog).toContainText('Genre · Classic Sci-Fi')
  await displayDialog.getByRole('button', { name: 'Close display options' }).click()

  const nook = page.getByRole('region', { name: 'Reading Nook' })
  await expect(nook.getByRole('img', { name: /Shelf 1, position 2 · The Dispossessed/ })).toBeVisible()

  // Verify reload persistence.
  await page.reload()
  await page.getByRole('button', { name: /Inspect Dune/ }).click()
  await expect(inspectDialog).toContainText('ISBN 9780441172719')
  await expect(inspectDialog).toContainText('Source · Open Library')
  await expect(inspectDialog.locator('.cover-art img')).toBeVisible()
})

test('refused access, timeouts, and missing artwork keep book inspectable with intact original artwork and zero mobile overflow', async ({ page }) => {
  let mode: 'refused' | 'timeout' | 'missing-cover' = 'refused'

  await page.route('https://openlibrary.org/**', async route => {
    if (mode === 'refused') {
      await route.fulfill({ status: 403, body: 'Forbidden' })
      return
    }
    if (mode === 'timeout') {
      await new Promise(resolve => setTimeout(resolve, 5600))
      try {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{"docs":[]}' })
      } catch {
        // Ignore if page/browser aborted the timed-out request.
      }
      return
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        docs: [
          {
            key: '/works/OL222W',
            title: 'Piranesi',
            author_name: ['Susanna Clarke'],
            edition_key: ['OL333M'],
            isbn: ['9781635575637'],
            publisher: ['Bloomsbury'],
            first_publish_year: 2020,
            cover_i: 9999999,
          },
        ],
      }),
    })
  })

  await page.route('https://covers.openlibrary.org/**', async route => {
    await route.fulfill({ status: 404, body: 'Not Found' })
  })

  const assertZeroOverflow = async () => {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
      { width: 320, height: 568 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport)
      const overflow = await page.evaluate(() => {
        const dlg = document.querySelector('dialog.enrich-dialog')
        return {
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          dialog: dlg ? dlg.scrollWidth - dlg.clientWidth : -1,
        }
      })
      expect(overflow.page).toBe(0)
      expect(overflow.dialog).toBe(0)
    }
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await addAndPlace(page, 'Piranesi', 'Susanna Clarke', 'Shelf 1, position 1')

  // Upload custom artwork and personalize binding before lookup failures.
  await page.getByRole('button', { name: 'Display options · Piranesi' }).click()
  await page.getByRole('dialog', { name: 'Display options' }).getByRole('button', { name: 'Personalize binding' }).click()
  const bindingDialog = page.getByRole('dialog', { name: 'Personalize binding' })
  await bindingDialog.getByRole('radio', { name: 'Midnight Indigo' }).check()
  await bindingDialog.getByLabel('Cover artwork (optional)').setInputFiles({
    name: 'custom.png',
    mimeType: 'image/png',
    buffer: secondPng,
  })
  await expect(bindingDialog.getByRole('button', { name: 'Remove cover image' })).toBeVisible()
  await bindingDialog.getByRole('button', { name: 'Save binding' }).click()
  await expect(bindingDialog.getByRole('status')).toContainText('Binding customization saved.')
  await bindingDialog.getByRole('button', { name: 'Close binding editor' }).click()
  await page.getByRole('button', { name: 'Close display options' }).click()

  await page.getByRole('button', { name: /Inspect Piranesi/ }).click()
  const inspectDialog = page.getByRole('dialog', { name: 'Inspect book' })
  await expect(inspectDialog.locator('.cover-art img')).toBeVisible()
  await inspectDialog.getByRole('button', { name: 'Enrich edition' }).click()

  const enrichDialog = page.getByRole('dialog', { name: 'Enrich edition' })
  await enrichDialog.getByRole('checkbox').check()

  // 1. Refused (403) + check zero overflow on consent/error stage.
  await enrichDialog.getByRole('button', { name: 'Look up edition' }).click()
  await expect(enrichDialog.getByRole('alert')).toContainText(/refused access/i)
  await expect(enrichDialog.getByRole('alert')).toContainText(/original artwork and local edits intact/i)
  await assertZeroOverflow()

  // 2. Timeout
  mode = 'timeout'
  await enrichDialog.getByRole('button', { name: 'Look up edition' }).click()
  await expect(enrichDialog.getByRole('alert')).toContainText(/took too long to respond/i, { timeout: 10_000 })

  // 3. Missing cover artwork (404 cover) still allows selective metadata enrichment and preserves original artwork.
  mode = 'missing-cover'
  await enrichDialog.getByRole('button', { name: 'Look up edition' }).click()
  await expect(enrichDialog).toContainText('Artwork unavailable')
  await expect(enrichDialog).toContainText('Generated or current cover stays usable')
  await assertZeroOverflow()

  await enrichDialog.getByRole('button', { name: 'Apply selected changes' }).click()
  await expect(enrichDialog).toBeHidden()
  await expect(inspectDialog).toContainText('ISBN 9781635575637')
  await expect(inspectDialog.locator('.volume')).toHaveAttribute('data-palette', 'indigo')
  await expect(inspectDialog.locator('.cover-art img')).toBeVisible()
})
