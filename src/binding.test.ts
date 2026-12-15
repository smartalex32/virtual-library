import { expect, test } from 'vitest'
import {
  automaticPaletteId, bindingCssVars, bindingDataAttrs, estimateVolumeDimensions,
  normalizeBindingCustomization, resolveBinding, validateBookBindings, volumeBindingKey,
} from './binding'
import type { CompletedBook } from './catalog'
import { defaultDimensions, emptyProtection, planPlacement, previewResize, shelves, type Placement, type ShelfProtection } from './nook'

const pngBytes = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
)
const samplePng = () => new Blob([pngBytes], { type: 'image/png' })

function makeBook(overrides: Partial<CompletedBook> = {}): CompletedBook {
  return {
    id: '0a1b2c3d-4e5f-4a1b-8c2d-3e4f5a6b7c8d',
    title: 'Piranesi',
    author: 'Susanna Clarke',
    completed: true,
    completionDate: null,
    edition: null,
    isbn: null,
    cover: null,
    ...overrides,
  }
}

test('resolveBinding provides stable automatic bindings and reflects custom choices, formats, and reread wear', () => {
  const autoBook = makeBook()
  expect(automaticPaletteId(autoBook.id)).toBe('pine')
  const base = resolveBinding(autoBook)
  expect(base).toMatchObject({
    customized: false,
    paletteId: 'pine',
    coverStyle: 'classic',
    spineType: 'classic-serif',
    material: 'cloth',
    resolvedWear: 'none',
    completions: 1,
    frameSquareArt: false,
  })
  expect(base.resolvedFormat).toBeUndefined()
  expect(normalizeBindingCustomization(autoBook.id, {
    palette: 'pine',
    coverStyle: 'classic',
    spineType: 'classic-serif',
    material: 'cloth',
    formatMarker: 'none',
    wear: 'none',
  })).toBeUndefined()

  const audioEditionId = 'ed-audio'
  const printEditionId = 'ed-print'
  const coverImage = samplePng()
  const multiReadBook = makeBook({
    display: {
      archived: false,
      primaryCopyId: 'copy-primary',
      extras: [{ editionId: audioEditionId, copyId: 'copy-extra' }],
    },
    readingHistory: {
      editions: [
        { id: printEditionId, format: 'Print', name: 'Hardcover' },
        { id: audioEditionId, format: 'Audiobook', name: 'Unabridged' },
      ],
      reads: [
        { id: 'r1', editionIds: [printEditionId], started: null, finished: '2023-01-10', pages: { amount: 272, estimated: false } },
        { id: 'r2', editionIds: [printEditionId], started: null, finished: '2024-02-11' },
        { id: 'r3', editionIds: [audioEditionId], started: null, finished: '2025-03-01', audioMinutes: { amount: 420, estimated: false } },
      ],
    },
    bindings: {
      primary: {
        binding: {
          palette: 'indigo',
          coverStyle: 'typographic',
          spineType: 'modern-sans',
          material: 'leather',
          formatMarker: 'auto',
          wear: 'auto',
        },
        recordedDimensions: { thickness: 28, height: 225, depth: 152 },
      },
      'copy-extra': {
        binding: {
          palette: 'ochre',
          coverStyle: 'audiobook-square',
          formatMarker: 'auto',
          wear: 'light',
          coverImage,
        },
      },
    },
  })

  const primaryResolved = resolveBinding(multiReadBook)
  expect(primaryResolved).toMatchObject({
    customized: true,
    paletteId: 'indigo',
    coverStyle: 'typographic',
    spineType: 'modern-sans',
    material: 'leather',
    resolvedFormat: 'print',
    resolvedWear: 'well-loved',
    completions: 3,
  })
  expect(bindingCssVars(primaryResolved)['--binding-color']).toBe('#27315e')
  expect(bindingDataAttrs(primaryResolved)).toMatchObject({
    'data-palette': 'indigo',
    'data-material': 'leather',
    'data-format': 'print',
    'data-wear': 'well-loved',
  })

  const extraVolumeBook: CompletedBook = {
    ...multiReadBook,
    id: multiReadBook.id + ':copy-extra',
  }
  const extraResolved = resolveBinding(extraVolumeBook)
  expect(extraResolved).toMatchObject({
    customized: true,
    paletteId: 'ochre',
    coverStyle: 'audiobook-square',
    resolvedFormat: 'audiobook',
    resolvedWear: 'light',
    frameSquareArt: true,
    coverImage,
  })
  expect(volumeBindingKey(multiReadBook.id, extraVolumeBook.id)).toBe('copy-extra')
})

