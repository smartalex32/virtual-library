import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, Ban, Check, Minus, Plus, Redo2, RotateCw, Trash2, Undo2 } from 'lucide-react'
import {
  keepInRoom, previewBookcaseAdd, previewBookcaseMove, previewBookcaseRemoval, samePose, turnBookcase,
  type BookcasePreview, type BookcaseTransfer,
} from './bookcases'
import type { BookcaseResolution, GuestLibrary, ShelfHistory } from './catalog'
import { casePlacements, PlacementConflict } from './nook'
import {
  activeBookcases, bookcaseFacings, bookcaseLocation, bookcasePresets,
  type BookcaseFacing, type BookcasePose,
} from './scene/layout'
import './planner.css'

// One planner behind the floor plan and the room's Arrange panel, so both apply the same
// checks and say the same thing. Nothing is saved until the reader confirms.

export type PlannerMode = 'move' | 'add' | 'remove'

const step = 0.1
const mm = (metres: number) => Math.round(metres * 1000) / 1000
const countBooks = (count: number) => `${count} ${count === 1 ? 'book' : 'books'}`
const capital = (word: string) => word[0].toUpperCase() + word.slice(1)

export function usePlanner({ library, history, initialCaseId, initialMode = 'move', onSaved }: {
  library: GuestLibrary
  history: ShelfHistory
  initialCaseId?: string
  initialMode?: PlannerMode
  onSaved: (library: GuestLibrary, notice: string) => void
}) {
  const bookcases = activeBookcases(library.bookcases)
  const [chosen, setChosen] = useState(initialCaseId)
  const [wanted, setMode] = useState<PlannerMode>(initialMode)
  const [draft, setDraft] = useState<BookcasePose>()
  const [resolution, resolve] = useState<BookcaseResolution>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const entry = bookcases.find(b => b.id === chosen) ?? bookcases[0]
  const mode = entry ? wanted : 'add'

  const opening = useMemo(() => {
    if (mode !== 'add') return undefined
    const tries = bookcasePresets.map(({ x, z, facing }) => previewBookcaseAdd(bookcases, { x, z, facing }))
    return (tries.find(t => t.status === 'valid') ?? tries.find(t => t.status === 'narrow') ?? tries[0]).entry
  }, [mode, bookcases])
  const pose: BookcasePose = draft ?? (mode === 'add' ? opening! : entry)
  const preview = useMemo<BookcasePreview>(() => mode === 'add'
    ? previewBookcaseAdd(bookcases, pose) : previewBookcaseMove(bookcases, entry.id, pose),
  [mode, bookcases, entry, pose])
  const removal = useMemo(() => mode === 'remove' ? previewBookcaseRemoval(library, entry.id) : undefined,
    [mode, library, entry])

  function reset() {
    setDraft(undefined)
    resolve(undefined)
    setError('')
    setNotice('')
  }

  async function run(action: () => Promise<GuestLibrary>, text: string, after?: (saved: GuestLibrary) => void) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await action()
      reset()
      after?.(saved)
      setNotice(text)
      onSaved(saved, text)
    } catch (cause) {
      setError(cause instanceof PlacementConflict ? cause.message :
        'Bookcases not saved. Free up device space without clearing site data, then retry.')
    } finally {
      setBusy(false)
    }
  }

  const books = entry ? casePlacements(library.placements, entry.id).length : 0
  const removable = !!removal && (!removal.copies.length || !!resolution)
  const ready = !busy && (mode === 'remove' ? removable : !preview.problem && !preview.unchanged)

  function confirm() {
    if (!ready) return
    if (mode === 'move') {
      void run(() => history.moveBookcase(library, entry.id, pose),
        `Moved ${entry.name} to ${bookcaseLocation(pose)}${books ? `. ${countBooks(books)} moved with it` : ''}.`)
    } else if (mode === 'add') {
      void run(() => history.addBookcase(library, pose), `Added ${preview.entry.name}, ${bookcaseLocation(pose)}.`, saved => {
        setChosen(activeBookcases(saved.bookcases).at(-1)!.id)
        setMode('move')
      })
    } else {
      const choice = resolution ?? { mode: 'unshelve' }
      const transfer = choice.mode === 'transfer'
        ? removal!.transfers.find(t => t.target.id === choice.targetCaseId) : undefined
      const text = !books ? `Removed ${entry.name}.`
        : transfer ? `Removed ${entry.name}. ${countBooks(transfer.preserved + transfer.relocated)} moved to ${transfer.target.name}${transfer.overflow.length ? `; ${transfer.overflow.length} unshelved` : ''}.`
        : `Removed ${entry.name}. ${countBooks(books)} unshelved, all still in your catalog.`
      void run(() => history.removeBookcase(library, entry.id, choice), text, () => {
        setChosen(transfer?.target.id)
        setMode('move')
      })
    }
  }

  return {
    library, bookcases, entry, mode, pose, preview, removal, resolution, resolve, books, busy, error, notice, ready, confirm,
    edited: !!draft || wanted !== 'move',
    canUndo: history.canUndo, canRedo: history.canRedo,
    choose(id: string) { reset(); setChosen(id) },
    setMode(next: PlannerMode) { reset(); setMode(next) },
    place(next: BookcasePose) {
      setError('')
      setNotice('')
      setDraft({ x: mm(next.x), z: mm(next.z), facing: next.facing })
    },
    cancel() { reset(); setMode('move') },
    /** Take in a change made to the same bookcase elsewhere. */
    accept(saved: GuestLibrary, text: string) { reset(); setNotice(text); onSaved(saved, text) },
    undo: () => run(() => history.undo(), 'Change undone.'),
    redo: () => run(() => history.redo(), 'Change redone.'),
  }
}

