import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ListPlus, Pencil, SlidersHorizontal, Trash2, X } from 'lucide-react'
import {
  addWorkToCollection, createManualCollection, createSmartCollection, deleteCollection,
  removeWorkFromCollection, restoreWorkToSmartCollection, updateCollection,
  type CatalogBook, type CollectionCriteria, type GuestLibrary, type ManualCollection, type ReaderCollection, type SmartCollection,
} from './catalog'
import {
  allWorks, collectFilterOptions, collectionKey, collectionMembers, collectionsForWork,
  describeCriteria, excludedWorks, matchesCriteria, normalizeCriteria, type CollectionStatus,
} from './collections'
import { formatDestination } from './destinations'
import { volumes } from './display'
import { placeName, type DisplayPlacement } from './nook'
import { formats, ReadingError, type Edition } from './reading'
import './collections.css'

type BackTarget = 'list' | 'book'
type View =
  | { kind: 'book'; workId: string }
  | { kind: 'list' }
  | { kind: 'detail'; id: string; back: BackTarget }
  | { kind: 'create-manual'; back: BackTarget; preselectId?: string }
  | { kind: 'edit-manual'; id: string; back: BackTarget }
  | { kind: 'create-smart'; back: BackTarget }
  | { kind: 'edit-smart'; id: string; back: BackTarget }

function copyStatus(book: CatalogBook, library: GuestLibrary) {
  if (!book.completed) return 'Unfinished · Not on a shelf'
  if (book.display?.archived) return 'Archived · Off display'
  const copies = volumes(book)
  const placed = copies
    .map(copy => library.placements.find(p => p.bookId === copy.book.id))
    .filter((p): p is DisplayPlacement => !!p)
  const copyWord = copies.length === 1 ? '1 physical copy' : `${copies.length} physical copies`
  if (!placed.length) return `${copyWord} · Unshelved`
  return `${copyWord} · ${placed.map(copy => placeName(copy, library.bookcases)).join(', ')}`
}

function titleCount(count: number) {
  return count === 1 ? '1 title' : `${count} titles`
}

type SmartDraft = {
  genre: string
  author: string
  series: string
  format: '' | Edition['format']
  minRating: string
  favorite: boolean
  tag: string
  status: '' | CollectionStatus
}

function initialDraft(criteria?: CollectionCriteria): SmartDraft {
  return {
    genre: criteria?.genre ?? '',
    author: criteria?.author ?? '',
    series: criteria?.series ?? '',
    format: criteria?.format ?? '',
    minRating: criteria?.minRating !== undefined ? String(criteria.minRating) : '',
    favorite: criteria?.favorite === true,
    tag: criteria?.tag ?? '',
    status: criteria?.status ?? '',
  }
}

function draftToCriteria(draft: SmartDraft): CollectionCriteria {
  return {
    ...(draft.genre.trim() ? { genre: draft.genre.trim() } : {}),
    ...(draft.author.trim() ? { author: draft.author.trim() } : {}),
    ...(draft.series.trim() ? { series: draft.series.trim() } : {}),
    ...(draft.format ? { format: draft.format } : {}),
    ...(draft.minRating !== '' ? { minRating: Number(draft.minRating) } : {}),
    ...(draft.favorite ? { favorite: true } : {}),
    ...(draft.tag.trim() ? { tag: draft.tag.trim() } : {}),
    ...(draft.status ? { status: draft.status } : {}),
  }
}

