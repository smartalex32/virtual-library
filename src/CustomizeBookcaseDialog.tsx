import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Ban, Check, Lock, Minus, Plus, Ruler, Trash2, X } from 'lucide-react'
import {
  previewBookcaseCustomization, type BookcaseCustomization, type CustomizationMode, type DisplacedVolume,
} from './bookcases'
import { caseConfig, type CompletedBook, type GuestLibrary, type ShelfHistory } from './catalog'
import { intendedVolumes } from './display'
import {
  caseProtection, casePlacements, gapLabel, isShelfLocked, locationName, occupiedWidth, PlacementConflict,
  shelfDividers, shelfGaps, shelfNumbers, shelfRow,
} from './nook'
import {
  activeBookcases, bookcaseConfigLimits as limits, bookcaseDimensions3D, bookcaseFinishes, bookcaseLocation,
  DIVIDER_THICKNESS, validateBookcaseConfig, type BookcaseConfig,
} from './scene/layout'
import { ReservedGaps, ShelfDividers, shelfProps, Spines } from './ShelfEditor'
import './customize-bookcase.css'

const widthPresets = [
  { label: 'Compact', width: 210 }, { label: 'Classic', width: 300 },
  { label: 'Wide', width: 390 }, { label: 'Gallery', width: 480 },
]
const newShelfHeight = 225
const widest = bookcaseDimensions3D({
  width: limits.width.max, depth: limits.depth.max, shelfHeights: [newShelfHeight, newShelfHeight], dividers: [], finish: 'walnut',
}).outerWidth
const countBooks = (count: number) => `${count} ${count === 1 ? 'book' : 'books'}`

/** Whole millimetres. Keeps what is typed until it reads as a number. */
function Size({ label, name, value, step, min, max, disabled, onChange }: {
  label: string; name: string; value: number; step: number; min: number; max: number; disabled: boolean
  onChange: (value: number) => void
}) {
  const [text, setText] = useState<string>()
  // Another control changed the size, so show it.
  useEffect(() => setText(current => current !== undefined && Number(current) === value ? current : undefined), [value])
  const nudge = (delta: number) => {
    setText(undefined)
    onChange(Math.min(max, Math.max(min, (Number.isFinite(value) ? value : min) + delta)))
  }
  return <div className="size-field">
    <label><span>{label}</span>
      <input type="number" inputMode="numeric" min={min} max={max} aria-label={`${name} in millimetres`} disabled={disabled}
        value={text ?? (Number.isFinite(value) ? String(value) : '')}
        onChange={event => {
          setText(event.target.value)
          onChange(event.target.value.trim() ? Number(event.target.value) : NaN)
        }} />
    </label>
    <button type="button" className="secondary" aria-label={`Decrease ${name.toLowerCase()} by ${step} mm`}
      disabled={disabled || value <= min} onClick={() => nudge(-step)}><Minus size={16} aria-hidden /></button>
    <button type="button" className="secondary" aria-label={`Increase ${name.toLowerCase()} by ${step} mm`}
      disabled={disabled || value >= max} onClick={() => nudge(step)}><Plus size={16} aria-hidden /></button>
  </div>
}

/** The draft case as it would stand, with every book where the preview puts it. */
function Schematic({ preview, config, caseId, books }: {
  preview: BookcaseCustomization; config: BookcaseConfig; caseId: string; books: CompletedBook[]
}) {
  const placements = casePlacements(preview.placements, caseId)
  const protection = caseProtection(preview.protection, caseId)
  const moved = new Set(preview.displaced.filter(d => d.outcome === 'reflowed').map(d => d.bookId))
  return <figure className="case-figure">
    <div className="case-schematic" data-finish={config.finish} role="group" aria-label="Bookcase preview"
      style={{ width: `${bookcaseDimensions3D(config).outerWidth / widest * 100}%` } as CSSProperties}>
      {shelfNumbers(config).map(shelf => {
        const locked = isShelfLocked(protection, shelf)
        return <div className="shelf" key={shelf} role="group" aria-label={`Shelf ${shelf} preview`}
          data-locked={locked || undefined} {...shelfProps(config, shelf)}>
          <ShelfDividers config={config} shelf={shelf} />
          <Spines books={books} placements={shelfRow(placements, shelf)} highlights={moved} config={config} />
          <ReservedGaps gaps={shelfGaps(protection, shelf)} config={config} />
          {locked && <span className="shelf-lock-badge" role="img" aria-label={`Shelf ${shelf} locked`}><Lock size={12} aria-hidden /></span>}
        </div>
      })}
    </div>
    <figcaption>
      {config.width} mm wide · {config.depth} mm deep · {config.shelfHeights.length} shelves
      {moved.size > 0 && <span className="moved-key">Outlined books move</span>}
    </figcaption>
  </figure>
}

