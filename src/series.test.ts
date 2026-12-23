import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  bindingDataAttrs, formatSeriesNumber, resolveBinding, toRoman, validateBookBindings,
  type SeriesCoordination,
} from './binding'
import {
  addCompletedBook, applySeriesCoordination, clearSeriesCoordination, openLibrary, placeBook, saveVolumeBinding,
  setBookLocked, ShelfHistory, type CompletedBook,
} from './catalog'
import { previewGroupHeight, type Placement, type ShelfOrientation, type ShelfProtection } from './nook'
import { checkPanoramaAlignment, computePanoramaSlices, type SeriesAppearancePlan } from './series'

beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()) })
afterEach(() => { vi.unstubAllGlobals() })

function copy(
  id: string, offset: number,
  { shelf = 1, thickness = 30, height = 220, orientation = 'upright' as ShelfOrientation, ...rest }: Partial<
    { shelf: number; thickness: number; height: number; orientation: ShelfOrientation; locked: true; elevation: number }
  > = {},
): Placement {
  return {
    bookId: id, copyId: 'c' + id, shelf, offset, orientation,
    dimensions: { thickness, height, depth: 150 }, ...rest,
  }
}

const book = (id: string): CompletedBook => ({
  id, title: id.toUpperCase(), author: 'A', completed: true,
  completionDate: null, edition: null, isbn: null, cover: null,
})

const row = () => [copy('a', 0), copy('b', 30), copy('c', 60)]
const library = (placements: Placement[]) => ({ books: placements.map(p => book(p.bookId)), placements })

test('numbers format in each style and mark the binding', () => {
  expect([1, 4, 9, 14, 1999].map(toRoman)).toEqual(['I', 'IV', 'IX', 'XIV', 'MCMXCIX'])
  expect(['none', 'arabic', 'roman', 'volume'].map(style => formatSeriesNumber(style as never, 3)))
    .toEqual([undefined, '3', 'III', 'Vol. 3'])
  const series: SeriesCoordination = {
    setId: 's', index: 1, count: 4, numbering: 'volume', startNumber: 5, panorama: 'constellation',
  }
  expect(bindingDataAttrs(resolveBinding(book('a'), undefined, { series }))).toMatchObject({
    'data-series': 'true', 'data-series-index': '1', 'data-series-number': 'Vol. 6',
    'data-panorama': 'constellation', 'data-slice-start': '0.250000', 'data-slice-end': '0.500000',
  })
  const plain = bindingDataAttrs(resolveBinding(book('a'), undefined, {
    series: { ...series, numbering: 'none', panorama: 'none' },
  }))
  expect(plain).not.toHaveProperty('data-panorama')
  expect(plain).not.toHaveProperty('data-series-number')
})

test('panorama slices follow thickness and meet exactly', () => {
  for (const widths of [[30, 30, 30], [17, 72, 41, 8]]) {
    const slices = computePanoramaSlices(widths.map((thickness, i) => copy(String(i), 0, { thickness })))
    expect(slices[0].sliceStart).toBe(0)
    expect(slices.at(-1)!.sliceEnd).toBe(1)
    const total = widths.reduce((a, b) => a + b)
    slices.forEach((slice, i) => {
      expect(slice.sliceEnd - slice.sliceStart).toBeCloseTo(widths[i] / total, 12)
      if (i) expect(slice.sliceStart).toBe(slices[i - 1].sliceEnd)
    })
  }
})

describe('panorama alignment', () => {
  const check = (placements: Placement[], ids = ['a', 'b', 'c']) =>
    checkPanoramaAlignment(library(placements), ids)

  test('accepts an upright contiguous run', () => {
    expect(check(row())).toMatchObject({ aligned: true, shelf: 1, issues: [] })
  })

  test('names each way a set stops lining up', () => {
    const [a, b, c] = row()
    expect(check([a, b, copy('c', 0, { shelf: 2 })])).toMatchObject({ aligned: false, sameShelf: false })
    const gapped = check([a, b, copy('c', 70)])
    expect(gapped).toMatchObject({ contiguous: false })
    expect(gapped.issues).toContain('There is a 10 mm gap between “B” and “C”.')
    const foreign = check([a, b, copy('x', 60), copy('c', 90)])
    expect(foreign.issues).toContain('“X” stands between members of the set.')
    expect(check([a, b, copy('c', 60, { orientation: 'face-out' })])).toMatchObject({ allUpright: false })
    expect(check([a, b, copy('c', 60, { height: 200 })])).toMatchObject({ aligned: false, heightsMatch: false })
    expect(check([a, b, c], ['a', 'b', 'c']).aligned).toBe(true)

    const saved = library(row())
    saved.books.forEach((entry, i) => {
      entry.bindings = {
        primary: { binding: { series: { setId: 's', index: [1, 0, 2][i], count: 3, numbering: 'arabic', panorama: 'none' } } },
      }
    })
    expect(checkPanoramaAlignment(saved, ['a', 'b', 'c'])).toMatchObject({ inOrder: false })
  })
})

