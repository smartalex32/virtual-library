import { validMilestones } from './milestones'
import { packImageBlob, packPhoto, unpackImageBlob, unpackPhoto } from './photo'
import { expireTrash, validateJournal, type JournalEntry } from './journal'
import { historyOf, validateAttempts, validateHistory, validateImportRecord, listState } from './reading'
import type { CatalogBook, GuestLibrary } from './catalog'
import { validateBookBindings, type BindingCustomization } from './binding'
import { requireValidRoom } from './bookcases'
import {
  isDefaultDimensions, isShelved, shelfNumbers, validateArrangement, type DisplayPlacement, type ShelfProtection,
} from './nook'
import { activeBookcases } from './scene/layout'
import { validateLayoutSnapshots, type LayoutSnapshot } from './organize'
import { validateCollections } from './collections'
import { validatePlacementRules } from './destinations'
import { validateDisplay, volumes } from './display'

const format = 'virtual-library-guest'

async function checksum(library: GuestLibrary) {
  const bytes = new TextEncoder().encode(JSON.stringify(library))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

function needsHistory(entry: JournalEntry) {
  return entry.writing !== undefined || entry.revisions !== undefined || entry.deletedAt !== undefined
}

function hasPreferences(book: CatalogBook) {
  return book.favorite !== undefined || book.excludeAnniversaries !== undefined ||
    book.journal?.some(entry => entry.tags !== undefined || entry.excludeAnniversaries !== undefined)
}

function hasLocalContext(book: CatalogBook) {
  return book.journalReads !== undefined || 'journalEditions' in book
}

function hasContributions(book: CatalogBook) {
  return book.readingHistory?.reads.some(read => read.pages !== undefined || read.audioMinutes !== undefined)
}

function usesBookcases(arrangement: { placements: DisplayPlacement[]; protection?: ShelfProtection }) {
  return arrangement.placements.some(p => 'caseId' in p) || arrangement.protection?.lockedByCase !== undefined ||
    !!arrangement.protection?.reservedGaps?.some(gap => 'caseId' in gap)
}

function hasBookcases(library: GuestLibrary) {
  return library.bookcases !== undefined || usesBookcases(library) || !!library.layoutSnapshots?.some(usesBookcases)
}

/** Whether every bookcase in a saved layout could have the original size. */
function fitsOriginalCase({ placements, protection, groups }: LayoutSnapshot) {
  try {
    validateArrangement(placements, new Set(placements.map(p => p.bookId)), protection, groups)
    return true
  } catch {
    return false
  }
}

/** Rules and saved layouts can outlast the customized bookcase they were made for. */
function hasBookcaseConfig({ bookcases, placementRules, layoutSnapshots }: GuestLibrary) {
  const beyond = (shelf: number) => shelf > shelfNumbers().length
  return !!bookcases?.some(entry => 'config' in entry) ||
    !!placementRules?.shelfRules?.some(rule => beyond(rule.shelf)) ||
    !!placementRules?.assignments?.some(({ target }) => target.scope === 'shelf' && beyond(target.shelf)) ||
    !!layoutSnapshots?.some(saved => !fitsOriginalCase(saved))
}

export async function encodeCatalog(library: GuestLibrary) {
  // Older readers ignore unknown top-level fields, so require a newer
  // reader for reading lists, display choices, private notes, series and quotations.
  const books = [...library.books, ...(library.unfinished ?? [])]
  const photos = new Map<JournalEntry, Awaited<ReturnType<typeof packPhoto>>>()
  for (const book of books) {
    for (const entry of book.journal ?? []) {
      if (entry.photo) photos.set(entry, await packPhoto(entry.photo))
    }
  }
  const bindingArt = new Map<BindingCustomization, Record<string, unknown>>()
  for (const book of library.books) {
    for (const entry of Object.values(book.bindings ?? {})) {
      const binding = entry?.binding
      if (!binding || (!binding.coverImage && !binding.spineImage && !binding.series?.panoramaImage)) continue
      const packed: Record<string, unknown> = { ...binding }
      if (binding.coverImage) packed.coverImage = await packImageBlob(binding.coverImage)
      if (binding.spineImage) packed.spineImage = await packImageBlob(binding.spineImage)
      if (binding.series?.panoramaImage) {
        packed.series = { ...binding.series, panoramaImage: await packImageBlob(binding.series.panoramaImage) }
      }
      bindingArt.set(binding, packed)
    }
  }
  const hasProtection = library.protection !== undefined ||
    library.placements.some(p => isShelved(p) && p.locked === true)
  const hasArrangements = library.placements.some(p =>
    isShelved(p) && (p.orientation !== 'upright' || p.elevation !== undefined))
  const hasCustomBindings = library.books.some(book => book.bindings !== undefined)
  const hasEnrichment = library.books.some(book =>
    Object.values(book.bindings ?? {}).some(entry => entry?.enrichment !== undefined),
  )
  const hasCustomDimensions = library.placements.some(p => !isDefaultDimensions(p.dimensions)) ||
    (library.layoutSnapshots ?? []).some(snapshot => snapshot.placements.some(p => !isDefaultDimensions(p.dimensions)))
  const hasSeries = library.books.some(book =>
    Object.values(book.bindings ?? {}).some(entry => entry?.binding?.series !== undefined),
  )
  const version = hasBookcaseConfig(library) ? 25
    : hasBookcases(library) ? 24
    : hasSeries ? 23
    : hasEnrichment ? 22
    : hasCustomBindings || hasCustomDimensions ? 21
    : library.placementRules !== undefined ? 20
    : library.layoutSnapshots !== undefined ? 19
    : library.collections !== undefined ? 18
    : library.groups !== undefined ? 17
    : hasArrangements ? 16
    : hasProtection ? 15
    : library.milestones !== undefined ? 14
    : library.books.some(book => book.genre !== undefined) ? 13
    : books.some(hasContributions) ? 12 : books.some(hasLocalContext) ? 11
    : library.anniversaries !== undefined || books.some(hasPreferences) ? 10
    : photos.size ? 9 : books.some(book => book.journal?.some(needsHistory)) ? 8
    : library.books.some(book => book.journal?.some(entry => entry.passage !== undefined)) ? 7
    : library.books.some(book => book.series !== undefined) ? 6
    : books.some(book => book.journal !== undefined) ? 5
    : library.books.some(book => book.display?.omnibus !== undefined) ? 4
    : library.books.some(book => book.display !== undefined) ? 3 : library.unfinished ? 2 : 1
  const portable = photos.size || bindingArt.size
    ? JSON.parse(JSON.stringify(library, (_, value) => (
      photos.has(value) ? { ...value, photo: photos.get(value) }
        : bindingArt.has(value) ? bindingArt.get(value)
        : value
    )))
    : library
  return JSON.stringify({ format, version, library: portable, sha256: await checksum(portable) }, null, 2)
}

export async function verifyCatalog(file: string): Promise<GuestLibrary> {
  const data = JSON.parse(file)
  const library: GuestLibrary = data.library
  const supported = (data.version === 1 && library.unfinished === undefined) ||
    (data.version === 2 && Array.isArray(library.unfinished)) ||
    ([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].includes(data.version) && (library.unfinished === undefined || Array.isArray(library.unfinished)))
  if (data.format !== format || !supported ||
      !Array.isArray(library.books) || !Array.isArray(library.placements) ||
      (library.anniversaries !== undefined && (data.version < 10 || typeof library.anniversaries !== 'boolean')) ||
      data.sha256 !== await checksum(library)) {
    throw new Error('Damaged or unsupported catalog.')
  }

  // Retain extension fields on the original records. Unknown reading details
  // in this version must still be explicit nulls, never guessed or omitted.
  const ids = new Set<string>()
  const intended = new Set<string>()
  const bindings = new Map<string, string>()
  for (const [index, book] of [...library.books, ...(library.unfinished ?? [])].entries()) {
    if (typeof book.id !== 'string' || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(book.id) ||
        ids.has(book.id) || typeof book.title !== 'string' || !book.title.trim() ||
        typeof book.author !== 'string' || !book.author.trim() || book.completed !== (index < library.books.length) ||
        book.completionDate !== null || book.edition !== null || book.isbn !== null || book.cover !== null) {
      throw new Error('Invalid book.')
    }
    if ('series' in book && (!book.completed || data.version < 6 || typeof book.series !== 'string' ||
        !book.series || book.series.trim() !== book.series)) throw new Error('Invalid series name.')
    if ('genre' in book && (!book.completed || data.version < 13 || typeof book.genre !== 'string' ||
        !book.genre || book.genre.trim() !== book.genre)) throw new Error('Invalid genre name.')
    if (book.listSource !== undefined) {
      validateImportRecord(book.listSource)
      if (!listState(book.listSource)) throw new Error('Invalid reading list source.')
    }
    if (book.completed) {
      if (book.readingHistory !== undefined) validateHistory(book.readingHistory)
      if (data.version < 12 && hasContributions(book)) throw new Error('Unsupported reading contributions.')
      if (book.attempts !== undefined) validateAttempts(book.attempts, true, historyOf(book).reads)
      if (book.display !== undefined && data.version < (book.display?.omnibus !== undefined ? 4 : 3)) {
        throw new Error('Unsupported display choices.')
      }
      validateDisplay(book)
      if (book.bindings !== undefined) {
        if (data.version < 21) throw new Error('Unsupported binding customization.')
        if (!book.bindings || typeof book.bindings !== 'object' || Array.isArray(book.bindings)) {
          throw new Error('Invalid binding customization.')
        }
        for (const entry of Object.values(book.bindings)) {
          if (entry?.enrichment !== undefined && data.version < 22) {
            throw new Error('Unsupported edition enrichment.')
          }
          if (entry?.binding?.series !== undefined && data.version < 23) {
            throw new Error('Unsupported series coordination.')
          }
          if (entry?.binding?.series?.panoramaImage !== undefined) {
            entry.binding.series.panoramaImage = await unpackImageBlob(entry.binding.series.panoramaImage)
          }
          if (entry?.binding?.coverImage !== undefined) {
            entry.binding.coverImage = await unpackImageBlob(entry.binding.coverImage)
          }
          if (entry?.binding?.spineImage !== undefined) {
            entry.binding.spineImage = await unpackImageBlob(entry.binding.spineImage)
          }
        }
        validateBookBindings(book)
      }
      if (!book.display?.archived) for (const volume of volumes(book)) intended.add(volume.book.id)
      // Reserve bindings even while constituent titles are folded away.
      if (book.display) {
        const { primaryCopyId, extras, omnibus } = book.display
        for (const { copyId } of [{ copyId: primaryCopyId }, ...extras, ...(omnibus?.works.slice(1) ?? [])]) {
          if (bindings.has(copyId)) throw new Error('Duplicate copy.')
          bindings.set(copyId, copyId === primaryCopyId ? book.id : book.id + ':' + copyId)
        }
      }
    } else {
      if ('display' in book) throw new Error('Unfinished book has display choices.')
      if ('bindings' in book) throw new Error('Unfinished book has binding customization.')
      if (book.readingHistory !== undefined) throw new Error('Unfinished book has completed reads.')
      validateAttempts(book.attempts, false, [], !!book.journalEditions)
    }
    if (data.version < 11 && hasLocalContext(book)) throw new Error('Unsupported journal context.')
    if (book.journal !== undefined && data.version < 5) throw new Error('Unsupported journal.')
    for (const entry of book.journal ?? []) {
      if (entry.photo !== undefined) {
        if (data.version < 9) throw new Error('Unsupported journal photo.')
        entry.photo = await unpackPhoto(entry.photo)
      }
    }
    if (data.version < 10 && hasPreferences(book)) throw new Error('Unsupported journal preferences.')
    validateJournal(book)
    if (data.version < 7 && book.journal?.some(entry => entry.passage !== undefined)) {
      throw new Error('Unsupported quotation.')
    }
    if (data.version < 8 && book.journal?.some(needsHistory)) throw new Error('Unsupported journal history.')
    expireTrash(book)
    ids.add(book.id)
  }
  if (library.milestones !== undefined && (data.version < 14 || !validMilestones(library.milestones))) {
    throw new Error('Invalid milestone decorations.')
  }
  if (data.version < 15 && (library.protection !== undefined ||
      library.placements.some(p => 'locked' in p))) {
    throw new Error('Unsupported shelf protection.')
  }
  if (data.version < 16 && library.placements.some(p =>
      isShelved(p) && (p.orientation !== 'upright' || p.elevation !== undefined))) {
    throw new Error('Unsupported shelf arrangements.')
  }
  if (data.version < 17 && library.groups !== undefined) {
    throw new Error('Unsupported shelf groups.')
  }
  if (data.version < 18 && library.collections !== undefined) {
    throw new Error('Unsupported collections.')
  }
  if (data.version < 19 && library.layoutSnapshots !== undefined) {
    throw new Error('Unsupported layout snapshots.')
  }
  if (data.version < 20 && library.placementRules !== undefined) {
    throw new Error('Unsupported placement rules.')
  }
  if (data.version < 21 && (
      library.placements.some(p => !isDefaultDimensions(p.dimensions)) ||
      (library.layoutSnapshots ?? []).some(snapshot => snapshot.placements.some(p => !isDefaultDimensions(p.dimensions)))
  )) {
    throw new Error('Unsupported volume dimensions.')
  }
  if (data.version < 24 && hasBookcases(library)) {
    throw new Error('Unsupported bookcase layout.')
  }
  if (data.version < 25 && hasBookcaseConfig(library)) {
    throw new Error('Unsupported bookcase customization.')
  }
  if (library.bookcases !== undefined) requireValidRoom(library.bookcases)
  validateCollections(library.collections, ids)
  validatePlacementRules(library.placementRules, library.collections, ids)
  validateArrangement(library.placements, intended, library.protection, library.groups, activeBookcases(library.bookcases))
  validateLayoutSnapshots(library.layoutSnapshots, intended, bindings)
  const managed = new Set(bindings.values())
  for (const { bookId, copyId } of library.placements) {
    if ((managed.has(bookId) || bindings.has(copyId)) && bindings.get(copyId) !== bookId) {
      throw new Error('Placement does not match the saved copy.')
    }
  }
  return library
}