function BookCollectionsPanel({
  book,
  library,
  busy,
  onNavigate,
  onToggleManual,
  onExcludeSmart,
  onRestoreSmart,
}: {
  book: CatalogBook
  library: GuestLibrary
  busy: boolean
  onNavigate: (view: View) => void
  onToggleManual: (collection: ManualCollection, included: boolean) => void
  onExcludeSmart: (collection: SmartCollection) => void
  onRestoreSmart: (collection: SmartCollection) => void
}) {
  const collections = library.collections ?? []
  const manual = collections.filter((c): c is ManualCollection => c.kind === 'manual')
  const smart = collections.filter((c): c is SmartCollection => c.kind === 'smart')

  return <>
    <div className="collection-note">
      <p><strong><bdi>{book.title}</bdi></strong> · <bdi>{book.author}</bdi></p>
      <p>{copyStatus(book, library)}. Collections share this book without adding physical copies.</p>
    </div>

    <section className="collection-section" aria-label="Manual collections">
      <div className="collection-section-head">
        <h3>Manual lists</h3>
        <button type="button" className="secondary" disabled={busy}
          onClick={() => onNavigate({ kind: 'create-manual', back: 'book', preselectId: book.id })}>
          <ListPlus size={16} aria-hidden />New manual list
        </button>
      </div>
      {!manual.length ? <p>No manual lists yet. Create one to keep handpicked titles together regardless of edits.</p> :
        manual.map(col => {
          const included = col.workIds.includes(book.id)
          return <article key={col.id} className="collection-card">
            <div>
              <strong><bdi>{col.name}</bdi></strong>
              <div className="collection-meta">
                <span>{titleCount(col.workIds.length)}</span>
                <span className="collection-state" data-state={included ? 'included' : 'unmatched'}>
                  {included ? 'Included' : 'Not in list'}
                </span>
              </div>
            </div>
            <div className="collection-actions">
              <button type="button" className={included ? 'secondary' : undefined} disabled={busy}
                aria-label={included ? `Remove ${book.title} from ${col.name}` : `Add ${book.title} to ${col.name}`}
                onClick={() => onToggleManual(col, included)}>
                {included ? 'Remove' : 'Add'}
              </button>
              <button type="button" className="secondary" disabled={busy}
                aria-label={`Open ${col.name}`}
                onClick={() => onNavigate({ kind: 'detail', id: col.id, back: 'book' })}>
                Open
              </button>
            </div>
          </article>
        })}
    </section>

    <section className="collection-section" aria-label="Saved filters">
      <div className="collection-section-head">
        <h3>Saved filters</h3>
        <button type="button" className="secondary" disabled={busy}
          onClick={() => onNavigate({ kind: 'create-smart', back: 'book' })}>
          <SlidersHorizontal size={16} aria-hidden />New saved filter
        </button>
      </div>
      {!smart.length ? <p>No saved filters yet. Create one to track titles by genre, rating, format, or tags.</p> :
        smart.map(col => {
          const matched = matchesCriteria(book, col.criteria)
          const excluded = !!col.excludedWorkIds?.includes(book.id)
          const included = matched && !excluded
          const state = excluded ? 'excluded' : included ? 'included' : 'unmatched'
          const label = excluded ? 'Excluded' : included ? 'Included' : 'Not matched'
          return <article key={col.id} className="collection-card">
            <div>
              <strong><bdi>{col.name}</bdi></strong>
              <p><bdi>{describeCriteria(col.criteria)}</bdi></p>
              <div className="collection-meta">
                <span className="collection-state" data-state={state}>{label}</span>
              </div>
            </div>
            <div className="collection-actions">
              {included && <button type="button" className="secondary" disabled={busy}
                aria-label={`Remove ${book.title} from ${col.name}`}
                onClick={() => onExcludeSmart(col)}>
                Remove from filter
              </button>}
              {excluded && <button type="button" className="secondary" disabled={busy}
                aria-label={`Include ${book.title} in ${col.name}`}
                onClick={() => onRestoreSmart(col)}>
                Include again
              </button>}
              <button type="button" className="secondary" disabled={busy}
                aria-label={`Open ${col.name}`}
                onClick={() => onNavigate({ kind: 'detail', id: col.id, back: 'book' })}>
                Open
              </button>
            </div>
          </article>
        })}
    </section>

    <div className="collection-footer-link">
      <button type="button" className="secondary" disabled={busy}
        onClick={() => onNavigate({ kind: 'list' })}>
        Manage all collections
      </button>
    </div>
  </>
}