export type Planner = ReturnType<typeof usePlanner>

/** Metres to the millimetre. Keeps what is typed until it reads as a number. */
function Coordinate({ label, name, value, less, more, disabled, onChange, onStep }: {
  label: string; name: string; value: number; less: string; more: string; disabled: boolean
  onChange: (value: number) => void; onStep: (delta: number) => void
}) {
  const [text, setText] = useState<string>()
  // Another control moved the bookcase, so show its new place.
  useEffect(() => setText(current => current !== undefined && Number(current) === value ? current : undefined), [value])
  return <div className="coordinate">
    <button type="button" className="secondary" aria-label={`${less} 0.10 m`} disabled={disabled} onClick={() => onStep(-step)}><Minus size={16} aria-hidden /></button>
    <label><span>{label}</span>
      <input type="number" inputMode="decimal" step="0.05" aria-label={name} disabled={disabled} value={text ?? String(value)}
        onChange={event => {
          setText(event.target.value)
          onChange(event.target.value.trim() ? Number(event.target.value) : NaN)
        }}
        onBlur={() => { if (Number.isFinite(value)) setText(undefined) }} />
    </label>
    <button type="button" className="secondary" aria-label={`${more} 0.10 m`} disabled={disabled} onClick={() => onStep(step)}><Plus size={16} aria-hidden /></button>
  </div>
}

function transferSummary(plan: BookcaseTransfer) {
  const kept = [
    plan.preserved && `${plan.preserved} keep${plan.preserved === 1 ? 's' : ''} the same position`,
    plan.relocated && `${plan.relocated} move${plan.relocated === 1 ? 's' : ''} to the nearest open space`,
    plan.overflow.length && `${plan.overflow.length} without room become${plan.overflow.length === 1 ? 's' : ''} unshelved`,
  ].filter(Boolean).join(' · ')
  const dropped = [
    plan.droppedLocks.length && `${plan.droppedLocks.length} shelf ${plan.droppedLocks.length === 1 ? 'lock' : 'locks'}`,
    plan.droppedGaps.length && `${plan.droppedGaps.length} reserved ${plan.droppedGaps.length === 1 ? 'gap' : 'gaps'}`,
  ].filter(Boolean).join(' and ')
  return kept + '.' + (dropped ? ` ${capital(dropped)} can’t carry over.` : '')
}

function RemovalChoices({ planner, removal }: { planner: Planner; removal: NonNullable<Planner['removal']> }) {
  const group = useId()
  const { entry, copies, locked, transfers } = removal
  if (!copies.length) return <p>{entry.name} is empty. Removing it changes nothing else.</p>
  return <fieldset className="removal">
    <legend>{entry.name} holds {countBooks(copies.length)}. What should happen to {copies.length === 1 ? 'it' : 'them'}?</legend>
    {locked > 0 && <p>{locked} {locked === 1 ? 'is' : 'are'} locked in place and will leave with the bookcase.</p>}
    {transfers.map(plan => <label key={plan.target.id}>
      <input type="radio" name={group} disabled={planner.busy}
        checked={planner.resolution?.mode === 'transfer' && planner.resolution.targetCaseId === plan.target.id}
        onChange={() => planner.resolve({ mode: 'transfer', targetCaseId: plan.target.id })} />
      <span><strong>Transfer to {plan.target.name}</strong>{transferSummary(plan)}</span>
    </label>)}
    <label>
      <input type="radio" name={group} disabled={planner.busy} checked={planner.resolution?.mode === 'unshelve'}
        onChange={() => planner.resolve({ mode: 'unshelve' })} />
      <span><strong>Unshelve {copies.length === 1 ? 'the book' : `all ${copies.length} books`}</strong>
        Every book, reading history and journal stays in your catalog.</span>
    </label>
    {!transfers.length && <p>To transfer {copies.length === 1 ? 'it' : 'them'} instead, add another bookcase first.</p>}
  </fieldset>
}

const statusIcons = { valid: Check, narrow: AlertTriangle, blocked: Ban }