describe('group height preview', () => {
  const locked: ShelfProtection = { lockedShelves: [1], reservedGaps: [] }

  test('reports every member over the clearance without touching the input', () => {
    const placements = [copy('a', 0), copy('b', 30, { orientation: 'leaning', height: 180 })]
    const before = structuredClone(placements)
    const preview = previewGroupHeight(placements, ['b', 'a'], 240)
    expect(preview.conflicts.map(c => [c.bookId, c.kind])).toEqual([['a', 'height-limit'], ['b', 'height-limit']])
    expect(preview.rows[1]).toEqual(before)
    expect(placements).toEqual(before)
  })

  test('names locks', () => {
    expect(previewGroupHeight(row(), ['a', 'b'], 200, locked).conflicts.map(c => c.kind))
      .toEqual(['shelf-locked', 'shelf-locked'])
    const preview = previewGroupHeight([copy('a', 0, { locked: true }), copy('b', 30)], ['a', 'b'], 200)
    expect(preview.conflicts).toMatchObject([{ bookId: 'a', kind: 'book-locked' }])
    // The whole shelf keeps its saved row while any member conflicts.
    expect(preview.rows[1].map(p => p.dimensions.height)).toEqual([220, 220])
  })

  test('finds stacked widening collisions with books and reserved gaps', () => {
    const stack = [
      copy('a', 0, { orientation: 'stacked', height: 180 }),
      copy('b', 0, { orientation: 'stacked', height: 180, elevation: 30 }),
    ]
    expect(previewGroupHeight([...stack, copy('x', 180, { thickness: 120 })], ['a', 'b'], 220).conflicts)
      .toMatchObject([{ kind: 'space' }, { kind: 'space' }])
    const gap = { lockedShelves: [], reservedGaps: [{ id: 'g', shelf: 1, offset: 190, width: 110 }] }
    expect(previewGroupHeight(stack, ['a', 'b'], 220, gap).conflicts[0]).toMatchObject({ kind: 'space' })
  })

  test('combines the shifts of members that widen on one shelf', () => {
    const placements = [
      copy('a', 0, { orientation: 'leaning', height: 120 }),
      copy('b', 66, { orientation: 'leaning', height: 120 }),
      copy('x', 132),
    ]
    const preview = previewGroupHeight(placements, ['a', 'b'], 220)
    expect(preview.conflicts).toEqual([])
    expect(preview.changes.map(c => [c.fromHeight, c.toHeight])).toEqual([[120, 220], [120, 220]])
    expect(preview.shifts.find(s => s.bookId === 'x')).toMatchObject({ kind: 'offset', from: 132, to: 194 })
    expect(preview.after).toHaveLength(3)
  })

  test('rejects impossible input', () => {
    for (const height of [100, 281, 200.5, NaN]) {
      expect(() => previewGroupHeight(row(), ['a', 'b'], height)).toThrow('Enter a whole height')
    }
    expect(() => previewGroupHeight(row(), ['a', 'a'], 200)).toThrow('at least two')
  })
})

async function shelved() {
  const books = []
  for (const title of ['One', 'Two', 'Three']) {
    books.push(await addCompletedBook({ title, author: 'A', completed: true }))
  }
  for (const [i, entry] of books.entries()) await placeBook(entry.id, { shelf: 1, offset: i * 30 })
  return books.map(b => b.id)
}

const png = () => new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])], { type: 'image/png' })
const plan: SeriesAppearancePlan = {
  setName: 'Trilogy', palette: 'indigo', numbering: 'roman', panorama: 'mountain-ridge',
}