function CollectionsListPanel({
  library,
  workBook,
  busy,
  onNavigate,
}: {
  library: GuestLibrary
  workBook?: CatalogBook
  busy: boolean
  onNavigate: (view: View) => void
}) {
  const collections = library.collections ?? []
  return <>
    {workBook && <div className="collection-nav">
      <button type="button" className="secondary" disabled={busy}
        onClick={() => onNavigate({ kind: 'book', workId: workBook.id })}>
        <ArrowLeft size={16} aria-hidden />Back to <bdi>{workBook.title}</bdi>
      </button>
    </div>}
    <div className="collection-bar">
      <button type="button" disabled={busy}
        onClick={() => onNavigate({ kind: 'create-manual', back: 'list', preselectId: workBook?.id })}>
        <ListPlus size={18} aria-hidden />New manual collection
      </button>
      <button type="button" className="secondary" disabled={busy}
        onClick={() => onNavigate({ kind: 'create-smart', back: 'list' })}>
        <SlidersHorizontal size={18} aria-hidden />New saved filter
      </button>
    </div>
    {!collections.length ? <div className="collection-note">
      <strong>No collections yet.</strong>
      <p>Create a manual list for handpicked titles, or a saved filter that updates automatically as eligibility changes. Titles can belong to several collections without creating extra physical copies.</p>
    </div> : collections.map(col => {
      const members = collectionMembers(col, library)
      const excludedCount = col.kind === 'smart' ? (col.excludedWorkIds?.length ?? 0) : 0
      const assignment = library.placementRules?.assignments?.find(entry => entry.collectionId === col.id)
      return <article key={col.id} className="collection-card">
        <div>
          <h3><bdi>{col.name}</bdi></h3>
          {col.kind === 'smart' && <p><bdi>{describeCriteria(col.criteria)}</bdi></p>}
          <div className="collection-meta">
            <span className="collection-kind" data-kind={col.kind}>
              {col.kind === 'manual' ? 'Manual list' : 'Saved filter'}
            </span>
            <span>{titleCount(members.length)}</span>
            {excludedCount > 0 && <span>{excludedCount} excluded</span>}
            {assignment && (
              <span className="collection-dest-pill">
                Destination: {formatDestination(assignment.target)} · Priority {assignment.priority}
              </span>
            )}
          </div>
        </div>
        <div className="collection-actions">
          <button type="button" className="secondary" disabled={busy}
            aria-label={`Open ${col.name}`}
            onClick={() => onNavigate({ kind: 'detail', id: col.id, back: 'list' })}>
            Open
          </button>
        </div>
      </article>
    })}
  </>
}

