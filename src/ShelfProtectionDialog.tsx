import { useLayoutEffect, useRef, useState } from 'react'
import { Lock, LockOpen, Minimize2, X } from 'lucide-react'
import {
  releaseGap, reserveGap, setBookLocked, setShelfLocked,
  type GuestLibrary, type ShelfHistory,
} from './catalog'
import {
  caseView, gapLabel, hasOpenQuickSlot, isShelfLocked, locationName, PlacementConflict,
  planReservedGap, previewCompact, shelfGaps, shelfRow, shelves, shelfWidth,
  type DisplayPlacement, type ShelfProtection,
} from './nook'
import { ReservedGaps, Spines } from './ShelfEditor'

function firstOpenOffset(
  placements: DisplayPlacement[],
  protection: ShelfProtection | undefined,
  shelf: number,
  width = 30,
): number {
  const quick = shelves[shelf - 1].find(pos => hasOpenQuickSlot(placements, protection, pos))
  if (quick) return quick.offset
  for (let offset = 0; offset <= shelfWidth - width; offset++) {
    try {
      planReservedGap(placements, protection, { shelf, offset, width }, 'probe')
      return offset
    } catch {
      // Keep scanning for the first valid gap start.
    }
  }
  return 0
}

export function ShelfProtectionDialog({
  library,
  caseId,
  history,
  onSaved,
  exit,
}: {
  /** One bookcase's view of the library. */
  library: GuestLibrary
  caseId: string
  history: ShelfHistory
  onSaved: (library: GuestLibrary, notice?: string) => void
  exit: () => void
}) {
  const { books, placements, protection } = library
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [shelf, setShelf] = useState(1)
  const [compacting, setCompacting] = useState(false)
  const [gapOffset, setGapOffset] = useState(() => String(firstOpenOffset(placements, protection, 1)))
  const [gapWidth, setGapWidth] = useState('30')
  const [gapLabelInput, setGapLabelInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])

  useLayoutEffect(() => {
    dialog.current!.scrollTop = 0
  }, [shelf, compacting, error])

  const row = shelfRow(placements, shelf)
  const gaps = shelfGaps(protection, shelf)
  const shelfLocked = isShelfLocked(protection, shelf)
  const compacted = !shelfLocked ? previewCompact(placements, shelf, protection) : row
  const compactShifts = row.flatMap(copy => {
    const next = compacted.find(p => p.copyId === copy.copyId)
    if (!next || next.offset === copy.offset) return []
    const book = books.find(b => b.id === copy.bookId)!
    return [{ copyId: copy.copyId, bookId: copy.bookId, title: book.title, from: copy.offset, to: next.offset }]
  })
  const movedIds = new Set(compactShifts.map(s => s.bookId))

  let gapProblem = ''
  if (!shelfLocked) {
    try {
      planReservedGap(placements, protection, {
        shelf,
        offset: gapOffset ? Number(gapOffset) : NaN,
        width: gapWidth ? Number(gapWidth) : NaN,
        label: gapLabelInput,
      }, 'preview')
    } catch (cause) {
      if (!(cause instanceof PlacementConflict)) throw cause
      gapProblem = cause.message
    }
  }

  function selectShelf(next: number) {
    setShelf(next)
    setCompacting(false)
    setError('')
    setNotice('')
    setGapOffset(String(firstOpenOffset(placements, protection, next, Number(gapWidth) || 30)))
  }

  async function run(action: () => Promise<GuestLibrary>, message: string, undoNote?: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await action()
      setCompacting(false)
      setNotice(message)
      const view = caseView(saved, caseId)
      setGapOffset(String(firstOpenOffset(view.placements, view.protection, shelf, Number(gapWidth) || 30)))
      onSaved(saved, undoNote)
    } catch (cause) {
      setError(cause instanceof PlacementConflict
        ? cause.message
        : 'Protection change not saved. Free up device space and try again.')
    } finally {
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="history shelf-protection" aria-labelledby="protection-title"
    onCancel={event => {
      event.preventDefault()
      if (busy) return
      if (compacting) {
        setCompacting(false)
        setError('')
      } else exit()
    }}>
    <button className="dismiss" aria-label="Close shelf protection" onClick={exit} disabled={busy}>
      <X size={20} />
    </button>
    <h2 id="protection-title" ref={heading} tabIndex={-1}>Protect &amp; compact shelves</h2>
    <p className="work">Lock shelves or individual books, reserve gaps, and compact unlocked space.</p>

    <div className="shelf-tabs" role="group" aria-label="Choose shelf">
      {shelves.map(([pos]) => {
        const locked = isShelfLocked(protection, pos.shelf)
        return <button type="button" key={pos.shelf}
          className={shelf === pos.shelf ? undefined : 'secondary'}
          aria-pressed={shelf === pos.shelf}
          disabled={busy}
          onClick={() => selectShelf(pos.shelf)}>
          {locked && <Lock size={14} aria-hidden />}
          Shelf {pos.shelf}{locked ? ' · Locked' : ''}
        </button>
      })}
    </div>

    {error && <p role="alert">{error}</p>}
    {!error && notice && <p role="status">{notice}</p>}

    <div className="editor-row">
      <strong>
        Shelf {shelf}{shelfLocked ? ' · Locked' : ''} · {compacting ? 'Compaction preview' : 'Saved positions'}
      </strong>
      <div className="shelf" role="group" aria-label={`Shelf ${shelf} protection view`} data-locked={shelfLocked || undefined}>
        <Spines books={books} placements={compacting ? compacted : row} highlights={compacting ? movedIds : undefined} />
        <ReservedGaps gaps={gaps} />
      </div>
    </div>

    <div className="protection-bar">
      <button type="button" className={shelfLocked ? undefined : 'secondary'} disabled={busy}
        onClick={() => run(
          () => setShelfLocked(shelf, !shelfLocked),
          shelfLocked ? `Shelf ${shelf} unlocked.` : `Shelf ${shelf} locked.`,
        )}>
        {shelfLocked ? <LockOpen size={17} aria-hidden /> : <Lock size={17} aria-hidden />}
        {shelfLocked ? `Unlock Shelf ${shelf}` : `Lock Shelf ${shelf}`}
      </button>
      {!compacting && (
        <button type="button" className="secondary" disabled={busy || shelfLocked || !compactShifts.length}
          onClick={() => {
            setError('')
            setNotice('')
            setCompacting(true)
          }}>
          <Minimize2 size={17} aria-hidden />Preview compaction
        </button>
      )}
    </div>

    {shelfLocked && (
      <p className="protection-note">Unlock Shelf {shelf} to compact books, change book locks, or edit reserved gaps.</p>
    )}
    {!shelfLocked && !compactShifts.length && row.length > 0 && (
      <p className="protection-note">Shelf {shelf} is already compact around any protected positions.</p>
    )}

    {compacting && (
      <div className="change-summary" aria-live="polite" aria-atomic="true">
        <strong>Compacting Shelf {shelf} closes open gaps without moving protected positions.</strong>
        {compactShifts.map(shift => (
          <p key={shift.copyId}>“<bdi>{shift.title}</bdi>” moves from {shift.from} to {shift.to} mm.</p>
        ))}
        {(row.some(p => p.locked) || gaps.length > 0) && (
          <p>Locked books and reserved space stay in place.</p>
        )}
        <div className="history-actions">
          <button type="button" className="secondary" disabled={busy} onClick={() => setCompacting(false)}>
            Cancel preview
          </button>
          <button type="button" disabled={busy}
            onClick={() => run(
              () => history.compact(placements, shelf, protection),
              `Compacted Shelf ${shelf}. Use Undo in Reading Nook to revert.`,
              `Compacted Shelf ${shelf}.`,
            )}>
            {busy ? 'Saving…' : 'Confirm compaction'}
          </button>
        </div>
      </div>
    )}

    <section className="protection-section" aria-label={`Books on Shelf ${shelf}`}>
      <h3>Books on Shelf {shelf}</h3>
      {!row.length ? <p>No books on Shelf {shelf} yet.</p> : row.map(copy => {
        const book = books.find(b => b.id === copy.bookId)!
        return <article key={copy.copyId}>
          <div>
            <h4><bdi>{book.title}</bdi></h4>
            <p>{locationName(copy)}{copy.locked ? ' · Locked' : ''}</p>
          </div>
          <button type="button" className={copy.locked ? undefined : 'secondary'} disabled={busy || shelfLocked}
            aria-label={`${copy.locked ? 'Unlock' : 'Lock'} ${book.title}`}
            onClick={() => run(
              () => setBookLocked(copy.bookId, !copy.locked),
              copy.locked ? `Unlocked “${book.title}”.` : `Locked “${book.title}”.`,
            )}>
            {copy.locked ? 'Unlock book' : 'Lock book'}
          </button>
        </article>
      })}
    </section>

    <section className="protection-section" aria-label={`Reserved gaps on Shelf ${shelf}`}>
      <h3>Reserved gaps</h3>
      {gaps.length > 0 ? gaps.map(gap => (
        <article key={gap.id}>
          <div>
            <h4>{gapLabel(gap)} · {gap.width} mm</h4>
            {gap.label && <p><bdi>{gap.label}</bdi></p>}
          </div>
          <button type="button" className="secondary" disabled={busy || shelfLocked}
            aria-label={`Release gap at ${gapLabel(gap)}`}
            onClick={() => run(
              () => releaseGap(gap.id),
              `Released reserved gap at ${gapLabel(gap)}.`,
            )}>
            Release gap
          </button>
        </article>
      )) : <p>No reserved gaps on Shelf {shelf}.</p>}

      {!shelfLocked && (
        <form className="gap-form" onSubmit={event => {
          event.preventDefault()
          void run(
            async () => {
              const saved = await reserveGap({
                shelf,
                offset: Number(gapOffset),
                width: Number(gapWidth),
                label: gapLabelInput,
              })
              setGapLabelInput('')
              return saved
            },
            'Reserved shelf gap.',
          )
        }}>
          <div className="named">
            <label>From left (mm)
              <input type="number" inputMode="numeric" min={0} max={shelfWidth - 1}
                disabled={busy} value={gapOffset} onChange={e => setGapOffset(e.target.value)} />
            </label>
            <label>Width (mm)
              <input type="number" inputMode="numeric" min={1} max={shelfWidth}
                disabled={busy} value={gapWidth} onChange={e => setGapWidth(e.target.value)} />
            </label>
          </div>
          <label>Earmark (optional)
            <input dir="auto" placeholder="Next volume in series"
              disabled={busy} value={gapLabelInput} onChange={e => setGapLabelInput(e.target.value)} />
          </label>
          {gapProblem && <p className="gap-hint" role="status">{gapProblem}</p>}
          <button disabled={busy || !!gapProblem}>Reserve gap</button>
        </form>
      )}
    </section>
  </dialog>
}