/** The middle of the widest run free of books, gaps and dividers. */
function openMiddle(preview: BookcaseCustomization, config: BookcaseConfig, caseId: string, shelf: number) {
  const taken = [
    ...shelfRow(casePlacements(preview.placements, caseId), shelf).map(p => [p.offset, p.offset + occupiedWidth(p)]),
    ...shelfGaps(caseProtection(preview.protection, caseId), shelf).map(g => [g.offset, g.offset + g.width]),
  ]
  const split = shelfDividers(config, shelf).map(d => [d.offset, d.offset + DIVIDER_THICKNESS])
  const widestRun = (blocked: number[][]) => {
    let start = 0, best = { start: 0, width: 0 }
    for (const [from, to] of [...blocked].sort((a, b) => a[0] - b[0]).concat([[config.width, config.width]])) {
      if (from - start > best.width) best = { start, width: from - start }
      start = Math.max(start, to)
    }
    return Math.round(best.start + (best.width - DIVIDER_THICKNESS) / 2)
  }
  const middle = widestRun([...split, ...taken])
  const fits = !validateBookcaseConfig({ ...config, dividers: [...config.dividers, { id: 'try', shelf, offset: middle }] })
  return fits ? middle : widestRun(split)
}

function DividerEditor({ dividers: drafted, config, preview, caseId, disabled, blocked, onChange }: {
  /** As drafted, which may not fit yet, so any of them can still be removed. */
  dividers: BookcaseConfig['dividers']
  config: BookcaseConfig; preview: BookcaseCustomization; caseId: string; disabled: boolean
  /** The draft can't be built, so nothing can be added to it. */
  blocked: boolean
  onChange: (dividers: BookcaseConfig['dividers']) => void
}) {
  const [chosen, setShelf] = useState(1)
  const [typed, setTyped] = useState<string>()
  const problemId = useId()
  const addButton = useRef<HTMLButtonElement>(null)
  const shelf = Math.min(chosen, config.shelfHeights.length)
  const text = typed ?? String(openMiddle(preview, config, caseId, shelf))
  const dividers = [...drafted].sort((a, b) => a.shelf - b.shelf || a.offset - b.offset)
  const candidate = [...drafted, { id: 'new', shelf, offset: text.trim() ? Number(text) : NaN }]
  const problem = blocked ? undefined : validateBookcaseConfig({ ...config, dividers: candidate })
  return <fieldset>
    <legend>Dividers</legend>
    {dividers.length ? <ul className="divider-list">
      {dividers.map(divider => <li key={divider.id}>
        <span>Shelf {divider.shelf} · {divider.offset} mm from left</span>
        <button type="button" className="secondary" disabled={disabled}
          aria-label={`Remove divider on shelf ${divider.shelf} at ${divider.offset} mm`}
          onClick={() => {
            onChange(drafted.filter(d => d !== divider))
            addButton.current?.focus()
          }}><Trash2 size={16} aria-hidden />Remove</button>
      </li>)}
    </ul> : <p>No dividers. Books run the full width of every shelf.</p>}
    <div className="divider-form">
      <label><span>Shelf</span>
        <select aria-label="Divider shelf" value={shelf} disabled={disabled || blocked}
          onChange={event => { setShelf(Number(event.target.value)); setTyped(undefined) }}>
          {shelfNumbers(config).map(n => <option key={n} value={n}>Shelf {n}</option>)}
        </select>
      </label>
      <label><span>From left (mm)</span>
        <input type="number" inputMode="numeric" min={limits.minBayWidth} max={config.width - limits.minBayWidth - DIVIDER_THICKNESS}
          aria-label="Divider position in millimetres" aria-describedby={problem ? problemId : undefined}
          disabled={disabled || blocked} value={text} onChange={event => setTyped(event.target.value)} />
      </label>
      {/* Stays focusable while it can't be used, so focus survives removing a divider. */}
      <button ref={addButton} type="button" className="secondary" disabled={disabled} aria-disabled={blocked || !!problem || undefined}
        onClick={() => {
          if (blocked || problem) return
          onChange([...drafted, { id: crypto.randomUUID(), shelf, offset: Number(text) }])
          setTyped(undefined)
        }}><Plus size={16} aria-hidden />Add divider</button>
    </div>
    {problem && <p className="field-problem" id={problemId}>{problem}</p>}
  </fieldset>
}