function CollectionDetailPanel({
  collection,
  library,
  back,
  hasWorkBook,
  busy,
  confirmDelete,
  onConfirmDelete,
  onDelete,
  onBack,
  onNavigate,
  onAddWork,
  onRemoveWork,
  onRestoreWork,
}: {
  collection: ReaderCollection
  library: GuestLibrary
  back: BackTarget
  hasWorkBook: boolean
  busy: boolean
  confirmDelete: boolean
  onConfirmDelete: (value: boolean) => void
  onDelete: () => void
  onBack: () => void
  onNavigate: (view: View) => void
  onAddWork: (workId: string) => void
  onRemoveWork: (workId: string) => void
  onRestoreWork: (workId: string) => void
}) {
  const works = allWorks(library)
  const members = collectionMembers(collection, library)
  const memberIds = new Set(members.map(b => b.id))
  const available = collection.kind === 'manual' ? works.filter(b => !memberIds.has(b.id)) : []
  const excluded = collection.kind === 'smart' ? excludedWorks(collection, library) : []
  const assignment = library.placementRules?.assignments?.find(entry => entry.collectionId === collection.id)

  return <>
    <div className="collection-nav">
      <button type="button" className="secondary" disabled={busy} onClick={onBack}>
        <ArrowLeft size={16} aria-hidden />{back === 'book' && hasWorkBook ? 'Back to book' : 'Back to collections'}
      </button>
      <button type="button" className="secondary" disabled={busy}
        aria-label={`Edit ${collection.name}`}
        onClick={() => onNavigate({
          kind: collection.kind === 'manual' ? 'edit-manual' : 'edit-smart',
          id: collection.id,
          back,
        })}>
        <Pencil size={16} aria-hidden />Edit
      </button>
      <button type="button" className="secondary" disabled={busy}
        aria-label={`Delete ${collection.name}`}
        onClick={() => onConfirmDelete(true)}>
        <Trash2 size={16} aria-hidden />Delete
      </button>
    </div>

    <div className="collection-note">
      <div className="collection-meta">
        <span className="collection-kind" data-kind={collection.kind}>
          {collection.kind === 'manual' ? 'Manual list' : 'Saved filter'}
        </span>
        <span>{titleCount(members.length)}</span>
        {assignment && (
          <span className="collection-dest-pill">
            Destination: {formatDestination(assignment.target)} · Priority {assignment.priority}
          </span>
        )}
      </div>
      {collection.kind === 'smart'
        ? <p><strong>Rules:</strong> <bdi>{describeCriteria(collection.criteria)}</bdi>. Changes to eligibility update this filter automatically.</p>
        : <p>Handpicked membership stays intact when genres, ratings, or tags change.</p>}
    </div>

    {confirmDelete && <div className="collection-delete-box" role="region" aria-label="Confirm delete collection">
      <p>Delete “<bdi>{collection.name}</bdi>”? Other collections, reading history, and physical copies stay intact.</p>
      <div className="history-actions">
        <button type="button" className="secondary" disabled={busy} onClick={() => onConfirmDelete(false)}>Cancel</button>
        <button type="button" disabled={busy} onClick={onDelete}>Confirm delete</button>
      </div>
    </div>}

    <section className="collection-section" aria-label="Titles in this collection">
      <div className="collection-section-head">
        <h3>Titles in this collection ({members.length})</h3>
      </div>
      <p>Membership never creates extra physical copies.</p>
      {!members.length ? <p>{collection.kind === 'smart'
        ? 'No books currently match this filter.'
        : 'No titles in this collection yet.'}</p> :
        members.map(member => {
          const others = collectionsForWork(library, member.id).filter(c => c.id !== collection.id)
          return <article key={member.id} className="collection-member">
            <div>
              <strong><bdi>{member.title}</bdi></strong>
              <p><bdi>{member.author}</bdi> · {copyStatus(member, library)}</p>
              {others.length > 0 && (
                <p className="collection-overlap">Also in: <bdi>{others.map(c => c.name).join(', ')}</bdi></p>
              )}
            </div>
            <div className="collection-actions">
              <button type="button" className="secondary danger-action" disabled={busy}
                aria-label={`Remove ${member.title} from ${collection.name}`}
                onClick={() => onRemoveWork(member.id)}>
                {collection.kind === 'smart' ? 'Remove from filter' : 'Remove'}
              </button>
            </div>
          </article>
        })}
    </section>

    {collection.kind === 'manual' && available.length > 0 && (
      <section className="collection-section" aria-label="Add titles">
        <div className="collection-section-head">
          <h3>Add titles</h3>
        </div>
        {available.map(book => (
          <article key={book.id} className="collection-member">
            <div>
              <strong><bdi>{book.title}</bdi></strong>
              <p><bdi>{book.author}</bdi> · {copyStatus(book, library)}</p>
            </div>
            <div className="collection-actions">
              <button type="button" className="secondary" disabled={busy}
                aria-label={`Add ${book.title} to ${collection.name}`}
                onClick={() => onAddWork(book.id)}>
                Add
              </button>
            </div>
          </article>
        ))}
      </section>
    )}

    {collection.kind === 'smart' && excluded.length > 0 && (
      <section className="collection-section" aria-label="Excluded titles">
        <div className="collection-section-head">
          <h3>Excluded from this filter ({excluded.length})</h3>
        </div>
        <p>Excluded titles stay out of this filter until you include them again.</p>
        {excluded.map(book => (
          <article key={book.id} className="collection-member">
            <div>
              <strong><bdi>{book.title}</bdi></strong>
              <p><bdi>{book.author}</bdi> · {matchesCriteria(book, collection.criteria)
                ? 'Matches filter rules'
                : 'Does not currently match filter'}</p>
            </div>
            <div className="collection-actions">
              <button type="button" className="secondary" disabled={busy}
                aria-label={`Include ${book.title} in ${collection.name}`}
                onClick={() => onRestoreWork(book.id)}>
                Include again
              </button>
            </div>
          </article>
        ))}
      </section>
    )}
  </>
}

