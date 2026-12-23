import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock, X } from 'lucide-react'
import {
  bindingCssVars, bindingDataAttrs, bindingMaterials, bindingPalettes, bindingWears, coverStyles, formatMarkers,
  numberingStyles, panoramaPresets, resolveBinding, spineTypes, volumeBindingKey, volumeBindingKeyFromBookId,
  type BindingCustomization, type NumberingStyle, type PanoramaPresetId,
} from './binding'
import {
  applySeriesCoordination, caseConfig, clearSeriesCoordination, ShelfHistory, type CompletedBook, type GuestLibrary,
} from './catalog'
import { intendedVolumes } from './display'
import { FormatMark } from './FormatMark'
import {
  dimensionLimits, groupOrder, isShelved, isShelfLocked, locationName, clearHeight, PlacementConflict, previewGroupHeight,
  shelfGaps, shelfNumbers, shelfRow, type GroupHeightConflict, type GroupHeightPreview, type Placement,
} from './nook'
import { PanoramaSlice } from './PanoramaSlice'
import { checkOriginal, photoTypes } from './photo'
import { ReadingError } from './reading'
import type { BookcaseConfig } from './scene/layout'
import { buildSeriesBindings, checkPanoramaAlignment, type SeriesAppearancePlan } from './series'
import { ReservedGaps, ShelfDividers, shelfProps, Spines } from './ShelfEditor'
import { CatalogInspection } from './ShelfFocus'
import './series.css'

type Appearance = Pick<SeriesAppearancePlan,
  'palette' | 'coverStyle' | 'spineType' | 'material' | 'formatMarker' | 'wear'> & {
    numbering?: NumberingStyle
    startNumber?: string
    panorama?: PanoramaPresetId
    panoramaImage?: Blob | null
  }

const selects = [
  { key: 'coverStyle', label: 'Cover style', options: coverStyles, fallback: 'classic' },
  { key: 'spineType', label: 'Spine lettering', options: spineTypes, fallback: 'classic-serif' },
  { key: 'material', label: 'Material', options: bindingMaterials, fallback: 'cloth' },
  { key: 'formatMarker', label: 'Format mark', options: formatMarkers, fallback: 'none' },
  { key: 'wear', label: 'Wear', options: bindingWears, fallback: 'none' },
] as const

/** Which measurement a height conflict breaks, for the clearance badge. */
function badge(conflict: GroupHeightConflict, targetHeight: number, config: BookcaseConfig) {
  switch (conflict.kind) {
    case 'height-limit': return `Height ${targetHeight} mm of ${clearHeight(config, conflict.shelf)} mm`
    case 'width-limit': return 'Too wide'
    case 'depth-limit': return 'Too deep'
    case 'space': return 'No room'
    default: return 'Locked'
  }
}