function Displaced({ item }: { item: DisplacedVolume }) {
  return <li>
    <strong><bdi>{item.title}</bdi>{item.locked && <span className="locked-badge"><Lock size={11} aria-hidden />Locked</span>}</strong>
    <span>Now at {locationName(item.from)}</span>
    {item.reasons.map(reason => <span key={reason}>{reason}</span>)}
    <span className="outcome" data-outcome={item.outcome}>
      {item.to ? `Moves to ${locationName(item.to)}` : 'Becomes unshelved · stays in catalog'}
    </span>
  </li>
}

export function CustomizeBookcaseDialog({ library, history, caseId: initialCaseId, onCase, onSaved, exit }: {
  library: GuestLibrary
  history: ShelfHistory
  caseId?: string
  onCase?: (caseId: string) => void
  onSaved: (library: GuestLibrary, notice: string) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const group = useId()
  const bookcases = activeBookcases(library.bookcases)
  const [chosen, setChosen] = useState(initialCaseId)
  const entry = bookcases.find(b => b.id === chosen) ?? bookcases[0]
  const caseId = entry.id
  const saved = caseConfig(library, caseId)
  // `draft` holds what is typed; `shown` is the last version that can be built.
  const [draft, setDraft] = useState(saved)
  const [shown, setShown] = useState(saved)
  const [mode, setMode] = useState<CustomizationMode>('reflow')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const books = useMemo(() => intendedVolumes(library.books).map(v => v.book), [library.books])
  const invalid = validateBookcaseConfig(draft)
  const preview = useMemo(() => previewBookcaseCustomization(library, caseId, shown, mode), [library, caseId, shown, mode])
  const { displaced, droppedLocks, droppedGaps } = preview
  const held = casePlacements(library.placements, caseId).length
  const ready = !busy && !invalid && !preview.unchanged && !preview.problem

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    heading.current?.focus({ preventScroll: true })
    return () => modal.close()
  }, [])

  function change(next: Partial<BookcaseConfig>) {
    const config = { ...draft, ...next }
    setError('')
    setDraft(config)
    if (!validateBookcaseConfig(config)) setShown(config)
  }

  function choose(id: string) {
    const config = caseConfig(library, id)
    setChosen(id)
    setDraft(config)
    setShown(config)
    setMode('reflow')
    setError('')
    onCase?.(id)
  }

  /** Shelves join and leave at the bottom, so the ones above keep their numbers. */
  function setCount(count: number) {
    const shelfHeights = draft.shelfHeights.slice(0, count)
    while (shelfHeights.length < count) {
      const left = limits.maxOpenHeightMm - shelfHeights.reduce((sum, h) => sum + h, 0)
      shelfHeights.push(Math.max(limits.shelfHeight.min, Math.min(newShelfHeight, left || newShelfHeight)))
    }
    change({ shelfHeights, dividers: draft.dividers.filter(d => d.shelf <= count) })
  }

  async function apply() {
    if (!ready) return
    setBusy(true)
    setError('')
    try {
      const after = await history.customizeBookcase(library, caseId, shown, mode)
      const reflowed = displaced.filter(d => d.outcome === 'reflowed').length
      const unshelved = displaced.length - reflowed
      onSaved(after, preview.materialOnly ? `Refinished ${entry.name}. Every book stayed in place.`
        : [`Customized ${entry.name}.`, reflowed && `${countBooks(reflowed)} moved to open space.`,
          unshelved && `${countBooks(unshelved)} unshelved, still in your catalog.`].filter(Boolean).join(' '))
    } catch (cause) {
      setError(cause instanceof PlacementConflict ? cause.message :
        'Bookcase not saved. Free up device space without clearing site data, then retry.')
      setBusy(false)
    }
  }

  const releases = droppedLocks.length > 0 || droppedGaps.length > 0
  const status = invalid || preview.problem ? 'blocked' : preview.unchanged ? undefined
    : preview.warning || displaced.length || releases ? 'narrow' : 'valid'
  const Icon = status && { blocked: Ban, narrow: AlertTriangle, valid: Check }[status]
  const summary = invalid ?? preview.problem ?? (preview.unchanged
    ? `${held ? `${countBooks(held)} in ${held === 1 ? 'its saved place' : 'their saved places'}. ` : ''}Change anything to preview it.`
    : preview.materialOnly ? `Only the finish changes. ${held ? `All ${countBooks(held)} keep their exact places.` : 'No book is touched.'}`
    : displaced.length ? `${countBooks(displaced.length)} no longer ${displaced.length === 1 ? 'fits' : 'fit'}. ${countBooks(preview.preserved.length)} ${preview.preserved.length === 1 ? 'keeps its' : 'keep their'} exact ${preview.preserved.length === 1 ? 'place' : 'places'}.`
    : (held ? 'Every book keeps its exact place' : 'This bookcase is empty, so nothing moves') +
      (releases ? ', but some shelf protection is removed.' : '.'))

  return <dialog ref={dialog} className="history customize-dialog" aria-labelledby={group + 'title'}
    onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation() }}
    onCancel={event => {
      event.preventDefault()
      event.stopPropagation()
      if (!busy) exit()
    }}>
    <div className="customize-body">
      <button type="button" className="dismiss" aria-label="Close bookcase customization" disabled={busy} onClick={exit}><X size={20} /></button>
      <h2 id={group + 'title'} ref={heading} tabIndex={-1}><Ruler size={22} aria-hidden /> Customize bookcase</h2>
      <p className="work">{bookcases.length > 1 ? '' : `${entry.name} · ${bookcaseLocation(entry)}. `}Nothing changes until you apply.</p>
      <div className="customize-layout">
        <div className="customize-preview">
          {bookcases.length > 1 && <label className="case-picker">Bookcase
            <select value={caseId} disabled={busy} onChange={event => choose(event.target.value)}>
              {bookcases.map(b => <option key={b.id} value={b.id}>{b.name} · {bookcaseLocation(b)}</option>)}
            </select>
          </label>}
          <Schematic preview={preview} config={shown} caseId={caseId} books={books} />
          {/* Focusable so the keyboard can scroll it. */}
          <section className="customize-status" aria-label="What changes" tabIndex={displaced.length ? 0 : undefined}>
            <div aria-live="polite" aria-atomic="true">
              <p className="status-line" data-status={status}>{Icon && <Icon size={17} aria-hidden />}<span>{summary}</span></p>
              {!invalid && !preview.problem && preview.warning && !preview.unchanged &&
                <p className="status-line" data-status="narrow"><span>{preview.warning} You can still apply.</span></p>}
            </div>
            {displaced.length > 0 && <>
              <fieldset className="displaced-choice">
                <legend>Displaced books</legend>
                {([['reflow', 'Reflow to open space', 'Each goes to the nearest place it fits. Any without room are unshelved.'],
                  ['unshelve', 'Unshelve displaced books', 'They leave the shelves and stay in your catalog.']] as const).map(([id, label, note]) =>
                  <label key={id}>
                    <input type="radio" name={group + 'mode'} checked={mode === id} disabled={busy} onChange={() => setMode(id)} />
                    <span><strong>{label}</strong>{note}</span>
                  </label>)}
              </fieldset>
              <ul className="displaced-list" aria-label="Displaced books">
                {displaced.map(item => <Displaced key={item.copyId} item={item} />)}
              </ul>
            </>}
            {(droppedLocks.length > 0 || droppedGaps.length > 0) && <ul className="dropped-list" aria-label="Protection that is removed">
              {droppedLocks.map(shelf => <li key={shelf}>The lock on Shelf {shelf} is removed with the shelf.</li>)}
              {droppedGaps.map(gap => <li key={gap.id}>
                The reserved gap on Shelf {gap.shelf}, {gapLabel(gap)}{gap.label && <> (<bdi>{gap.label}</bdi>)</>}, no longer fits and is released.
              </li>)}
            </ul>}
          </section>
        </div>
        <div className="customize-controls">
          <fieldset>
            <legend>Finish</legend>
            <div className="finish-options">
              {bookcaseFinishes.map(finish => <button type="button" className="secondary" key={finish.id} disabled={busy}
                aria-pressed={draft.finish === finish.id} onClick={() => change({ finish: finish.id })}>
                <span className="swatch" aria-hidden style={{ background: finish.swatch, borderColor: finish.trim }} />{finish.label}
              </button>)}
            </div>
          </fieldset>
          <fieldset>
            <legend>Size</legend>
            <div className="width-presets" role="group" aria-label="Width presets">
              {widthPresets.map(({ label, width }) => <button type="button" className="secondary" key={label} disabled={busy}
                aria-pressed={draft.width === width} onClick={() => change({ width })}>{label}</button>)}
            </div>
            <div className="size-grid">
              <Size label="Width (mm)" name="Width" value={draft.width} step={30} {...limits.width} disabled={busy}
                onChange={width => change({ width })} />
              <Size label="Depth (mm)" name="Depth" value={draft.depth} step={10} {...limits.depth} disabled={busy}
                onChange={depth => change({ depth })} />
            </div>
          </fieldset>
          <fieldset>
            <legend>Shelves</legend>
            <div className="shelf-count" role="group" aria-label="Number of shelves">
              {[2, 3, 4].map(count => <button type="button" className="secondary" key={count} disabled={busy}
                aria-pressed={draft.shelfHeights.length === count} onClick={() => setCount(count)}>{count} shelves</button>)}
            </div>
            <p>Shelf 1 is at the top. Shelves are added and removed at the bottom.</p>
            <div className="size-grid">
              {draft.shelfHeights.map((height, i) => <Size key={i} label={`Shelf ${i + 1} height (mm)`} name={`Shelf ${i + 1} height`}
                value={height} step={15} {...limits.shelfHeight} disabled={busy}
                onChange={value => change({ shelfHeights: draft.shelfHeights.map((h, j) => j === i ? value : h) })} />)}
            </div>
          </fieldset>
          <DividerEditor key={caseId} dividers={draft.dividers} config={shown} preview={preview} caseId={caseId}
            disabled={busy} blocked={!!invalid}
            onChange={dividers => change({ dividers })} />
        </div>
      </div>
    </div>
    <div className="customize-foot">
      {error && <p role="alert">{error}</p>}
      <button type="button" className="secondary" disabled={busy} onClick={exit}>Cancel</button>
      <button type="button" disabled={!ready} onClick={() => void apply()}>
        {busy ? 'Saving…' : preview.materialOnly && !invalid ? 'Apply finish' : 'Apply changes'}
      </button>
    </div>
  </dialog>
}

/** Opens the dialog above the room, which rests until it closes. */
export function CustomizeButton({ library, history, caseId, disabled, onPause, onSaved }: {
  library: GuestLibrary
  history: ShelfHistory
  caseId?: string
  disabled?: boolean
  onPause: (paused: boolean) => void
  onSaved: (library: GuestLibrary, notice: string) => void
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  function toggle(value: boolean) {
    onPause(value)
    setOpen(value)
    if (!value) requestAnimationFrame(() => trigger.current?.focus())
  }
  return <>
    <button ref={trigger} type="button" className="secondary customize" aria-haspopup="dialog" aria-label="Customize bookcase"
      title="Customize bookcase" disabled={disabled} onClick={() => toggle(true)}>
      <Ruler size={17} aria-hidden /><span>Customize</span>
    </button>
    {open && createPortal(<CustomizeBookcaseDialog library={library} history={history} caseId={caseId}
      onSaved={(saved, notice) => { onSaved(saved, notice); toggle(false) }} exit={() => toggle(false)} />, document.body)}
  </>
}
