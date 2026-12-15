import { StoryGraphDetails } from './StoryGraphDetails'
import { GoodreadsDetails } from './GoodreadsDetails'
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Plus, Star, X } from 'lucide-react'
import { separateImport, saveOverallRating, saveRead, trackReading, type CatalogBook, type CompletedBook, type GuestLibrary } from './catalog'
import { dateLabel, evidence, type ImportRecord, editionLabel, formats, historyOf, latestRatedRead, overallRating, ReadingError, type Edition, type Read, type ReadingAction } from './reading'
import { protectedRating, ratingState, resolveRating } from './importRatings'
import type { Separation } from './reconcile'
import './history.css'

function scoreLabel(score?: number | null) {
  return score == null ? 'Unrated' : score + ' / 5'
}

function RatingField({ overall, score, onChange }: { overall?: boolean; score?: number | null; onChange?: (rating: number | null) => void }) {
  return <>
    <label htmlFor="rating">{overall ? 'Overall rating' : 'Rating for this read'}</label>
    <select id="rating" name="rating" onChange={e => onChange?.(e.target.value ? Number(e.target.value) : null)}
      {...onChange ? { value: score ?? '' } : { defaultValue: score ?? '' }}>
      <option value="">{overall ? 'Use latest rated read' : 'Unrated'}</option>
      {Array.from({ length: 21 }, (_, i) => i / 4).map(value =>
        <option key={value} value={value}>{value} {value === 1 ? 'star' : 'stars'}</option>)}
    </select>
  </>
}

function selectedRating(data: FormData) {
  const value = data.get('rating')
  return value ? Number(value) : null
}

