import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Heart, LockKeyhole, Printer, Sparkles, X } from 'lucide-react'
import type { GuestLibrary } from './catalog'
import { JournalText } from './JournalText'
import { BookEmblem } from './MilestonePanel'
import type { MemoryPhoto } from './photo'
import { dateLabel } from './reading'
import {
  annualCandidates, buildRetrospective, defaultSelection, formatContribution,
  retrospectiveYears, type RetrospectiveBook, type RetrospectivePreviewData,
  type RetrospectiveSelection,
} from './retrospective'
import './retrospective.css'

function snippet(text: string) {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > 110 ? clean.slice(0, 107) + '…' : clean
}

function entryKindLabel(memory: RetrospectivePreviewData['memories'][number] | ReturnType<typeof annualCandidates>['memories'][number]) {
  if (memory.entry.passage) return 'Quotation'
  return memory.entry.writing ?? 'Note'
}

function RetrospectivePhoto({ photo }: { photo: MemoryPhoto }) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    const source = URL.createObjectURL(photo.original)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [photo.original])
  return <figure className="retrospective-photo">
    {url && <img src={url} alt={photo.caption} />}
    <figcaption dir="auto">{photo.caption}</figcaption>
  </figure>
}

function PreviewBookCard({ item, includeRatings, favorite }: {
  item: RetrospectiveBook
  includeRatings: boolean
  favorite?: boolean
}) {
  const { book, reads, creditedTitles, overallRating, archived } = item
  const omnibus = book.display?.omnibus
  return <li className={favorite ? 'retrospective-book favorite' : 'retrospective-book'}>
    <div className="retrospective-book-head">
      <div>
        <h4><bdi>{book.title}</bdi></h4>
        <p className="retrospective-author"><bdi>{book.author}</bdi></p>
      </div>
      <div className="retrospective-badges">
        {favorite && <span className="retrospective-badge favorite"><Heart size={14} fill="currentColor" aria-hidden />Favorite</span>}
        {archived && <span className="retrospective-badge">Archived</span>}
      </div>
    </div>
    {omnibus && creditedTitles.length > 0 && <p className="retrospective-meta">
      Credited {omnibus.kind.toLowerCase()}: <bdi>{creditedTitles.join(', ')}</bdi>
    </p>}
    {includeRatings && overallRating !== null && <p className="retrospective-meta">Overall rating · {overallRating} / 5</p>}
    <ul className="retrospective-reads">
      {reads.map(({ number, read, formats, pages, audioMinutes, reread }) => {
        const pageText = formatContribution(pages, 'pages')
        const audioText = formatContribution(audioMinutes, 'min at 1×')
        return <li key={read.id}>
          <span>Read {number}{reread ? ' · Reread' : ''} · <strong>{dateLabel(read.finished)}</strong></span>
          <span>{formats.join(' + ') || 'Unknown edition'}</span>
          {pageText && <span>{pageText}</span>}
          {audioText && <span>{audioText}</span>}
          {!pageText && !audioText && <span>Amount unknown</span>}
          {includeRatings && read.rating != null && <span>Read rating · {read.rating} / 5</span>}
        </li>
      })}
    </ul>
  </li>
}