test('estimateVolumeDimensions prefers corresponding print pages for audiobooks and falls back to runtime or standard size', () => {
  const printOnly = makeBook({
    readingHistory: {
      editions: [{ id: 'p1', format: 'Print', name: 'Hardcover' }],
      reads: [{ id: 'r1', editionIds: ['p1'], started: null, finished: null, pages: { amount: 600, estimated: false } }],
    },
  })
  const printEst = estimateVolumeDimensions(printOnly)
  expect(printEst.dimensions).toEqual({ thickness: 37, height: 235, depth: 160 })
  expect(printEst.basis).toContain('600 pages')

  const audioWithPrint = makeBook({
    readingHistory: {
      editions: [
        { id: 'p1', format: 'Print', name: 'Paperback' },
        { id: 'a1', format: 'Audiobook', name: 'Audio' },
      ],
      reads: [
        { id: 'r1', editionIds: ['p1'], started: null, finished: null, pages: { amount: 360, estimated: false } },
        { id: 'r2', editionIds: ['a1'], started: null, finished: null, audioMinutes: { amount: 720, estimated: false } },
      ],
    },
  })
  const audioEstFromPrint = estimateVolumeDimensions(audioWithPrint, { id: 'a1', format: 'Audiobook', name: 'Audio' })
  expect(audioEstFromPrint.dimensions).toEqual({ thickness: 27, height: 220, depth: 150 })
  expect(audioEstFromPrint.basis).toContain('corresponding print edition')

  const audioOnly = makeBook({
    readingHistory: {
      editions: [{ id: 'a1', format: 'Audiobook', name: 'Audio' }],
      reads: [{ id: 'r1', editionIds: ['a1'], started: null, finished: null, audioMinutes: { amount: 900, estimated: false } }],
    },
  })
  const audioEst = estimateVolumeDimensions(audioOnly, { id: 'a1', format: 'Audiobook', name: 'Audio' })
  expect(audioEst.dimensions).toEqual({ thickness: 34, height: 200, depth: 150 })
  expect(audioEst.basis).toContain('900 min')

  expect(estimateVolumeDimensions(makeBook()).dimensions).toEqual(defaultDimensions)
})

test('validateBookBindings rejects unknown copies, invalid enums, invalid blobs, and invalid dimensions', () => {
  expect(() => validateBookBindings(makeBook({ bindings: {} }))).toThrow(/empty/)
  expect(() => validateBookBindings(makeBook({ bindings: { unknown: { recordedDimensions: defaultDimensions } } }))).toThrow(/unknown/)
  expect(() => validateBookBindings(makeBook({
    bindings: { primary: { recordedDimensions: { thickness: 5, height: 220, depth: 150 } } },
  }))).toThrow(/dimensions/)
  expect(() => validateBookBindings(makeBook({
    bindings: { primary: { binding: { palette: 'neon' as never } } },
  }))).toThrow(/palette/)
  expect(() => validateBookBindings(makeBook({
    bindings: { primary: { binding: { coverImage: new Blob(['x'], { type: 'image/gif' }) } } },
  }))).toThrow(/image/)
})