function ManualCollectionForm({
  existing,
  works,
  preselectId,
  busy,
  onCancel,
  onSubmit,
}: {
  existing?: ManualCollection
  works: CatalogBook[]
  preselectId?: string
  busy: boolean
  onCancel: () => void
  onSubmit: (name: string, workIds: string[]) => void
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [selected, setSelected] = useState<string[]>(() => (existing ? [] : preselectId ? [preselectId] : []))

  function toggle(id: string) {
    setSelected(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]))
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSubmit(name, selected)
  }

  return <form onSubmit={submit}>
    <label htmlFor="collection-name">Collection name</label>
    <input id="collection-name" name="name" dir="auto" required readOnly={busy}
      value={name} onChange={event => setName(event.target.value)} placeholder="e.g., Winter Reads" />

    {!existing && works.length > 0 && (
      <fieldset className="collection-picks">
        <legend>Include titles (optional)</legend>
        {works.map(book => (
          <label key={book.id} className="collection-pick">
            <input type="checkbox" checked={selected.includes(book.id)} disabled={busy}
              onChange={() => toggle(book.id)} />
            <span>
              <strong><bdi>{book.title}</bdi></strong>
              <small><bdi>{book.author}</bdi></small>
            </span>
          </label>
        ))}
      </fieldset>
    )}

    <div className="history-actions">
      <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      <button disabled={busy}>{existing ? 'Save changes' : 'Create manual collection'}</button>
    </div>
  </form>
}