export function PlannerStatus({ planner }: { planner: Planner }) {
  const { mode, preview, pose, books, notice, error, entry } = planner
  const place = bookcaseLocation(pose)
  const loaded = mode === 'move' && books ? ` ${countBooks(books)} will move with it.` : ''
  let status: BookcasePreview['status'] | undefined = preview.status
  let text: ReactNode
  if (notice) {
    status = 'valid'
    text = notice
  } else if (mode === 'remove') {
    status = undefined
    text = `Removing ${entry.name}. Nothing changes until you confirm.`
  } else if (mode === 'move' && preview.unchanged) {
    status = undefined
    text = `${place} · ${countBooks(books)}. Choose a new place to preview it.`
  } else {
    text = preview.problem ?? (preview.warning
      ? `${preview.warning} You can still confirm.${loaded}`
      : `${place}. Doors and routes stay clear.${loaded}`)
  }
  const Icon = status && statusIcons[status]
  return <>
    <p className="planner-status" aria-live="polite" data-status={status}>
      {Icon && <Icon size={17} aria-hidden />}<span>{text}</span>
    </p>
    {error && <p role="alert">{error}</p>}
  </>
}

export function PlannerControls({ planner, customize }: { planner: Planner; customize?: ReactNode }) {
  const { bookcases, entry, mode, pose, busy, removal, resolution } = planner
  const preset = bookcasePresets.find(p => samePose(p, pose))
  // Turning and nudging keep the whole case in the room, whatever its size.
  const sized = { ...pose, config: mode === 'add' ? undefined : entry?.config }
  const nudge = (axis: 'x' | 'z', delta: number) => {
    const from = Number.isFinite(pose[axis]) ? pose[axis] : 0
    planner.place(keepInRoom({ ...sized, [axis]: from + delta }))
  }
  return <div className="planner">
    <div className="planner-body">
      {bookcases.length > 1 && mode !== 'add' && <label className="planner-case"><span>Bookcase</span>
        <select aria-label="Bookcase" value={entry.id} disabled={busy} onChange={event => planner.choose(event.target.value)}>
          {bookcases.map(b => <option key={b.id} value={b.id}>{b.name} · {bookcaseLocation(b)}</option>)}
        </select>
      </label>}
      <div className="planner-modes" role="group" aria-label="Bookcase change">
        {([['move', 'Move'], ['add', 'Add bookcase'], ['remove', 'Remove']] as const).map(([id, label]) =>
          <button type="button" key={id} className="secondary" aria-pressed={mode === id}
            aria-label={id === 'remove' ? 'Remove bookcase' : id === 'move' ? 'Move bookcase' : undefined}
            disabled={busy || (!entry && id !== 'add')}
            onClick={() => planner.setMode(id)}>{label}</button>)}
      </div>
      {mode === 'remove' ? <RemovalChoices planner={planner} removal={removal!} /> : <div className="planner-pose">
        <label className="planner-place"><span>Place</span>
          <select aria-label="Place" value={preset?.id ?? ''} disabled={busy} onChange={event => {
            const next = bookcasePresets.find(p => p.id === event.target.value)
            if (next) planner.place(next)
          }}>
            {!preset && <option value="">Custom position</option>}
            {bookcasePresets.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <div className="planner-facing">
          <label><span>Facing</span>
            <select aria-label="Facing" value={pose.facing} disabled={busy}
              onChange={event => planner.place(turnBookcase(sized, event.target.value as BookcaseFacing))}>
              {bookcaseFacings.map(facing => <option key={facing} value={facing}>{capital(facing)}</option>)}
            </select>
          </label>
          <button type="button" className="secondary" aria-label="Rotate 90°" title="Rotate 90°" disabled={busy}
            onClick={() => planner.place(turnBookcase(sized,
              bookcaseFacings[(bookcaseFacings.indexOf(pose.facing) + 1) % bookcaseFacings.length]))}>
            <RotateCw size={17} aria-hidden /><span>90°</span>
          </button>
          {mode === 'move' && customize}
        </div>
        <Coordinate label="X (m)" name="X position in metres" value={pose.x} less="Move west" more="Move east" disabled={busy}
          onChange={x => planner.place({ ...pose, x })} onStep={delta => nudge('x', delta)} />
        <Coordinate label="Z (m)" name="Z position in metres" value={pose.z} less="Move north" more="Move south" disabled={busy}
          onChange={z => planner.place({ ...pose, z })} onStep={delta => nudge('z', delta)} />
      </div>}
    </div>
    <div className="planner-foot">
      <PlannerStatus planner={planner} />
      <div className="planner-actions">
        {!planner.edited && (planner.canUndo || planner.canRedo) ? <>
          <button type="button" className="secondary" disabled={busy || !planner.canUndo} onClick={planner.undo}><Undo2 size={16} aria-hidden />Undo</button>
          <button type="button" className="secondary" disabled={busy || !planner.canRedo} onClick={planner.redo}><Redo2 size={16} aria-hidden />Redo</button>
        </> : <button type="button" className="secondary" disabled={busy || !planner.edited} onClick={planner.cancel}>Cancel</button>}
        <button type="button" className={mode === 'remove' ? 'danger' : undefined} disabled={!planner.ready} onClick={planner.confirm}>
          {mode === 'remove' && <Trash2 size={16} aria-hidden />}
          {busy ? 'Saving…' : mode === 'move' ? 'Confirm move' : mode === 'add' ? 'Confirm new bookcase'
            : !removal?.copies.length ? 'Confirm removal'
            : resolution?.mode === 'transfer' ? 'Transfer and remove' : resolution ? 'Unshelve and remove' : 'Confirm removal'}
        </button>
      </div>
    </div>
  </div>
}