export function SeriesCoordinatorDialog({
  library, catalog, caseId, history, initialBookIds, initialGroupId, onSaved, exit,
}: {
  /** One bookcase's view, so a set is coordinated along its own shelves. */
  library: GuestLibrary
  catalog: GuestLibrary
  caseId: string
  history: ShelfHistory
  initialBookIds?: string[]
  initialGroupId?: string
  onSaved: (library: GuestLibrary, text: string) => void
  exit: () => void
}) {
  const config = caseConfig(library, caseId)
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const inspectTrigger = useRef<HTMLButtonElement | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  const books = useMemo(() => intendedVolumes(library.books).map(v => v.book), [library.books])
  const booksById = useMemo(() => new Map(books.map(book => [book.id, book])), [books])
  const shelved = useMemo(() => library.placements.filter(isShelved), [library.placements])
  const membersOf = (groupId: string) => (library.groups?.find(g => g.id === groupId)?.copyIds ?? [])
    .flatMap(id => shelved.find(p => p.copyId === id)?.bookId ?? [])

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    initialBookIds ?? (initialGroupId ? membersOf(initialGroupId) : []))
  const [name, setName] = useState<string>()
  const [appearance, setAppearance] = useState<Appearance>({})
  const [target, setTarget] = useState<string>()
  const [previewing, setPreviewing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [inspecting, setInspecting] = useState<CompletedBook>()

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    heading.current?.focus({ preventScroll: true })
    return () => modal.close()
  }, [])

  useEffect(() => {
    if (previewing) panel.current?.scrollIntoView({ block: 'nearest' })
  }, [previewing])

  const members = useMemo(() => selectedIds
    .flatMap(id => shelved.find(p => p.bookId === id) ?? [])
    .sort(groupOrder), [selectedIds, shelved])
  const ids = useMemo(() => members.map(p => p.bookId), [members])
  const group = library.groups?.find(g =>
    g.copyIds.length === members.length && members.every(p => g.copyIds.includes(p.copyId)))
  const enough = members.length >= 2

  // Unchanged controls follow the first volume of the set.
  const first = members[0] && booksById.get(members[0].bookId)
  const saved: BindingCustomization | undefined =
    first?.bindings?.[volumeBindingKeyFromBookId(first.id)]?.binding
  const palette = appearance.palette ?? (first ? resolveBinding(first).paletteId : 'auto')
  const numbering = appearance.numbering ?? saved?.series?.numbering ?? 'volume'
  const startNumber = appearance.startNumber ?? String(saved?.series?.startNumber ?? 1)
  const panorama = appearance.panorama ?? saved?.series?.panorama ?? 'none'
  const panoramaImage = appearance.panoramaImage === null ? undefined
    : appearance.panoramaImage ?? saved?.series?.panoramaImage
  const nameText = name ?? group?.name ?? saved?.series?.setName ?? ''
  const start = Number(startNumber)
  const startValid = numbering === 'none' || (Number.isInteger(start) && start >= 1 && start <= 999)
  const plan: SeriesAppearancePlan = {
    ...(nameText.trim() ? { setName: nameText.trim() } : {}),
    palette,
    coverStyle: appearance.coverStyle ?? saved?.coverStyle ?? 'classic',
    spineType: appearance.spineType ?? saved?.spineType ?? 'classic-serif',
    material: appearance.material ?? saved?.material ?? 'cloth',
    formatMarker: appearance.formatMarker ?? saved?.formatMarker ?? 'none',
    wear: appearance.wear ?? saved?.wear ?? 'none',
    numbering,
    ...(numbering !== 'none' && startValid ? { startNumber: start } : {}),
    panorama,
    ...(panorama === 'custom' && panoramaImage ? { panoramaImage } : {}),
  }
  const ready = enough && startValid && (panorama !== 'custom' || !!panoramaImage)

  // The strip shows the draft exactly as applying it would bind each volume.
  let draft = new Map<string, BindingCustomization>()
  if (ready) {
    draft = new Map(buildSeriesBindings(library, ids, plan, group?.id ?? 'preview')
      .map(update => [update.bookId, update.binding]))
  }
  const draftLibrary: GuestLibrary = {
    ...library,
    books: library.books.map(work => {
      const bindings = { ...work.bindings }
      for (const [bookId, binding] of draft) {
        if (bookId.split(':')[0] !== work.id) continue
        const key = volumeBindingKey(work.id, bookId)
        bindings[key] = { ...bindings[key], binding }
      }
      return Object.keys(bindings).length ? { ...work, bindings } : work
    }),
  }
  const draftBooks = intendedVolumes(draftLibrary.books).map(v => v.book)
  const alignment = enough ? checkPanoramaAlignment(draftLibrary, ids) : undefined
  const totalThickness = members.reduce((sum, p) => sum + p.dimensions.thickness, 0)
  const tallest = Math.max(0, ...members.map(p => p.dimensions.height))

  const targetText = target ?? String(members[0]?.dimensions.height ?? 220)
  const targetHeight = Number(targetText)
  const targetValid = Number.isInteger(targetHeight) &&
    targetHeight >= dimensionLimits.height.min && targetHeight <= dimensionLimits.height.max
  let heights: GroupHeightPreview | undefined
  if (previewing && enough && targetValid) {
    heights = previewGroupHeight(library.placements, ids, targetHeight, library.protection, config)
  }

  function clearMessages() {
    setError('')
    setNotice('')
  }

  function choose(next: string[]) {
    clearMessages()
    setSelectedIds(next)
    setName(undefined)
    setAppearance({})
    setTarget(undefined)
    setPreviewing(false)
  }

  function toggle(bookId: string) {
    clearMessages()
    setPreviewing(false)
    setSelectedIds(prev => prev.includes(bookId) ? prev.filter(id => id !== bookId) : [...prev, bookId])
  }

  function change(next: Appearance) {
    clearMessages()
    setAppearance(current => ({ ...current, ...next }))
  }

  async function save(run: () => Promise<GuestLibrary>, text: string, failure: string, done?: () => void) {
    if (busy) return
    setBusy(true)
    clearMessages()
    try {
      const next = await run()
      done?.()
      onSaved(next, text)
      setNotice(text)
    } catch (cause) {
      setError(cause instanceof PlacementConflict || cause instanceof ReadingError ? cause.message : failure)
    } finally {
      setBusy(false)
    }
  }

  async function pickImage(file?: File) {
    clearMessages()
    if (!file) return
    try {
      await checkOriginal(file)
      change({ panoramaImage: file })
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Choose a readable JPEG, PNG or WebP image.')
    }
  }

  const title = (bookId: string) => booksById.get(bookId)?.title ?? 'Book'

  return <dialog
    ref={dialog}
    className="history series-dialog"
    aria-labelledby="series-title"
    onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
    onCancel={event => {
      event.preventDefault()
      event.stopPropagation()
      if (!busy) exit()
    }}
  >
    <button type="button" className="dismiss" aria-label="Close series coordinator" onClick={exit} disabled={busy}>
      <X size={20} />
    </button>
    <h2 id="series-title" ref={heading} tabIndex={-1}>Coordinate a series</h2>
    <p className="work">Match bindings across an ordered set. Placed sizes change only when you apply a new height.</p>
    {error && <p role="alert">{error}</p>}
    {!error && notice && <p role="status">{notice}</p>}

    {!!library.groups?.length && (
      <div className="series-groups" role="group" aria-label="Saved groups">
        {library.groups.map((entry, index) => (
          <button type="button" className="secondary" key={entry.id} disabled={busy}
            aria-pressed={group?.id === entry.id} onClick={() => choose(membersOf(entry.id))}>
            <bdi>{entry.name ?? `Group ${index + 1}`}</bdi> · {entry.copyIds.length} books
          </button>
        ))}
      </div>
    )}

    <details className="series-picker" open={selectedIds.length < 2 || !initialBookIds && !initialGroupId}>
      <summary>Choose books ({members.length} selected)</summary>
      {shelfNumbers(config).map(number => {
        const row = shelfRow(library.placements, number)
        if (!row.length) return null
        const all = row.every(p => selectedIds.includes(p.bookId))
        return <fieldset key={number}>
          <legend>Shelf {number}</legend>
          <button type="button" className="secondary" disabled={busy} onClick={() => {
            clearMessages()
            setPreviewing(false)
            const onShelf = new Set(row.map(p => p.bookId))
            setSelectedIds(prev => all ? prev.filter(id => !onShelf.has(id)) : [...new Set([...prev, ...onShelf])])
          }}>{all ? 'Deselect' : 'Select'} Shelf {number}</button>
          {row.map(copy => (
            <label className="series-check" key={copy.copyId}>
              <input type="checkbox" checked={selectedIds.includes(copy.bookId)} disabled={busy}
                onChange={() => toggle(copy.bookId)} />
              <span><bdi>{title(copy.bookId)}</bdi></span>
            </label>
          ))}
        </fieldset>
      })}
    </details>

    <label className="series-name">Set / group name (optional)
      <input type="text" dir="auto" value={nameText} disabled={busy} placeholder="e.g. Earthsea"
        onChange={event => { clearMessages(); setName(event.target.value) }} />
    </label>

    {!enough ? <p>Select at least two shelved books to coordinate them.</p> : <>
      <section aria-label="Coordinated spine preview">
        <div className="series-strip" style={{ maxWidth: totalThickness * 2 }}>
          {members.map(copy => {
            const book = draftBooks.find(b => b.id === copy.bookId)!
            const resolved = resolveBinding(book)
            return <span key={copy.copyId} className="spine" role="img"
              aria-label={`Spine preview · ${book.title}`}
              style={{
                ...bindingCssVars(resolved),
                flexGrow: copy.dimensions.thickness,
                height: `${copy.dimensions.height / tallest * 100}%`,
              }}
              {...bindingDataAttrs(resolved)}>
              <PanoramaSlice series={resolved.series} />
              <bdi>{book.title}</bdi>
              <FormatMark format={resolved.resolvedFormat} size={10} className="spine-format-mark" />
              {resolved.series?.numberLabel &&
                <span className="spine-series-number" aria-hidden="true">{resolved.series.numberLabel}</span>}
            </span>
          })}
        </div>
        {panorama !== 'none' && alignment && (
          <div className="series-alignment" role="status" data-aligned={alignment.aligned}>
            {alignment.aligned
              ? `Panorama aligned across ${members.length} upright books on Shelf ${alignment.shelf}`
              : <><strong>Panorama is not aligned:</strong>
                <ul>{alignment.issues.map(issue => <li key={issue}>{issue}</li>)}</ul></>}
          </div>
        )}
      </section>

      <ol className="series-members" aria-label="Volumes in order">
        {members.map((copy, index) => {
          const book = booksById.get(copy.bookId)!
          const number = draft.has(copy.bookId)
            ? resolveBinding(book, undefined, draft.get(copy.bookId)).series?.numberLabel
            : undefined
          const locked = copy.locked || isShelfLocked(library.protection, copy.shelf)
          return <li key={copy.copyId}>
            <span className="series-badge">{number ?? index + 1}</span>
            <span className="series-member">
              <strong><bdi>{book.title}</bdi></strong> · <bdi>{book.author}</bdi>
              <small>
                {locationName(copy)} · {copy.dimensions.height} mm
                {locked && <> · <Lock size={11} aria-hidden /> Locked</>}
              </small>
            </span>
            <button type="button" className="secondary" disabled={busy} aria-label={`Inspect ${book.title}`}
              onClick={event => {
                inspectTrigger.current = event.currentTarget
                setInspecting(book)
              }}>Inspect</button>
          </li>
        })}
      </ol>

      <fieldset className="series-section">
        <legend>Matching bindings</legend>
        <div className="series-fields">
          <label>Palette
            <select value={palette} disabled={busy}
              onChange={event => change({ palette: event.target.value as Appearance['palette'] })}>
              <option value="auto">Auto (each volume’s own)</option>
              {bindingPalettes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <label>Numbering
            <select value={numbering} disabled={busy}
              onChange={event => change({ numbering: event.target.value as NumberingStyle })}>
              {numberingStyles.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <label>Start number
            <input type="number" inputMode="numeric" min="1" max="999" value={startNumber}
              disabled={busy || numbering === 'none'}
              onChange={event => change({ startNumber: event.target.value })} />
          </label>
          <label>Panorama design
            <select value={panorama} disabled={busy}
              onChange={event => change({ panorama: event.target.value as PanoramaPresetId })}>
              {panoramaPresets.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          {selects.map(({ key, label, options, fallback }) => (
            <label key={key}>{label}
              <select value={plan[key] ?? fallback} disabled={busy}
                onChange={event => change({ [key]: event.target.value })}>
                {options.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
              </select>
            </label>
          ))}
        </div>
        {panorama === 'custom' && (
          <div className="series-upload">
            <label>Panorama image
              <input ref={fileInput} type="file" accept={photoTypes.join(',')} disabled={busy}
                onChange={event => void pickImage(event.target.files?.[0])} />
            </label>
            {panoramaImage && <button type="button" className="secondary" disabled={busy} onClick={() => {
              change({ panoramaImage: null })
              if (fileInput.current) fileInput.current.value = ''
            }}>Remove panorama image</button>}
          </div>
        )}
        {!startValid && <p className="series-note">Start numbers run from 1 to 999.</p>}
        {panorama !== 'none' && <p className="series-note">A panorama replaces individual spine artwork. Cover art is kept.</p>}
        <div className="series-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => void save(
            () => clearSeriesCoordination(ids, { restoreAutomatic: true }),
            'Automatic bindings restored.', 'Could not restore automatic bindings.',
            () => {
              setAppearance({ numbering: 'none', panorama: 'none' })
              if (fileInput.current) fileInput.current.value = ''
            },
          )}>Restore automatic bindings</button>
          <button type="button" disabled={busy || !ready} onClick={() => void save(
            () => applySeriesCoordination(ids, plan, { groupId: group?.id, groupName: nameText }),
            `Coordinated ${members.length} bindings. Books stayed in place.`, 'Bindings not saved.',
            () => setAppearance({}),
          )}>Apply bindings</button>
        </div>
      </fieldset>

      <fieldset className="series-section">
        <legend>Match shelf heights (optional)</legend>
        <p className="series-note">Now {members.map(p => `${p.dimensions.height} mm`).join(', ')}</p>
        <div className="series-presets">
          {([['Shortest', Math.min(...members.map(p => p.dimensions.height))], ['Tallest', tallest],
            ['Standard (220 mm)', 220]] as const).map(([label, value]) => (
            <button type="button" className="secondary" key={label} disabled={busy}
              onClick={() => { clearMessages(); setTarget(String(value)) }}>{label}</button>
          ))}
        </div>
        <label className="series-height">Target height (mm)
          <input type="number" inputMode="numeric" min={dimensionLimits.height.min} max={dimensionLimits.height.max}
            value={targetText} disabled={busy} onChange={event => { clearMessages(); setTarget(event.target.value) }} />
        </label>
        {!targetValid && <p className="series-note">
          Enter a whole height from {dimensionLimits.height.min} to {dimensionLimits.height.max} mm.
        </p>}
        <div className="series-actions">
          <button type="button" className="secondary" disabled={busy || !targetValid}
            onClick={() => { clearMessages(); setPreviewing(true) }}>Preview height change</button>
        </div>
        {heights && (
          <div className="series-heights" ref={panel}>
            {(heights.shelves.length ? heights.shelves : [...new Set(members.map(p => p.shelf))]).map(shelf => (
              <div className="editor-row" key={shelf}>
                <strong>Shelf {shelf} · {heights.conflicts.some(c => c.shelf === shelf) ? 'Saved positions' : 'Preview'}</strong>
                <div className="shelf" role="group" aria-label={`Shelf ${shelf} height preview`} {...shelfProps(config, shelf)}>
                  <ShelfDividers config={config} shelf={shelf} />
                  <Spines books={books} highlights={new Set(ids)} config={config}
                    placements={(heights.rows[shelf] ?? shelfRow(library.placements, shelf)) as Placement[]} />
                  <ReservedGaps gaps={shelfGaps(library.protection, shelf)} config={config} />
                </div>
              </div>
            ))}
            {heights.conflicts.length ? (
              <div className="series-conflicts" role="alert">
                <strong>Heights cannot change yet</strong>
                <ul>
                  {heights.conflicts.map(conflict => <li key={conflict.copyId}>
                    <bdi>{title(conflict.bookId)}</bdi> · Shelf {conflict.shelf}: {conflict.reason}{' '}
                    <span data-fit="over">{badge(conflict, heights.targetHeight, config)}</span>
                  </li>)}
                </ul>
              </div>
            ) : (
              <div className="change-summary" aria-live="polite">
                {heights.unchanged ? <p>Every book already stands at {heights.targetHeight} mm.</p> : <>
                  {heights.changes.map(entry => <p key={entry.copyId}>
                    “<bdi>{title(entry.bookId)}</bdi>” {entry.fromHeight} → {entry.toHeight} mm
                  </p>)}
                  {heights.shifts.length ? heights.shifts.map((shift, index) => <p key={index}>
                    “<bdi>{title(shift.bookId)}</bdi>” {shift.kind === 'offset' ? 'moves' : 'settles'} from{' '}
                    {shift.from} to {shift.to} mm.
                  </p>) : <p>No books move.</p>}
                </>}
              </div>
            )}
            <div className="series-actions">
              <button type="button" className="secondary" disabled={busy} onClick={() => {
                clearMessages()
                setPreviewing(false)
                setTarget(undefined)
              }}>Cancel height change</button>
              <button type="button" disabled={busy || !!heights.conflicts.length || heights.unchanged}
                onClick={() => void save(
                  () => history.resizeGroupHeight(library.placements, ids, targetHeight, library.protection, config),
                  `Matched ${members.length} books to ${targetHeight} mm.`, 'Height change not saved.',
                  () => setPreviewing(false),
                )}>Apply height change</button>
            </div>
          </div>
        )}
      </fieldset>
    </>}

    {inspecting && createPortal(
      <CatalogInspection library={catalog} book={inspecting} backLabel="Back to series" exit={() => {
        setInspecting(undefined)
        requestAnimationFrame(() => inspectTrigger.current?.focus())
      }} />,
      document.body,
    )}
  </dialog>
}