test('previewResize keeps neighbors stationary when space permits, minimizes shifts, settles stacks, and respects locks and limits', () => {
  const row = [
    planPlacement([], 'a', shelves[0][0], 'ca'),
    planPlacement([], 'b', shelves[0][1], 'cb'),
    planPlacement([], 'c', shelves[0][3], 'cc'),
  ]

  // Growing into open gap (60..90 mm) keeps every neighbor unshifted.
  const freeGrow = previewResize(row, 'b', { thickness: 50, height: 220, depth: 150 })
  expect(freeGrow.problem).toBeUndefined()
  expect(freeGrow.shifts).toEqual([])
  expect(freeGrow.after.map(p => (p as Placement).offset)).toEqual([0, 30, 90])

  // Growing past neighbor 'c' at 90 mm pushes 'c' minimally without touching 'a'.
  const pushRight = previewResize(row, 'b', { thickness: 75, height: 220, depth: 150 })
  expect(pushRight.problem).toBeUndefined()
  expect(pushRight.shifts).toEqual([
    { bookId: 'c', copyId: 'cc', kind: 'offset', shelf: 1, from: 90, to: 105 },
  ])
  expect(pushRight.after.map(p => (p as Placement).offset)).toEqual([0, 30, 105])

  // Blocked by a locked neighbor immediately adjacent.
  const lockedNeighbor: ShelfProtection = emptyProtection
  const rowWithLock = [row[0], row[1], { ...row[2], offset: 60, locked: true as const }]
  const blockedByLock = previewResize(rowWithLock, 'b', { thickness: 45, height: 220, depth: 150 }, lockedNeighbor)
  expect(blockedByLock.problem).toMatch(/Protected books|no room/i)

  // Blocked by reserved gap.
  const gapped: ShelfProtection = {
    lockedShelves: [],
    reservedGaps: [{ id: 'g1', shelf: 1, offset: 60, width: 30, label: 'Next volume' }],
  }
  const blockedByGap = previewResize([row[0], row[1]], 'b', { thickness: 45, height: 220, depth: 150 }, gapped)
  expect(blockedByGap.problem).toMatch(/Protected books|no room/i)

  // Stacked copy thickness change adjusts upper stack elevations and stops on locked upper copy.
  const stack: Placement[] = [
    { ...planPlacement([], 's0', shelves[1][0], 'cs0'), orientation: 'stacked' },
    { ...planPlacement([], 's1', shelves[1][0], 'cs1'), orientation: 'stacked', elevation: 30 },
    { ...planPlacement([], 's2', shelves[1][0], 'cs2'), orientation: 'stacked', elevation: 60 },
  ]
  const resizedStack = previewResize(stack, 's0', { thickness: 45, height: 220, depth: 150 })
  expect(resizedStack.problem).toBeUndefined()
  expect(resizedStack.shifts).toEqual([
    { bookId: 's1', copyId: 'cs1', kind: 'elevation', shelf: 2, from: 30, to: 45 },
    { bookId: 's2', copyId: 'cs2', kind: 'elevation', shelf: 2, from: 60, to: 75 },
  ])
  const lockedTopStack = [stack[0], { ...stack[1], locked: true as const }, stack[2]]
  expect(previewResize(lockedTopStack, 's0', { thickness: 45, height: 220, depth: 150 }).problem)
    .toMatch(/Unlock the locked book resting above/)

  // Exceeding shelf height or desk limit produces clear error and alternatives when valid elsewhere.
  expect(previewResize(row, 'a', { thickness: 30, height: 240, depth: 150 }).problem).toMatch(/clears 225 mm/)
  const desk = [{ copyId: 'cd', bookId: 'a', surface: 'desk' as const, orientation: 'flat' as const, dimensions: { ...defaultDimensions } }]
  const deskShrink = previewResize(desk, 'a', { thickness: 22, height: 195, depth: 135 })
  expect(deskShrink.problem).toBeUndefined()
  const deskOver = previewResize([...row.slice(1), ...desk], 'a', { thickness: 42, height: 220, depth: 150 })
  expect(deskOver.problem).toMatch(/reading desk fits up to/i)
  expect(deskOver.alternatives.some(alt => alt.kind === 'shelf')).toBe(true)
})