function SmartCollectionForm({
  existing,
  library,
  busy,
  onCancel,
  onSubmit,
}: {
  existing?: SmartCollection
  library: GuestLibrary
  busy: boolean
  onCancel: () => void
  onSubmit: (name: string, criteria: CollectionCriteria) => void
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [draft, setDraft] = useState<SmartDraft>(() => initialDraft(existing?.criteria))
  const options = useMemo(() => collectFilterOptions(library), [library])
  const works = useMemo(() => allWorks(library), [library])

  const preview = useMemo(() => {
    try {
      const normalized = normalizeCriteria(draftToCriteria(draft))
      const excluded = new Set(existing?.excludedWorkIds)
      const matches = works.filter(book => matchesCriteria(book, normalized) && !excluded.has(book.id))
      return { valid: true as const, matches }
    } catch (error) {
      return { valid: false as const, message: error instanceof ReadingError ? error.message : 'Invalid filter rules.' }
    }
  }, [draft, works, existing?.excludedWorkIds])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSubmit(name, draftToCriteria(draft))
  }

  return <form onSubmit={submit}>
    <label htmlFor="collection-name">Collection name</label>
    <input id="collection-name" name="name" dir="auto" required readOnly={busy}
      value={name} onChange={event => setName(event.target.value)} placeholder="e.g., Top Fantasy" />

    <div className="filter-grid">
      <label>Genre
        <input dir="auto" list="collection-genres" readOnly={busy} value={draft.genre}
          onChange={event => setDraft(d => ({ ...d, genre: event.target.value }))} placeholder="Any genre" />
      </label>
      <label>Minimum overall rating
        <select disabled={busy} value={draft.minRating}
          onChange={event => setDraft(d => ({ ...d, minRating: event.target.value }))}>
          <option value="">Any rating</option>
          {Array.from({ length: 21 }, (_, i) => i / 4).map(value => (
            <option key={value} value={String(value)}>
              {value === 5 ? '5 stars' : `${value} ${value === 1 ? 'star' : 'stars'} or higher`}
            </option>
          ))}
        </select>
      </label>
      <label>Format
        <select disabled={busy} value={draft.format}
          onChange={event => setDraft(d => ({ ...d, format: event.target.value as SmartDraft['format'] }))}>
          <option value="">Any format</option>
          {formats.map(format => <option key={format} value={format}>{format}</option>)}
        </select>
      </label>
      <label>Author
        <input dir="auto" list="collection-authors" readOnly={busy} value={draft.author}
          onChange={event => setDraft(d => ({ ...d, author: event.target.value }))} placeholder="Any author" />
      </label>
      <label>Series
        <input dir="auto" list="collection-series" readOnly={busy} value={draft.series}
          onChange={event => setDraft(d => ({ ...d, series: event.target.value }))} placeholder="Any series" />
      </label>
      <label>Journal tag
        <input dir="auto" list="collection-tags" readOnly={busy} value={draft.tag}
          onChange={event => setDraft(d => ({ ...d, tag: event.target.value }))} placeholder="Any personal tag" />
      </label>
      <label>Reading status
        <select disabled={busy} value={draft.status}
          onChange={event => setDraft(d => ({ ...d, status: event.target.value as SmartDraft['status'] }))}>
          <option value="">Any status</option>
          <option value="completed">Completed books</option>
          <option value="unfinished">Unfinished books</option>
        </select>
      </label>
      <label className="collection-check">
        <input type="checkbox" checked={draft.favorite} disabled={busy}
          onChange={event => setDraft(d => ({ ...d, favorite: event.target.checked }))} />
        Favorites only
      </label>
    </div>

    <datalist id="collection-genres">{options.genres.map(v => <option key={v} value={v} />)}</datalist>
    <datalist id="collection-authors">{options.authors.map(v => <option key={v} value={v} />)}</datalist>
    <datalist id="collection-series">{options.series.map(v => <option key={v} value={v} />)}</datalist>
    <datalist id="collection-tags">{options.tags.map(v => <option key={v} value={v} />)}</datalist>

    <div className="filter-preview" aria-live="polite">
      {!preview.valid ? (
        <p>{preview.message}</p>
      ) : preview.matches.length === 0 ? (
        <strong>No titles match these rules yet.</strong>
      ) : (
        <>
          <strong>Currently matches {titleCount(preview.matches.length)}</strong>
          <p>
            <bdi>{preview.matches.slice(0, 5).map(book => book.title).join(', ')}</bdi>
            {preview.matches.length > 5 ? ` and ${preview.matches.length - 5} more` : ''}
          </p>
        </>
      )}
    </div>

    <div className="history-actions">
      <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button>
      <button disabled={busy}>{existing ? 'Save filter' : 'Create saved filter'}</button>
    </div>
  </form>
}