function RetrospectivePreview({ data, close }: {
  data: RetrospectivePreviewData
  close: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    heading.current?.focus({ preventScroll: true })
    modal.scrollTop = 0
    return () => modal.close()
  }, [])

  const totalSelectedBooks = data.favorites.length + data.otherBooks.length
  const hasAnyMonthlyData = data.months.length > 0 || (data.yearOnlyCount > 0 && data.totals.completions.length > 0)

  return createPortal(
    <dialog ref={dialog} className="history retrospective-preview" aria-labelledby="retrospective-preview-title"
      onCancel={event => {
        event.preventDefault()
        close()
      }}>
      <div className="no-print retrospective-preview-bar">
        <div className="retrospective-preview-heading">
          <h2 id="retrospective-preview-title" ref={heading} tabIndex={-1}>Printable preview · {data.year}</h2>
          <p className="retrospective-privacy"><LockKeyhole size={15} aria-hidden />Private preview · Nothing is published or shared</p>
        </div>
        <button className="dismiss" aria-label="Close printable preview" onClick={close}><X size={20} /></button>
        <div className="retrospective-preview-actions">
          <button type="button" onClick={() => window.print()}>
            <Printer size={17} aria-hidden />Print retrospective
          </button>
          <button type="button" className="secondary" onClick={close}>Back to curation</button>
        </div>
      </div>

      <div className="retrospective-sheet" role="region" aria-label={`${data.year} annual retrospective`}>
        <div className="retrospective-masthead">
          <p className="retrospective-kicker">Annual reading retrospective</p>
          <h1>{data.year} in Books</h1>
          <p className="retrospective-subhead">Private keepsake preview · Kept on this device only</p>
        </div>

        <section aria-labelledby="preview-summary-heading">
          <h3 id="preview-summary-heading">Reading summary</h3>
          <div className="retrospective-metrics">
            <div><strong>{data.totals.works.length}</strong><span>Unique {data.totals.works.length === 1 ? 'work' : 'works'}</span></div>
            <div><strong>{data.totals.completions.length}</strong><span>{data.totals.completions.length === 1 ? 'Completion' : 'Completions'}</span></div>
            <div><strong>{data.totals.rereads.length}</strong><span>{data.totals.rereads.length === 1 ? 'Reread' : 'Rereads'}</span></div>
          </div>
          <div className="coverage retrospective-coverage-grid">
            <p>
              <strong>{data.totals.pages.known} known pages</strong>
              {data.totals.pages.estimated} estimated pages<br />
              {data.totals.pages.missing === 1 ? '1 read missing pages' : `${data.totals.pages.missing} reads missing pages`}
            </p>
            <p>
              <strong>{data.totals.audioMinutes.known} known min at 1×</strong>
              {data.totals.audioMinutes.estimated} estimated min<br />
              {data.totals.audioMinutes.missing === 1 ? '1 read missing audio' : `${data.totals.audioMinutes.missing} reads missing audio`}
            </p>
          </div>
        </section>

        <section aria-labelledby="preview-coverage-heading">
          <h3 id="preview-coverage-heading">Date precision &amp; data coverage</h3>
          {hasAnyMonthlyData && <table className="retrospective-months" aria-label={`${data.year} timeline by recorded precision`}>
            <thead>
              <tr><th scope="col">Recorded period</th><th scope="col">Completions</th></tr>
            </thead>
            <tbody>
              {data.months.map(bucket => <tr key={bucket.month}>
                <th scope="row">{bucket.label} {data.year}</th>
                <td>{bucket.completions}</td>
              </tr>)}
              {data.yearOnlyCount > 0 && <tr>
                <th scope="row">Month not recorded (year only · {data.year})</th>
                <td>{data.yearOnlyCount}</td>
              </tr>}
            </tbody>
          </table>}
          <ul className="retrospective-notes">
            {data.coverageNotes.map((note, index) => <li key={index}>{note}</li>)}
          </ul>
        </section>

        {data.milestones.length > 0 && <section aria-labelledby="preview-milestones-heading">
          <h3 id="preview-milestones-heading">Milestones reached in {data.year}</h3>
          <ul className="retrospective-milestones">
            {data.milestones.map(tier => <li key={tier.works}>
              <BookEmblem emblem={tier.works} />
              <div>
                <strong>{tier.name}</strong>
                <span>{tier.works} dated works threshold</span>
              </div>
            </li>)}
          </ul>
        </section>}

        {data.favorites.length > 0 && <section aria-labelledby="preview-favorites-heading">
          <h3 id="preview-favorites-heading">Favorite books ({data.favorites.length})</h3>
          <ul className="retrospective-book-list">
            {data.favorites.map(item => <PreviewBookCard key={item.book.id} item={item} includeRatings={data.includeRatings} favorite />)}
          </ul>
        </section>}

        {data.otherBooks.length > 0 && <section aria-labelledby="preview-books-heading">
          <h3 id="preview-books-heading">{data.favorites.length ? `More books from ${data.year}` : `Books from ${data.year}`} ({data.otherBooks.length})</h3>
          <ul className="retrospective-book-list">
            {data.otherBooks.map(item => <PreviewBookCard key={item.book.id} item={item} includeRatings={data.includeRatings} />)}
          </ul>
        </section>}

        {data.memories.length > 0 && <section aria-labelledby="preview-memories-heading">
          <h3 id="preview-memories-heading">Selected memories ({data.memories.length})</h3>
          <div className="retrospective-memory-list">
            {data.memories.map(memory => <article key={memory.key} className="retrospective-memory-card">
              <div className="retrospective-memory-head">
                <h4><bdi>{memory.book.title}</bdi> · <bdi>{memory.book.author}</bdi></h4>
                <p className="retrospective-meta">
                  Event · {dateLabel(memory.entry.eventDate)}
                  {memory.linkedReadLabel && ` · Linked to ${memory.linkedReadLabel}`}
                </p>
              </div>
              <JournalText note={memory.entry} label={memory.targetLabel} />
              {memory.includePhoto && memory.entry.photo && <RetrospectivePhoto photo={memory.entry.photo} />}
            </article>)}
          </div>
        </section>}

        {totalSelectedBooks === 0 && data.memories.length === 0 && <p className="retrospective-empty-preview">
          No books or memories are selected for this preview. Return to curation to choose items for {data.year}.
        </p>}
      </div>
    </dialog>,
    document.body,
  )
}