export function ReadingHistoryDialog({ book, onSaved, exit }: {
  book: CatalogBook
  onSaved: (library: GuestLibrary) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const history = book.completed ? historyOf(book) : undefined
  const { editions, reads } = history ?? { editions: [], reads: [] }
  const latest = latestRatedRead(reads)
  const last = book.attempts?.at(-1)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<'finish' | 'abandon'>()
  const [split, setSplit] = useState<{ action: Separation; record: ImportRecord }>()
  const [progress, setProgress] = useState(String(last?.percent ?? 0))
  const [editing, edit] = useState<number | 'overall'>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    dialog.current!.scrollTop = 0
  }, [editing, confirm, book, split])

  useLayoutEffect(() => {
    if (error) dialog.current!.scrollTop = 0
  }, [error])

  // An independent history edit can bring in fresh progress from another tab.
  useLayoutEffect(() => {
    setProgress(String(last?.percent ?? 0))
  }, [last?.id, last?.percent])

  async function track(action: ReadingAction) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await trackReading(book, action)
      onSaved(saved)
      setConfirm(undefined)
      if (action.type === 'progress') setProgress(String(action.percent))
      setNotice({
        start: 'Reading started.', progress: 'Progress saved.', abandon: 'Saved as abandoned.',
        finish: book.completed ? 'Reread finished.' : 'Finished. You can now place this book on a shelf.',
      }[action.type])
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Change not saved. Free up space and try again.')
    } finally {
      setBusy(false)
    }
  }

  async function detach() {
    if (!split || busy || !book.completed) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      onSaved(await separateImport(book, split.action))
      setNotice(split.action.as === 'work' ? 'Moved to a separate work in your catalog.' : 'Saved as a separate reread.')
      setSplit(undefined)
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Nothing changed. Free up space and try again.')
    } finally {
      setBusy(false)
    }
  }

  function cancelConfirmation() {
    setSplit(undefined)
    setConfirm(undefined)
    setError('')
  }

  async function saveOverall(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !book.completed) return
    setBusy(true)
    setError('')
    try {
      const score = selectedRating(new FormData(event.currentTarget))
      onSaved(await saveOverallRating(book, score))
      setNotice(score === null ? 'Using the latest rated read.' : 'Overall rating saved.')
      edit(undefined)
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Rating not saved. Free up space and try again.')
    } finally {
      setBusy(false)
    }
  }

  function openEditor(index: number | 'overall') {
    setNotice('')
    setError('')
    edit(index)
  }

  return <dialog ref={dialog} className={split ? 'history separating' : 'history'} aria-labelledby="history-heading"
    onCancel={event => {
      event.preventDefault()
      if (busy) return
      if (confirm || split) cancelConfirmation()
      else if (editing !== undefined) { setError(''); edit(undefined) }
      else exit()
    }}>
    <button className="dismiss" aria-label="Close reading history" disabled={busy} onClick={exit}><X size={20} /></button>
    <h2 id="history-heading" tabIndex={-1} ref={heading}>
      {split ? (split.action.as === 'work' ? 'Separate work?' : 'Count a reread?') :
        confirm === 'finish' ? 'Finished this book?' : confirm === 'abandon' ? 'Abandon this read?' :
        editing === 'overall' ? 'Edit overall rating' :
        editing === undefined ? (book.completed ? 'Reading history' : 'Track reading') : editing === reads.length ? 'Add a reread' : 'Edit read ' + (editing + 1)}
    </h2>
    <p className="work"><bdi>{book.title}</bdi> · <bdi>{book.author}</bdi></p>
    {error && <p role="alert">{error}</p>}
    {split ? <>
      <SourceDetails record={split.record} />
      <p>{split.action.as === 'reread' ? 'This source will count as another completion of the same work.'
        : split.action.link === undefined ? 'This read and all its sources will move to a new, unshelved work.'
        : 'This source will become a completed work of its own, ready to shelve.'} Existing placements stay put.</p>
      <div className="history-actions">
        <button className="secondary" disabled={busy} onClick={cancelConfirmation}>Cancel</button>
        <button disabled={busy} onClick={detach}>Confirm separation</button>
      </div>
    </> : confirm ? <>
      <p>{confirm === 'finish'
        ? 'This will add one completed read to your history.'
        : `Your history will show that you stopped at ${Number(progress)}%. You can start again later.`}</p>
      <div className="history-actions">
        <button className="secondary" disabled={busy} onClick={cancelConfirmation}>Cancel</button>
        <button disabled={busy} onClick={() => track({ type: confirm, percent: Number(progress) })}>
          {confirm === 'finish' ? 'Confirm completion' : 'Confirm abandonment'}
        </button>
      </div>
    </> : editing === undefined || !book.completed ? <>
      <div role="status">{notice}</div>
      {history && <div className="overall">
        <div>
          <h3><Star size={17} aria-hidden /><span>Overall · <span className="stars">{scoreLabel(overallRating(history))}</span></span></h3>
          <p>{history.overallOverride !== undefined ? 'Set separately' :
            latest ? 'From read ' + (reads.indexOf(latest) + 1) : 'No rated reads yet'}</p>
        </div>
        <button className="secondary" disabled={busy} aria-label="Edit overall rating"
          onClick={() => openEditor('overall')}>Edit</button>
      </div>}
      {last?.state === 'reading' ? <form className="tracking" onSubmit={event => {
        event.preventDefault()
        const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
        if (action === 'finish' || action === 'abandon') {
          setError('')
          setConfirm(action)
        } else void track({ type: 'progress', percent: Number(progress) })
      }}>
        <h3>{book.completed ? 'Rereading' : 'Reading'} · {last.percent}%</h3>
        <progress aria-label="Saved progress" max={100} value={last.percent} />
        <label htmlFor="progress">Progress (%)</label>
        <div className="progress-input">
          <input id="progress" type="number" inputMode="numeric" min="0" max="100" required
            value={progress} disabled={busy} onChange={event => { setProgress(event.target.value); setNotice(''); setError('') }} />
          <button disabled={busy}>Save progress</button>
        </div>
        <p>Even at 100%, you choose when to mark it finished.</p>
        <div className="history-actions">
          <button className="secondary" value="abandon" disabled={busy}>Abandon</button>
          <button value="finish" disabled={busy}>Mark finished</button>
        </div>
      </form> : <>
        {last?.state === 'planned' && <p className="planned">Planned · Only finished books can go on a shelf.</p>}
        <button className="start-reading" disabled={busy} onClick={() => track({ type: 'start' })}>
          {book.completed ? 'Start a reread' : !last || last.state === 'planned' ? 'Start reading' : 'Start again'}
        </button>
      </>}
      {book.attempts?.map(attempt => attempt.state === 'abandoned' &&
        <p key={attempt.id} className="abandoned">Abandoned at {attempt.percent}%</p>)}
      {book.listSource && <details className="sources">
        <summary>Original reading list entry</summary>
        <SourceDetails record={book.listSource} />
      </details>}
      {reads.map((read, i) => <div key={read.id}>
        <article>
          <div>
            <h3>Read {i + 1}</h3>
            <p className="score">{scoreLabel(read.rating)}</p>
            {read.preferredSource && <p>Preferred source · <bdi>{read.preferredSource}</bdi></p>}
            {!!evidence(read).length && protectedRating(read) && <p>Your rating is protected.</p>}
            {read.originalRatings?.map((original, index) =>
              <p key={index}>Original · <bdi>{original.source}</bdi> · <bdi>{original.value}</bdi> / <bdi>{original.scale}</bdi></p>)}
            <strong>{editions.filter(e => read.editionIds.includes(e.id)).map(editionLabel).join(' + ') || 'Unknown edition'}</strong>
            <p>Started · {dateLabel(read.started)}</p>
            <p>Finished · {dateLabel(read.finished)}</p>
            {read.pages && <p>{read.pages.amount} pages{read.pages.estimated && ' (estimated)'}</p>}
            {read.audioMinutes && <p>{read.audioMinutes.amount} min at 1×{read.audioMinutes.estimated && ' (estimated)'}</p>}
          </div>
          <button className="secondary" disabled={busy} aria-label={'Edit read ' + (i + 1)} onClick={() => openEditor(i)}>Edit</button>
        </article>
        {!!evidence(read).length && <details className="sources">
          <summary>Source records ({evidence(read).length})</summary>
          {read.csv && <SourceDetails record={read.csv} />}
          {i > 0 && read.csv && <button className="secondary" disabled={busy}
            onClick={() => setSplit({ record: read.csv!, action: { readId: read.id, as: 'work' } })}>
            Move read {i + 1} to a separate work
          </button>}
          {read.links?.map((record, link) => <div key={record.batchId + ':' + record.line + ':' + record.storygraph?.ordinal}>
            <SourceDetails record={record} />
            <div className="source-actions">
              {(['reread', 'work'] as const).map(as => <button key={as} className="secondary" disabled={busy}
                aria-label={`Separate ${as} · ${record.source ?? 'CSV'} · Row ${record.line}`}
                onClick={() => setSplit({ record, action: { readId: read.id, link, as } })}>
                {as === 'reread' ? 'Separate reread' : 'Separate work'}
              </button>)}
            </div>
          </div>)}
        </details>}
      </div>)}
      {book.completed && last?.state !== 'reading' && <>
        <p className="planned">Already finished another read?</p>
        <button disabled={busy} onClick={() => openEditor(reads.length)}><Plus size={18} aria-hidden />Add a reread</button>
      </>}
    </> : editing === 'overall' ? <form onSubmit={saveOverall}>
      <p>A separate score stays in place after future rereads. Choose “Use latest rated read” to follow your reading history
        {latest && <> <span className="stars">({scoreLabel(latest.rating)})</span></>}. Individual ratings stay the same.</p>
      <fieldset disabled={busy}>
        <RatingField overall score={history?.overallOverride} />
        <div className="history-actions">
          <button className="secondary" type="button" onClick={() => { setError(''); edit(undefined) }}>Cancel</button>
          <button>Save rating</button>
        </div>
      </fieldset>
    </form> : <ReadEditor book={book} previous={reads[editing] ?? null} busy={busy} setBusy={setBusy}
      cancel={() => edit(undefined)} saved={library => {
        onSaved(library)
        setNotice(editing === reads.length ? 'Reread added.' : 'Read ' + (editing + 1) + ' saved.')
        edit(undefined)
      }} />}
  </dialog>
}