export function CollectionsDialog({
  library,
  workId,
  onSaved,
  exit,
}: {
  library: GuestLibrary
  workId?: string
  onSaved: (library: GuestLibrary) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const works = allWorks(library)
  const workBook = workId ? works.find(book => book.id === workId) : undefined
  const [view, setView] = useState<View>(() => (workBook ? { kind: 'book', workId: workBook.id } : { kind: 'list' }))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const activeId = 'id' in view ? view.id : undefined
  const activeCollection = activeId ? library.collections?.find(c => c.id === activeId) : undefined
  const resolvedView: View = activeId && !activeCollection
    ? (workBook ? { kind: 'book', workId: workBook.id } : { kind: 'list' })
    : view

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    dialog.current!.scrollTop = 0
  }, [resolvedView.kind, activeId, confirmDelete, error])

  function navigate(next: View) {
    setError('')
    setNotice('')
    setConfirmDelete(false)
    setView(next)
  }

  function backOut() {
    if (busy) return
    if (confirmDelete) {
      setConfirmDelete(false)
      setError('')
      return
    }
    if (resolvedView.kind === 'create-manual' || resolvedView.kind === 'create-smart') {
      navigate(resolvedView.back === 'book' && workBook ? { kind: 'book', workId: workBook.id } : { kind: 'list' })
    } else if (resolvedView.kind === 'edit-manual' || resolvedView.kind === 'edit-smart') {
      navigate({ kind: 'detail', id: resolvedView.id, back: resolvedView.back })
    } else if (resolvedView.kind === 'detail') {
      navigate(resolvedView.back === 'book' && workBook ? { kind: 'book', workId: workBook.id } : { kind: 'list' })
    } else if (resolvedView.kind === 'list' && workBook) {
      navigate({ kind: 'book', workId: workBook.id })
    } else {
      exit()
    }
  }

  async function run(action: () => Promise<GuestLibrary>, message: string, next?: (saved: GuestLibrary) => View) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await action()
      onSaved(saved)
      setConfirmDelete(false)
      if (next) setView(next(saved))
      setNotice(message)
    } catch (cause) {
      setError(cause instanceof ReadingError
        ? cause.message
        : 'Collection change not saved. Free up space and try again.')
    } finally {
      setBusy(false)
    }
  }

  const titleText = resolvedView.kind === 'book' && workBook
    ? `Collections · ${workBook.title}`
    : resolvedView.kind === 'detail' && activeCollection
      ? activeCollection.name
      : resolvedView.kind === 'create-manual'
        ? 'New manual collection'
        : resolvedView.kind === 'edit-manual'
          ? 'Edit manual collection'
          : resolvedView.kind === 'create-smart'
            ? 'New saved filter'
            : resolvedView.kind === 'edit-smart'
              ? 'Edit saved filter'
              : 'Collections'

  return <dialog ref={dialog} className="history collections-dialog" aria-labelledby="collections-title"
    onCancel={event => { event.preventDefault(); backOut() }}>
    <button className="dismiss" aria-label="Close collections" onClick={exit} disabled={busy}><X size={20} /></button>
    <h2 id="collections-title" ref={heading} tabIndex={-1}><bdi>{titleText}</bdi></h2>
    {error && <p role="alert">{error}</p>}
    {!error && notice && <p role="status">{notice}</p>}

    {resolvedView.kind === 'book' && workBook && (
      <BookCollectionsPanel
        book={workBook}
        library={library}
        busy={busy}
        onNavigate={navigate}
        onToggleManual={(col, included) => void run(
          () => (included ? removeWorkFromCollection(col.id, workBook.id) : addWorkToCollection(col.id, workBook.id)),
          included ? `Removed “${workBook.title}” from “${col.name}”.` : `Added “${workBook.title}” to “${col.name}”.`,
        )}
        onExcludeSmart={col => void run(
          () => removeWorkFromCollection(col.id, workBook.id),
          `Excluded “${workBook.title}” from “${col.name}”.`,
        )}
        onRestoreSmart={col => void run(
          () => restoreWorkToSmartCollection(col.id, workBook.id),
          `Included “${workBook.title}” in “${col.name}” again.`,
        )}
      />
    )}

    {resolvedView.kind === 'list' && (
      <CollectionsListPanel library={library} workBook={workBook} busy={busy} onNavigate={navigate} />
    )}

    {resolvedView.kind === 'detail' && activeCollection && (
      <CollectionDetailPanel
        collection={activeCollection}
        library={library}
        back={resolvedView.back}
        hasWorkBook={!!workBook}
        busy={busy}
        confirmDelete={confirmDelete}
        onConfirmDelete={value => { setError(''); setConfirmDelete(value) }}
        onDelete={() => void run(
          () => deleteCollection(activeCollection.id),
          `Deleted “${activeCollection.name}”.`,
          () => (resolvedView.back === 'book' && workBook ? { kind: 'book', workId: workBook.id } : { kind: 'list' }),
        )}
        onBack={backOut}
        onNavigate={navigate}
        onAddWork={id => {
          const added = works.find(w => w.id === id)
          void run(
            () => addWorkToCollection(activeCollection.id, id),
            added ? `Added “${added.title}” to “${activeCollection.name}”.` : 'Added title.',
          )
        }}
        onRemoveWork={id => {
          const removed = works.find(w => w.id === id)
          void run(
            () => removeWorkFromCollection(activeCollection.id, id),
            removed
              ? (activeCollection.kind === 'smart'
                ? `Excluded “${removed.title}” from “${activeCollection.name}”.`
                : `Removed “${removed.title}” from “${activeCollection.name}”.`)
              : 'Removed title.',
          )
        }}
        onRestoreWork={id => {
          const restored = works.find(w => w.id === id)
          void run(
            () => restoreWorkToSmartCollection(activeCollection.id, id),
            restored ? `Included “${restored.title}” in “${activeCollection.name}” again.` : 'Included title again.',
          )
        }}
      />
    )}

    {resolvedView.kind === 'create-manual' && (
      <ManualCollectionForm
        works={works}
        preselectId={resolvedView.preselectId}
        busy={busy}
        onCancel={backOut}
        onSubmit={(name, workIds) => void run(
          () => createManualCollection(name, workIds),
          `Created manual collection “${name.trim()}”.`,
          saved => {
            if (resolvedView.back === 'book' && workBook) return { kind: 'book', workId: workBook.id }
            const created = saved.collections?.find(c => collectionKey(c.name) === collectionKey(name))
            return created ? { kind: 'detail', id: created.id, back: 'list' } : { kind: 'list' }
          },
        )}
      />
    )}

    {resolvedView.kind === 'edit-manual' && activeCollection?.kind === 'manual' && (
      <ManualCollectionForm
        existing={activeCollection}
        works={works}
        busy={busy}
        onCancel={backOut}
        onSubmit={name => void run(
          () => updateCollection(activeCollection.id, { name }),
          `Updated “${name.trim()}”.`,
          () => ({ kind: 'detail', id: activeCollection.id, back: resolvedView.back }),
        )}
      />
    )}

    {resolvedView.kind === 'create-smart' && (
      <SmartCollectionForm
        library={library}
        busy={busy}
        onCancel={backOut}
        onSubmit={(name, criteria) => void run(
          () => createSmartCollection(name, criteria),
          `Created saved filter “${name.trim()}”.`,
          saved => {
            if (resolvedView.back === 'book' && workBook) return { kind: 'book', workId: workBook.id }
            const created = saved.collections?.find(c => collectionKey(c.name) === collectionKey(name))
            return created ? { kind: 'detail', id: created.id, back: 'list' } : { kind: 'list' }
          },
        )}
      />
    )}

    {resolvedView.kind === 'edit-smart' && activeCollection?.kind === 'smart' && (
      <SmartCollectionForm
        existing={activeCollection}
        library={library}
        busy={busy}
        onCancel={backOut}
        onSubmit={(name, criteria) => void run(
          () => updateCollection(activeCollection.id, { name, criteria }),
          `Updated saved filter “${name.trim()}”.`,
          () => ({ kind: 'detail', id: activeCollection.id, back: resolvedView.back }),
        )}
      />
    )}
  </dialog>
}