export function AnnualRetrospective({ library, initialPeriod }: {
  library: GuestLibrary
  initialPeriod: string
}) {
  const years = useMemo(() => retrospectiveYears(library), [library])
  const [selectedYear, setSelectedYear] = useState(() =>
    initialPeriod && years.includes(initialPeriod) ? initialPeriod : (years[0] ?? ''))
  const year = years.includes(selectedYear) ? selectedYear : (years[0] ?? '')
  const [selections, setSelections] = useState<Record<string, RetrospectiveSelection>>({})
  const [previewOpen, setPreviewOpen] = useState(false)
  const previewTrigger = useRef<HTMLButtonElement>(null)

  const candidates = useMemo(() => (year ? annualCandidates(library, year) : undefined), [library, year])
  const baseline = useMemo(() => (candidates ? defaultSelection(candidates) : undefined), [candidates])

  const activeSelection = useMemo(() => {
    if (!candidates || !baseline) return undefined
    const stored = selections[candidates.year]
    if (!stored) return baseline
    const validBookIds = new Set(candidates.books.map(item => item.book.id))
    const validMemoryKeys = new Set(candidates.memories.map(item => item.key))
    const bookIds = stored.bookIds.filter(id => validBookIds.has(id))
    const bookSet = new Set(bookIds)
    const favoriteBookIds = stored.favoriteBookIds.filter(id => bookSet.has(id))
    const memoryKeys = stored.memoryKeys.filter(key => {
      if (!validMemoryKeys.has(key)) return false
      const item = candidates.memories.find(memory => memory.key === key)
      return item ? (!item.bookInYear || bookSet.has(item.book.id)) : false
    })
    const memorySet = new Set(memoryKeys)
    const photoMemoryKeys = stored.photoMemoryKeys.filter(key => memorySet.has(key))
    return {
      ...stored,
      bookIds,
      favoriteBookIds,
      memoryKeys,
      photoMemoryKeys,
    }
  }, [candidates, baseline, selections])

  const previewData = useMemo(() => {
    if (!previewOpen || !candidates || !activeSelection) return undefined
    return buildRetrospective(library, candidates.year, activeSelection)
  }, [previewOpen, library, candidates, activeSelection])

  if (!years.length || !candidates || !activeSelection) {
    const overall = annualCandidates(library, '')
    return <div className="retrospective-empty">
      <h3>No dated years yet</h3>
      <p>
        Record an exact completion year (like 2024 or 2024-05) in Reading history, or an exact event date in your Reading journal, to curate an annual retrospective.
      </p>
      {(overall.otherApproximate > 0 || overall.undatedReads > 0) && <p>
        Your catalog currently has {overall.otherApproximate} approximate {overall.otherApproximate === 1 ? 'finish' : 'finishes'} and {overall.undatedReads} undated {overall.undatedReads === 1 ? 'read' : 'reads'}, which stay outside dated annual retrospectives.
      </p>}
    </div>
  }

  function updateSelection(updater: (current: RetrospectiveSelection) => RetrospectiveSelection) {
    setSelections(prev => ({
      ...prev,
      [candidates!.year]: updater(activeSelection!),
    }))
  }

  function toggleBook(bookId: string, checked: boolean) {
    updateSelection(current => {
      const bookIds = checked
        ? [...new Set([...current.bookIds, bookId])]
        : current.bookIds.filter(id => id !== bookId)
      const favoriteBookIds = checked
        ? current.favoriteBookIds
        : current.favoriteBookIds.filter(id => id !== bookId)
      const blockedMemories = new Set(
        checked ? [] : candidates!.memories.filter(m => m.bookInYear && m.book.id === bookId).map(m => m.key))
      const memoryKeys = current.memoryKeys.filter(key => !blockedMemories.has(key))
      const photoMemoryKeys = current.photoMemoryKeys.filter(key => !blockedMemories.has(key))
      return { ...current, bookIds, favoriteBookIds, memoryKeys, photoMemoryKeys }
    })
  }

  function toggleFavorite(bookId: string) {
    updateSelection(current => {
      const isFavorite = current.favoriteBookIds.includes(bookId)
      const favoriteBookIds = isFavorite
        ? current.favoriteBookIds.filter(id => id !== bookId)
        : [...new Set([...current.favoriteBookIds, bookId])]
      const bookIds = isFavorite ? current.bookIds : [...new Set([...current.bookIds, bookId])]
      return { ...current, bookIds, favoriteBookIds }
    })
  }

  function toggleMemory(memoryKey: string, checked: boolean) {
    updateSelection(current => ({
      ...current,
      memoryKeys: checked ? [...new Set([...current.memoryKeys, memoryKey])] : current.memoryKeys.filter(key => key !== memoryKey),
      photoMemoryKeys: checked ? current.photoMemoryKeys : current.photoMemoryKeys.filter(key => key !== memoryKey),
    }))
  }

  function togglePhoto(memoryKey: string, checked: boolean) {
    updateSelection(current => ({
      ...current,
      photoMemoryKeys: checked
        ? [...new Set([...current.photoMemoryKeys, memoryKey])]
        : current.photoMemoryKeys.filter(key => key !== memoryKey),
    }))
  }

  const selectedBookSet = new Set(activeSelection.bookIds)
  const favoriteSet = new Set(activeSelection.favoriteBookIds)
  const selectedMemorySet = new Set(activeSelection.memoryKeys)
  const selectedPhotoSet = new Set(activeSelection.photoMemoryKeys)
  const hasFavorites = activeSelection.favoriteBookIds.length > 0

  return <div className="retrospective-curator">
    <div className="retrospective-controls">
      <label>Retrospective year
        <select value={year} onChange={event => {
          setSelectedYear(event.target.value)
          setPreviewOpen(false)
        }}>
          {years.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      <p className="retrospective-privacy"><LockKeyhole size={15} aria-hidden />Private curation · Preview stays in this browser and publishes nothing</p>
    </div>

    <section className="retrospective-card" aria-labelledby="curator-coverage-heading">
      <h3 id="curator-coverage-heading">{year} summary &amp; data coverage</h3>
      <p className="retrospective-summary-line">
        {candidates.totals.works.length} unique {candidates.totals.works.length === 1 ? 'work' : 'works'} ·{' '}
        {candidates.totals.completions.length} {candidates.totals.completions.length === 1 ? 'completion' : 'completions'} ·{' '}
        {candidates.totals.pages.known} known pages · {candidates.totals.audioMinutes.known} known min at 1×
      </p>
      <ul className="retrospective-notes">
        {candidates.coverageNotes.map((note, index) => <li key={index}>{note}</li>)}
      </ul>
    </section>

    <section className="retrospective-section" aria-labelledby="curator-books-heading">
      <div className="retrospective-section-head">
        <div>
          <h3 id="curator-books-heading">Books &amp; favorites</h3>
          <p>{activeSelection.bookIds.length} of {candidates.books.length} books selected · {activeSelection.favoriteBookIds.length} {activeSelection.favoriteBookIds.length === 1 ? 'favorite' : 'favorites'}</p>
        </div>
        {candidates.books.length > 0 && <div className="retrospective-quick-actions">
          <button type="button" className="secondary" onClick={() => updateSelection(current => ({
            ...current,
            bookIds: candidates.books.map(item => item.book.id),
          }))}>Select all</button>
          {hasFavorites && <button type="button" className="secondary" onClick={() => updateSelection(current => {
            const favSet = new Set(current.favoriteBookIds)
            const blocked = new Set(candidates.memories.filter(m => m.bookInYear && !favSet.has(m.book.id)).map(m => m.key))
            return {
              ...current,
              bookIds: current.favoriteBookIds,
              memoryKeys: current.memoryKeys.filter(key => !blocked.has(key)),
              photoMemoryKeys: current.photoMemoryKeys.filter(key => !blocked.has(key)),
            }
          })}>Favorites only</button>}
          <button type="button" className="secondary" onClick={() => updateSelection(current => {
            const blocked = new Set(candidates.memories.filter(m => m.bookInYear).map(m => m.key))
            return {
              ...current,
              bookIds: [],
              favoriteBookIds: [],
              memoryKeys: current.memoryKeys.filter(key => !blocked.has(key)),
              photoMemoryKeys: current.photoMemoryKeys.filter(key => !blocked.has(key)),
            }
          })}>Clear</button>
        </div>}
      </div>

      {!candidates.books.length ? <p>No confirmed book completions in {year}. You can still include dated memories from {year} below.</p> :
        <ul className="retrospective-pick-list">
          {candidates.books.map(item => {
            const checked = selectedBookSet.has(item.book.id)
            const favorite = favoriteSet.has(item.book.id)
            return <li key={item.book.id} className="retrospective-pick-row">
              <label className="retrospective-check">
                <input type="checkbox" checked={checked} onChange={event => toggleBook(item.book.id, event.target.checked)} />
                <span>
                  <strong><bdi>{item.book.title}</bdi></strong>
                  <span className="retrospective-pick-sub"><bdi>{item.book.author}</bdi></span>
                  <span className="retrospective-pick-meta">
                    {item.reads.map(row => `Read ${row.number} · ${dateLabel(row.read.finished)}`).join(' · ')}
                    {item.archived ? ' · Archived' : ''}
                    {item.catalogFavorite ? ' · Catalog favorite' : ''}
                  </span>
                </span>
              </label>
              <button type="button" className="secondary retrospective-star" aria-pressed={favorite}
                aria-label={`${favorite ? 'Remove favorite' : 'Mark favorite'} · ${item.book.title}`}
                onClick={() => toggleFavorite(item.book.id)}>
                <Heart size={16} fill={favorite ? 'currentColor' : 'none'} aria-hidden />
                {favorite ? 'Favorited' : 'Favorite'}
              </button>
            </li>
          })}
        </ul>}
    </section>

    <section className="retrospective-section" aria-labelledby="curator-memories-heading">
      <h3 id="curator-memories-heading">Memories</h3>
      <p>Private by default. Select notes, quotes, reviews or reflections to include.</p>
      {!candidates.memories.length ? <p className="retrospective-empty-note">No confirmed journal memories dated in {year} or linked to {year} reads.</p> :
        <ul className="retrospective-pick-list">
          {candidates.memories.map(memory => {
            const bookExcluded = memory.bookInYear && !selectedBookSet.has(memory.book.id)
            const checked = !bookExcluded && selectedMemorySet.has(memory.key)
            const photoChecked = checked && selectedPhotoSet.has(memory.key)
            return <li key={memory.key} className="retrospective-memory-pick">
              <label className="retrospective-check">
                <input type="checkbox" checked={checked} disabled={bookExcluded}
                  onChange={event => toggleMemory(memory.key, event.target.checked)} />
                <span>
                  <strong><bdi>{memory.book.title}</bdi> · {entryKindLabel(memory)}</strong>
                  <span className="retrospective-pick-sub" dir="auto">{snippet(memory.entry.text)}</span>
                  <span className="retrospective-pick-meta">
                    Event · {dateLabel(memory.entry.eventDate)}
                    {memory.linkedReadLabel && ` · Linked to ${memory.linkedReadLabel}`}
                    {bookExcluded && ' · Select book above to include'}
                  </span>
                </span>
              </label>
              {memory.hasPhoto && memory.entry.photo && <label className="retrospective-photo-check">
                <input type="checkbox" checked={photoChecked} disabled={!checked}
                  onChange={event => togglePhoto(memory.key, event.target.checked)} />
                <span>Include photo · <bdi>{memory.entry.photo.caption}</bdi></span>
              </label>}
            </li>
          })}
        </ul>}
    </section>

    <fieldset className="retrospective-options">
      <legend>Optional details</legend>
      <label className="retrospective-check">
        <input type="checkbox" checked={activeSelection.includeRatings}
          onChange={event => updateSelection(current => ({ ...current, includeRatings: event.target.checked }))} />
        <span>Include read ratings</span>
      </label>
      {candidates.milestonesReached.length > 0 && <label className="retrospective-check">
        <input type="checkbox" checked={activeSelection.includeMilestones}
          onChange={event => updateSelection(current => ({ ...current, includeMilestones: event.target.checked }))} />
        <span>
          <Sparkles size={15} aria-hidden className="retrospective-inline-icon" />Include milestones reached in {year} ({candidates.milestonesReached.map(tier => tier.name).join(', ')})
        </span>
      </label>}
    </fieldset>

    <div className="retrospective-footer">
      <button type="button" ref={previewTrigger} onClick={() => setPreviewOpen(true)}>
        Preview printable retrospective
      </button>
    </div>

    {previewData && <RetrospectivePreview data={previewData} close={() => {
      setPreviewOpen(false)
      requestAnimationFrame(() => previewTrigger.current?.focus())
    }} />}
  </div>
}