function SourceDetails({ record }: { record: ImportRecord }) {
  return <div className="source-details">
    <strong><bdi>{record.source ?? 'CSV'}</bdi> · Row {record.line}</strong>
    {record.recordId && <p>Record ID · <bdi>{record.recordId}</bdi></p>}
    <p><bdi>{record.title}</bdi> · <bdi>{record.author}</bdi></p>
    <p>{record.format ?? 'Unknown edition'}{!record.storygraph && record.edition && <> · <bdi>{record.edition}</bdi></>}</p>
    {record.audible && <p>{record.audible.marked ? 'Marked finished in Audible' : 'You confirmed this finish'}
      {record.audible.purchased && <> · Purchased <bdi>{record.audible.purchased}</bdi></>}</p>}
    {record.storygraph && <StoryGraphDetails data={record.storygraph} history />}
    {record.storygraph && record.storygraph.status !== 'read' ? null : record.goodreads ? <>
      <GoodreadsDetails data={record.goodreads} />
      <p>Date Read · <bdi>{record.goodreads.rawDate || 'Unknown'}</bdi></p>
    </> : <p>Finished · <bdi>{record.finished?.trim() || 'Unknown'}</bdi></p>}
    {(record.rating || record.ratingChanges) && <p>Original rating · {record.rating ?
      <span className="stars"><bdi>{record.rating}</bdi> / <bdi>{record.scale}</bdi></span> : 'Unrated'}</p>}
    {record.ratingChanges?.map((item, index) => <p key={index}>
      {index === record.ratingChanges!.length - 1 ? 'Latest' : 'Previous'} · Row {item.line} · {item.rating ?
        <span className="stars"><bdi>{item.rating}</bdi> / <bdi>{item.scale}</bdi></span> : 'Unrated'}
    </p>)}
  </div>
}