describe('saved series', () => {
  test('applies group and bindings together, then clears or restores', async () => {
    const ids = await shelved()
    await saveVolumeBinding(ids[0], ids[0], {
      binding: { coverImage: png(), spineImage: png(), frameSquareArt: true },
      recordedDimensions: { thickness: 40, height: 180, depth: 120 },
    })
    const before = await openLibrary()
    const saved = await applySeriesCoordination([ids[2], ids[0], ids[1]], plan)
    expect(saved.placements).toEqual(before.placements)
    expect(saved.groups).toMatchObject([{ name: 'Trilogy' }])
    const of = (lib: typeof saved, id: string) => lib.books.find(b => b.id === id)!.bindings?.primary
    expect(ids.map(id => of(saved, id)!.binding!.series!.index)).toEqual([0, 1, 2])
    expect(of(saved, ids[0])!.binding).toMatchObject({ palette: 'indigo', frameSquareArt: true })
    expect(of(saved, ids[0])!.binding!.coverImage).toBeDefined()
    expect(of(saved, ids[0])!.binding!.spineImage).toBeUndefined()
    expect(of(saved, ids[0])!.recordedDimensions).toEqual({ thickness: 40, height: 180, depth: 120 })

    // Applying again keeps the same group; a smaller set releases the dropped volume.
    const smaller = await applySeriesCoordination(ids.slice(0, 2), plan, { groupId: saved.groups![0].id })
    expect(smaller.groups![0].id).toBe(saved.groups![0].id)
    expect(of(smaller, ids[2])!.binding!.series).toBeUndefined()

    const cleared = await clearSeriesCoordination(ids)
    expect(of(cleared, ids[0])!.binding).toMatchObject({ palette: 'indigo' })
    expect(of(cleared, ids[0])!.binding!.series).toBeUndefined()
    const restored = await clearSeriesCoordination(ids, { restoreAutomatic: true })
    expect(of(restored, ids[0])).toEqual({ recordedDimensions: { thickness: 40, height: 180, depth: 120 } })
    expect(of(restored, ids[1])).toBeUndefined()
    expect(restored.placements).toEqual(before.placements)
  })

  test('keeps both copies of one work and individual artwork without a panorama', async () => {
    const [work, other] = await shelved()
    await saveVolumeBinding(work, work, { binding: { spineImage: png() } })
    const editions = ['Print', 'Ebook'].map((format, i) => ({ id: 'e' + i, label: format, format }))
    const database = await new Promise<IDBDatabase>(resolve => {
      const request = indexedDB.open('virtual-library-guest')
      request.onsuccess = () => resolve(request.result)
    })
    // Give the work a second completed edition with its own shelved copy.
    await new Promise<void>(resolve => {
      const tx = database.transaction(['completed-books', 'nook-placements'], 'readwrite')
      const store = tx.objectStore('completed-books')
      store.openCursor().onsuccess = event => {
        const cursor = (event.target as IDBRequest<IDBCursorWithValue | null>).result
        if (!cursor) return
        if (cursor.value.id === work) {
          cursor.update({
            ...cursor.value,
            readingHistory: {
              editions, reads: [{ id: 'r', editionIds: ['e0', 'e1'], started: null, finished: null }],
            },
            display: { archived: false, primaryCopyId: 'p', extras: [{ editionId: 'e1', copyId: 'x' }] },
          })
        }
        cursor.continue()
      }
      tx.objectStore('nook-placements').put({ ...copy(work + ':x', 0, { shelf: 2 }), copyId: 'x' })
      tx.oncomplete = () => resolve()
    })
    database.close()
    const saved = await applySeriesCoordination([work, work + ':x', other], { ...plan, panorama: 'none' })
    const bindings = saved.books.find(b => b.id === work)!.bindings!
    expect(bindings.primary.binding!.series!.count).toBe(3)
    expect(bindings.x.binding!.series!.index).toBe(2)
    expect(bindings.primary.binding!.spineImage).toBeDefined()
  })

  test('matches heights with one undoable change and leaves recorded sizes', async () => {
    const ids = await shelved()
    await saveVolumeBinding(ids[0], ids[0], { recordedDimensions: { thickness: 30, height: 190, depth: 150 } })
    const history = new ShelfHistory()
    const start = await openLibrary()
    const heights = (lib: typeof start) => lib.placements.map(p => p.dimensions.height).sort()
    await expect(history.resizeGroupHeight(start.placements, ids, 240)).rejects.toThrow('clears 225 mm')
    await expect(history.resizeGroupHeight(start.placements, ids, 220)).rejects.toThrow('already stand')
    expect(history.canUndo).toBe(false)
    const saved = await history.resizeGroupHeight(start.placements, ids, 205)
    expect(heights(saved)).toEqual([205, 205, 205])
    expect(saved.books.find(b => b.id === ids[0])!.bindings!.primary.recordedDimensions!.height).toBe(190)
    expect(heights(await history.undo())).toEqual([220, 220, 220])
    expect(heights(await history.redo())).toEqual([205, 205, 205])
    await setBookLocked(ids[1], true)
    const after = await openLibrary()
    await expect(history.resizeGroupHeight(after.placements, ids, 200)).rejects.toThrow('locked')
    expect(await openLibrary()).toEqual(after)
  })
})

test('saved series records are validated', () => {
  const good: SeriesCoordination = { setId: 's', index: 0, count: 2, numbering: 'arabic', panorama: 'none' }
  const validate = (series: object) => validateBookBindings({
    ...book('a'), bindings: { primary: { binding: { series: series as SeriesCoordination } } },
  })
  expect(() => validate(good)).not.toThrow()
  expect(() => validate({ ...good, panorama: 'custom', panoramaImage: png(), sliceStart: 0, sliceEnd: 0.5 }))
    .not.toThrow()
  for (const bad of [
    { setId: ' ' }, { setName: '' }, { count: 1 }, { index: 2 }, { index: -1 }, { numbering: 'x' },
    { startNumber: 0 }, { startNumber: 1000 }, { panorama: 'x' }, { panorama: 'custom' }, { panoramaImage: png() },
    { sliceStart: 0 }, { sliceStart: 0.5, sliceEnd: 0.5 }, { sliceStart: 0, sliceEnd: 1.1 },
  ]) expect(() => validate({ ...good, ...bad })).toThrow()
})