function contribution(data: FormData, field: string) {
  const value = data.get(field)
  if (value) return { amount: Number(value), estimated: data.has(field + 'Estimate') }
}

function ReadEditor({ book, previous, busy, setBusy, cancel, saved }: {
  book: CompletedBook
  previous: Read | null
  busy: boolean
  setBusy: (busy: boolean) => void
  cancel: () => void
  saved: (library: GuestLibrary) => void
}) {
  const { editions } = historyOf(book)
  const sources = previous ? [...new Set(evidence(previous).map(r => r.source ?? 'CSV'))] : []
  const [local, setLocal] = useState(previous?.rating)
  const [preferred, prefer] = useState(previous?.preferredSource)
  const [override, protect] = useState(previous ? protectedRating(previous) : false)
  const policyChanged = previous && (preferred !== previous.preferredSource || override !== protectedRating(previous))
  const automatic = previous && resolveRating({ ...ratingState(previous), preferred, override: false })
  const shown = override || !sources.length ? local : policyChanged ? automatic?.score : previous?.rating
  const [options, setOptions] = useState<Edition[]>(() => [
    ...formats.map(format => editions.find(e => e.format === format && !e.name) ??
      { format, name: '', id: crypto.randomUUID() }),
    ...editions.filter(e => e.name),
  ])
  const [selected, select] = useState(previous?.editionIds ?? [])
  const [error, setError] = useState('')
  const [naming, setNaming] = useState(false)
  const name = useRef<HTMLInputElement>(null)
  const format = useRef<HTMLSelectElement>(null)

  const nameWasOpen = useRef(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const errorMessage = useRef<HTMLParagraphElement>(null)

  useLayoutEffect(() => {
    if (naming) format.current?.focus()
    else if (nameWasOpen.current) addButton.current?.focus()
    nameWasOpen.current = naming
  }, [naming])

  useLayoutEffect(() => {
    errorMessage.current?.scrollIntoView({ block: 'nearest' })
  }, [error])

  function addEdition() {
    const label = name.current!.value.trim()
    const medium = format.current!.value as Edition['format']
    if (!label || options.some(e => e.format === medium && e.name === label)) {
      setError('Enter a distinct name for this edition.')
      name.current!.focus()
      return
    }
    const id = crypto.randomUUID()
    setOptions([...options, { id, format: medium, name: label }])
    select([...selected, id])
    setNaming(false)
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (naming) return addEdition()
    const data = new FormData(event.currentTarget)
    const additions = options.filter(e => selected.includes(e.id) && !editions.some(old => old.id === e.id))
    setBusy(true)
    setError('')
    try {
      saved(await saveRead(book.id, previous, {
        started: String(data.get('started')).trim() || null,
        finished: String(data.get('finished')).trim() || null,
        rating: shown ?? null,
        editionIds: selected,
        pages: contribution(data, 'pages'),
        audioMinutes: contribution(data, 'audioMinutes'),
      }, additions, sources.length && (policyChanged || override) ? { preferred, override } : undefined))
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Read not saved. Keep this open, free up space and try again.')
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={submit} onInput={() => setError('')}>
    <fieldset disabled={busy}>
      <legend>Editions used</legend>
      <p>Select all that apply, or leave blank if unknown.</p>
      <div className="editions">
        {options.map(edition => <label key={edition.id}>
          <input type="checkbox" checked={selected.includes(edition.id)}
            onChange={e => select(e.target.checked ? [...selected, edition.id] : selected.filter(id => id !== edition.id))} />
          <bdi>{editionLabel(edition)}</bdi>
        </label>)}
      </div>
      {naming ? <div className="named">
        <div><label htmlFor="edition-format">Format</label><select id="edition-format" ref={format}>{formats.map(f => <option key={f}>{f}</option>)}</select></div>
        <label>Edition name<input ref={name} placeholder="e.g. 2019 paperback" /></label>
        <div className="history-actions">
          <button type="button" className="secondary" onClick={() => { setNaming(false); setError('') }}>Back</button>
          <button type="submit">Use edition</button>
        </div>
      </div> : <button ref={addButton} className="add-edition" type="button" onClick={() => { setNaming(true); setError('') }}>
        <Plus size={16} aria-hidden />Add named edition
      </button>}
    </fieldset>
    <fieldset hidden={naming} disabled={busy || naming}>
      <legend>Reading dates</legend>
      <p id="date-help">Enter a day (2024-03-18), month (2024-03), year (2024) or approximate year (~2024). Leave unknown dates blank.</p>
      <div className="dates">
        <label>Started<input name="started" aria-describedby="date-help" defaultValue={previous?.started ?? ''} /></label>
        <label>Finished<input name="finished" aria-describedby="date-help" defaultValue={previous?.finished ?? ''} /></label>
      </div>
    </fieldset>
    <fieldset hidden={naming} disabled={busy || naming}>
      <legend>How much did you read?</legend>
      <p>Count only the part you read in each format. Use the audio length at normal speed. Leave unknown amounts blank.</p>
      <div className="dates portions">
        <div>
          <label>Pages read<input name="pages" type="number" inputMode="numeric" min="1" defaultValue={previous?.pages?.amount} /></label>
          <label><input name="pagesEstimate" type="checkbox" defaultChecked={previous?.pages?.estimated} />Estimated pages</label>
        </div>
        <div>
          <label>Audio minutes at 1×<input name="audioMinutes" type="number" inputMode="numeric" min="1" defaultValue={previous?.audioMinutes?.amount} /></label>
          <label><input name="audioMinutesEstimate" type="checkbox" defaultChecked={previous?.audioMinutes?.estimated} />Estimated audio</label>
        </div>
      </div>
    </fieldset>
    <fieldset hidden={naming} disabled={busy || naming}>
      <RatingField score={shown} onChange={score => { setLocal(score); protect(true) }} />
      {!!sources.length && <>
        <label className="protect-score">
          <input type="checkbox" checked={override} onChange={e => { setLocal(shown); protect(e.target.checked) }} />
          Keep my rating on re-import
        </label>
        <label>Preferred source
          <select value={preferred ?? ''} onChange={e => prefer(e.target.value || undefined)}>
            <option value="">No preference</option>
            {sources.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <p role="status">{override ? 'Your rating takes priority over imported scores.' :
          policyChanged && automatic ? <>After saving · {scoreLabel(automatic.score)}. {automatic.reason}</> :
          'When sources disagree, choose one or keep the current rating.'}</p>
      </>}
    </fieldset>
    {error && <p ref={errorMessage} role="alert">{error}</p>}
    {!naming && <div className="history-actions">
      <button className="secondary" type="button" disabled={busy} onClick={cancel}>Cancel</button>
      <button disabled={busy}>{busy ? 'Saving…' : previous ? 'Save read' : 'Save reread'}</button>
    </div>}
  </form>
}
