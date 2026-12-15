import { audibleHeaderError, isAudible } from './audible'
import { isStoryGraph } from './storygraph'
import { StoryGraphDetails } from './StoryGraphDetails'
import { isGoodreads } from './goodreads'
import { GoodreadsDetails } from './GoodreadsDetails'
import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  applyStagedCsv, discardCsv, importStatus, previewImportUndo, saveCsvSelection, stageCsv, type resumeCsv, type GuestLibrary,
} from './catalog'
import { maxCsvBytes, type Csv, type Mapping, proposedRating, type ReviewedRow } from './csv'
import type { Score } from './importRatings'
import type { SavedRead, SourceRecord } from './reconcile'
import { ReadingError, listState } from './reading'
import './history.css'
import './csv.css'

const extraColumns = [
  ['format', 'Format'], ['edition', 'Edition'], ['rating', 'Rating'], ['scale', 'Rating scale'], ['recordId', 'Record ID'],
] as const

type Preview = Awaited<ReturnType<typeof resumeCsv>>
type Ticket = Preview['ticket']
type Source = { name: string; csv: Csv; mapping?: Mapping; headers: string[]; provider?: 'StoryGraph' | 'Goodreads' | 'Audible' }

export function CsvImport({ onSaved, close }: {
  onSaved: (library: GuestLibrary) => void
  close: (message?: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [source, setSource] = useState<Source>()
  const provider = source?.provider
  const audible = provider === 'Audible'
  const unsupported = audible && source && audibleHeaderError(source.headers)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const storygraph = provider === 'StoryGraph'
  const [preview, setPreview] = useState<Preview>()
  const [selected, setSelected] = useState<number[]>([])
  const [decisions, decide] = useState<Record<number, number>>({})
  const [busy, setBusy] = useState('Opening imports…')
  const [error, setError] = useState('')
  const [status, setStatus] = useState<Awaited<ReturnType<typeof importStatus>>>()
  const [undo, setUndo] = useState<Awaited<ReturnType<typeof previewImportUndo>>>()
  const undoButton = useRef<HTMLButtonElement | null>(null)
  const [ticket, setTicket] = useState<Ticket>()
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const worker = useRef<Worker | null>(null)

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    importStatus().then(setStatus, () => setError('Couldn’t open your imports. Close and try again.'))
      .finally(() => setBusy(''))
    return () => {
      worker.current?.terminate()
      modal.close()
    }
  }, [])
  useLayoutEffect(() => {
    if (!undo && undoButton.current) {
      undoButton.current.focus()
      undoButton.current = null
      return
    }
    heading.current?.focus()
    body.current!.scrollTop = 0
  }, [preview, source, !!progress, undo])

  async function reviewUndo(batchId: string, button: HTMLButtonElement) {
    setBusy('Checking this import…')
    setError('')
    try {
      const plan = await previewImportUndo(batchId)
      undoButton.current = button
      setUndo(plan)
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Couldn’t open this import. Try again.')
    } finally {
      setBusy('')
    }
  }

  const conflicts = undo?.items.filter(item => item.conflict) ?? []
  const changes = undo?.items.filter(item => !item.conflict) ?? []
  async function confirmUndo() {
    if (!undo || busy || !changes.length) return
    setError('')
    setBusy('Undoing import…')
    try {
      onSaved(await undo.apply())
      close(conflicts.length ? 'Saved changes. Open Import history to review the books kept.' : 'Import undone.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Nothing changed. Free up space and try again.')
    } finally {
      setBusy('')
    }
  }

  function stopWorker() {
    worker.current?.terminate()
    worker.current = null
    setProgress(undefined)
    setBusy('')
  }

  function start(request: { file: File } | { ticket: Ticket }) {
    const fail = (message: string) => {
      stopWorker()
      setError(message)
    }
    setError('')
    try {
      const job = new Worker(new URL('./csv.worker.ts', import.meta.url), { type: 'module' })
      worker.current = job
      job.onerror = () => fail('Couldn’t start the CSV reader. Reopen Import CSV to try again.')
      job.onmessage = ({ data }) => {
        if (worker.current !== job) return
        if (data.error) return fail(data.error)
        if (data.total) return setProgress({ done: data.done, total: data.total })
        stopWorker()
        if ('file' in request) {
          const csv: Csv = data.csv
          const { headers } = csv
          const provider = isStoryGraph(headers) ? 'StoryGraph' : isGoodreads(headers) ? 'Goodreads'
            : isAudible(headers) ? 'Audible' : undefined
          setSource({ name: request.file.name, csv, headers, provider })
        } else {
          const review: Preview = data.preview
          const { name, csv, mapping } = review
          const provider = typeof mapping === 'string'
            ? ({ audible: 'Audible', goodreads: 'Goodreads', storygraph: 'StoryGraph' } as const)[mapping] : undefined
          setSource({ name, csv, headers: csv.headers, provider, mapping: typeof mapping === 'string' ? undefined : mapping })
          setPreview(review)
          decide(review.decisions)
          setSelected(review.selected)
          if (review.changed) setError('Your catalog changed. Review the matches and select your rows again.')
          setSearch('')
          setFilter('all')
        }
      }
      job.postMessage(request)
    } catch {
      fail('Couldn’t open the CSV reader. Try again.')
    }
  }

  function choose(file: File) {
    setSource(undefined)
    if (file.size > maxCsvBytes) return setError('Choose a CSV up to 256 KB.')
    setBusy('Reading file…')
    start({ file })
  }

  function resume(id: Ticket, done: number, total: number) {
    setTicket(id)
    setBusy('Checking rows…')
    setProgress({ done, total })
    start({ ticket: id })
  }

  async function review(form: HTMLFormElement) {
    if (!source || busy) return
    const fields = new FormData(form)
    setBusy('Saving file…')
    setError('')
    try {
      const id = await stageCsv(source.name, source.csv, audible ? 'audible' : storygraph ? 'storygraph' : provider ? 'goodreads' : {
        source: String(fields.get('source') ?? '').trim(),
        ...Object.fromEntries(extraColumns.flatMap(([key]) =>
          fields.get(key) ? [[key, Number(fields.get(key))]] : [])),
        title: Number(fields.get('title')), author: Number(fields.get('author')),
        finished: fields.get('finished') === 'none' ? null : Number(fields.get('finished')),
      })
      resume(id, 0, source.csv.records.length)
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Couldn’t save this file. Free up space and try again.')
      setBusy('')
    }
  }

  async function discard(action: 'close' | 'remap' | 'discard') {
    stopWorker()
    const draft = ticket ?? (action === 'discard' ? status?.pending : undefined)
    if (!draft) return close()
    setBusy('Removing file…')
    setError('')
    try {
      await discardCsv(draft)
      if (action === 'close') return close()
      setTicket(undefined)
      setPreview(undefined)
      setStatus(previous => previous && { ...previous, pending: undefined })
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Couldn’t remove the file. Try again.')
    } finally {
      setBusy('')
    }
  }

  async function pause() {
    stopWorker()
    if (!preview) return close('Review paused. Open Import CSV to resume.')
    setBusy('Saving selections…')
    try {
      await saveCsvSelection(preview, selected, decisions, false)
      close('Review saved. Open Import CSV to resume.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Couldn’t save your selections. Free up space and try again.')
      setBusy('')
    }
  }

  async function apply() {
    if (!preview || !selected.length || busy) return
    setBusy('Importing…')
    setError('')
    try {
      const confirmed = await saveCsvSelection(preview, selected, decisions, true)
      setTicket(confirmed)
      setPreview({ ...preview, ticket: confirmed })
      const { library, added, updated } = await applyStagedCsv(confirmed)
      onSaved(library)
      const matched = preview.rows.some(row => selected.includes(row.selectionId) && row.status === 'match')
      if (provider && (added || updated)) {
        close(`Saved your ${provider} selection. Only finished books count as completions.`)
        return
      }
      close(updated ? 'Saved your selected changes. See past ratings in Reading history.' :
        added && matched ? 'Saved source records. Review or separate them in Reading history.' : added ? `Imported ${added} completed ${added === 1 ? 'book' : 'books'}.` :
        'These books are already in your catalog. Nothing added.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Nothing imported. Free up space and try again.')
    } finally {
      setBusy('')
    }
  }

  function toggleRow(line: number, checked: boolean) {
    setError('')
    setSelected(checked ? [...selected, line] : selected.filter(id => id !== line))
  }

  const count = (status: ReviewedRow['status']) => preview?.rows.filter(row => row.status === status).length ?? 0
  const matches = count('match')
  const updates = count('update')
  const query = search.trim().toLowerCase()
  const visible = preview?.rows.filter(row => {
    if (!audible) return true
    if (query && ![row.title, row.author].some(value => value.toLowerCase().includes(query))) return false
    if (filter === 'selected') return selected.includes(row.selectionId)
    if (filter === 'all') return true
    return (row.status === 'add' || row.status === 'match') && row.audible?.marked === (filter === 'finished')
  }) ?? []
  // Keep matches individual. Never mix unconfirmed purchases into a bulk
  // selection of titles marked finished, even when viewing all records.
  const additions = visible.filter(row => (row.status === 'add' || row.status === 'list') &&
    (!audible || filter === 'unconfirmed' || (filter !== 'selected' && row.audible?.marked))).map(row => row.selectionId)
  const hiddenCount = selected.length - visible.filter(row => selected.includes(row.selectionId)).length
  const allNew = additions.every(line => selected.includes(line))
  const checkedRows = preview?.rows.filter(row => selected.includes(row.selectionId)) ?? []
  const pending = !source && !preview && status?.pending
  const locked = !!busy && !progress && busy !== 'Reading file…'
  function dismiss() {
    if (locked) return
    if (preview && !error) void pause()
    else close()
  }
  return <dialog ref={dialog} className="history csv" aria-labelledby="csv-title"
    onCancel={event => { event.preventDefault(); dismiss() }}>
    <button className="dismiss" aria-label="Close import" disabled={locked} onClick={dismiss}>
      <X size={20} aria-hidden />
    </button>
    <h2 ref={heading} tabIndex={-1} id="csv-title">{undo ? 'Preview undo' : preview ? 'Review books' : progress ? 'Checking rows' : 'Import CSV'}</h2>
    <div className="csv-body" ref={body}>
      {undo && <section className="undo-preview">
        <h3><bdi>{undo.receipt.source}</bdi></h3>
        <p>{new Date(undo.receipt.date).toLocaleString()}</p>
        <p className="undo-summary">{changes.length
          ? <>Undo changes to {changes.length} {changes.length === 1 ? 'book' : 'books'}.{conflicts.length > 0 && ' Books kept for review will stay unchanged.'}</>
          : 'All remaining books need review. Nothing will change.'}</p>
        {!!changes.length && !!conflicts.length && <button className="secondary jump-changes" onClick={() => {
          const target = body.current?.querySelector<HTMLElement>('#undo-changes')
          target?.focus()
          target?.scrollIntoView({ block: 'start' })
        }}>View proposed changes ↓</button>}
        {!!conflicts.length && <div className="undo-kept">
          <h3>Kept for review ({conflicts.length})</h3>
          <p>Check these books in your library before trying again.</p>
          {conflicts.map((item, i) => <div key={i}>
            <strong><bdi>{item.title}</bdi> · <bdi>{item.author}</bdi></strong>
            <p>{item.conflict}</p>
          </div>)}
        </div>}
        {!!changes.length && <h3 tabIndex={-1} id="undo-changes">Proposed changes</h3>}
        {changes.map((item, i) => <div className="undo-book" key={i}>
          <strong><bdi>{item.title}</bdi> · <bdi>{item.author}</bdi></strong>
          {item.details.map((detail, j) => <p key={j}><KeepDates text={detail} /></p>)}
        </div>)}
      </section>}
      {progress && <div className="csv-progress">
        <strong><bdi>{source?.name ?? status?.pending?.name}</bdi></strong>
        <progress aria-label="Rows checked" value={progress.done} max={progress.total} />
        <p role="status">{progress.done} of {progress.total} rows checked</p>
        <p>Pause to keep this file on your device, or cancel to remove it. Your library hasn’t changed.</p>
      </div>}
      {pending && !progress && <section className="pending-file">
        <h3>{pending.confirmed ? 'Import interrupted' : 'Review in progress'}</h3>
        <strong><bdi>{pending.name}</bdi></strong>
        <p>{pending.processed} of {pending.total} rows checked{pending.count ? ' · ' + pending.count + ' selected' : ''}</p>
        <p>{pending.confirmed ? 'Review your saved selection and retry the import.' : 'Your file is saved on this device. Nothing has been imported.'}</p>
        <div>
          <button disabled={!!busy} onClick={() => resume(pending, pending.processed, pending.total)}>Resume review</button>
          <button className="secondary" disabled={!!busy} onClick={() => discard('discard')}>Discard file</button>
        </div>
      </section>}
      <fieldset disabled={!!busy || !status} hidden={!!undo || !!preview || !!pending || !!progress || !!ticket}>
        {!source && <>
          <p className="csv-intro">Choose a StoryGraph, Goodreads or Audible CSV, or your own log with column headers. This device keeps the full file during review until you import or cancel.</p>
          <p className="csv-intro">Up to 500 books · 64 columns · <span className="together">256 KB</span> · UTF‑8</p>
        </>}
        <input type="file" hidden ref={picker} accept=".csv,text/csv" onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void choose(file)
        }} />
        <div className="csv-file">
          <button className="secondary" onClick={() => picker.current?.click()}>
            {source ? 'Change file' : 'Choose CSV'}
          </button>
          <bdi>{source?.name}</bdi>
        </div>
        {!source && !!status?.receipts.length && <details className="import-log" onToggle={event => {
          if (event.currentTarget.open) event.currentTarget.scrollIntoView({ block: 'start' })
        }}>
          <summary>Import history ({status.receipts.length})</summary>
          {status.receipts.map(item => <div key={item.batchId}>
            <strong><bdi>{item.source}</bdi></strong>
            <p>{new Date(item.date).toLocaleString()}</p>
            <p><span className="together">{item.added} added · {item.updated} updated</span>{' '}
              <span className="together">({item.total} {item.total === 1 ? 'row' : 'rows'} in file)</span></p>
            {item.undo?.remaining === 0 ? <p className="score">Undone</p> : <>
              {item.undo && <p>Partly undone · {item.undo.remaining} kept for review</p>}
              <button className="secondary" onClick={event => reviewUndo(item.batchId, event.currentTarget)}
                aria-label={'Preview undo · ' + item.source + ' · ' + new Date(item.date).toLocaleString()}>
                Preview undo
              </button>
            </>}
          </div>)}
        </details>}
        {source && <form id="csv-map" onSubmit={event => {
          event.preventDefault()
          void review(event.currentTarget)
        }}>
          {audible ? <>
            <h3>Audible library</h3>
            {unsupported ? <p role="alert">{unsupported}</p> : <>
              <p>Check which audiobooks you finished. A purchase or 100% progress alone leaves a title unconfirmed.</p>
              <p>Finish dates stay unknown. Purchase dates are kept separately.</p>
            </>}
            <button type="button" className="secondary" onClick={() => {
              setError('')
              setSource({ ...source, provider: undefined })
            }}>
              Map as a generic CSV
            </button>
          </> : storygraph ? <>
            <h3>StoryGraph library</h3>
            <p>Review each read separately. The star rating goes to the latest read. Unfinished books stay on your reading list.</p>
            <p>Check up to 500 entries including rereads. Reviews and tags stay out of your catalog.</p>
          </> : provider ? <>
            <h3>Goodreads library</h3>
            <p>Review finished books and reading list entries by exclusive shelf. Only “read” counts as finished.</p>
            <p>Dates keep their original precision. Reviews and private notes stay out of your catalog.</p>
          </> : <>
          <label className="source-name">Source name
            <input name="source" defaultValue={source.mapping?.source} placeholder="CSV" />
          </label>
          <p>Use a different name for each log. Reuse it for later exports.</p>
          <h3>Match columns</h3>
          {(['title', 'author', 'finished'] as const).map((field, i) => {
            const match = source.headers.findIndex(name => name.toLowerCase() === field)
            return <label key={field}>{['Title', 'Author', 'Finish date'][i]}
              <select name={field} required defaultValue={source.mapping ? source.mapping[field] ?? 'none' : match < 0 ? '' : match}>
                <option disabled value="">Choose a column</option>
                {field === 'finished' && <option value="none">No date column</option>}
                {source.headers.map((name, index) =>
                  <option key={index} value={index}>{index + 1} · {name}</option>)}
              </select>
            </label>
          })}
          <p>Use YYYY‑MM‑DD, YYYY‑MM, YYYY or ~YYYY. Leave unknown dates blank or write “unknown”.</p>
          <details open={source.headers.some(name => ['format', 'edition', 'rating'].includes(name.toLowerCase()))}>
            <summary>Editions, ratings and record IDs</summary>
            <p>Use Print, Ebook or Audiobook. Include an edition name or ISBN to match exact editions.</p>
            <div className="optional-columns">
              {extraColumns.map(([key, label]) => {
                const match = source.headers.findIndex(name => name.toLowerCase() === key.toLowerCase())
                return <label key={key}>{label}
                  <select name={key} defaultValue={source.mapping ? source.mapping[key] ?? '' : match === -1 ? '' : match}>
                    <option value="">{key === 'scale' ? 'Out of 5' : 'Not mapped'}</option>
                    {source.headers.map((name, index) =>
                      <option key={index} value={index}>{index + 1} · {name}</option>)}
                  </select>
                </label>
              })}
            </div>
            <p>Map a record ID only if it identifies one read across exports.</p>
          </details>
          </>}
        </form>}
      </fieldset>
      {preview && <fieldset disabled={!!busy}>
        <legend>{updates > 0 && <>{updates} {updates === 1 ? 'update' : 'updates'} · </>}
          {!!count('list') && <><span className="together">{count('list')} for reading list ·</span> </>}
          <span className="together">{count('add')} {provider && !audible ? 'finished' : 'new'} ·</span> {matches ? matches + (matches === 1 ? ' match · ' : ' matches · ') : ''}
          <span className="together">{count('skip')} skipped ·</span> <span className="together">{count('error')} invalid</span></legend>
        {preview.csv.records.length >= 50 && <p>{preview.csv.records.length} rows checked</p>}
        {updates > 0 && <p>Choose which source ratings to update. Your other details stay the same.</p>}
        {provider && !!count('list') && <p>Reading list entries start at 0% and stay off shelves.</p>}
        {audible && <>
          <p>Choose “Unconfirmed” to review purchases in bulk. Uncheck any exceptions before importing.{!!matches && ' Review matches individually.'}</p>
          <div className="audible-filters">
            <label>Title or author
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search audiobooks" />
            </label>
            <label>Show
              <select value={filter} onChange={e => setFilter(e.target.value)}>
                <option value="all">All rows</option>
                <option value="unconfirmed">Unconfirmed</option>
                <option value="finished">Marked finished</option>
                <option value="selected">Selected</option>
              </select>
            </label>
          </div>
          <p aria-live="polite">{visible.length ? 'Showing ' + visible.length + ' of ' + preview.rows.length : 'No results'}
            {hiddenCount > 0 && <> · {hiddenCount} selected outside this view</>}</p>
        </>}
        {!audible && (!!matches || !!count('add')) && <p>{storygraph
          ? 'Select each read you want to count. Rereads share one book.'
          : provider
          ? 'Each new “read” book counts as one completion.'
          : 'Check only books you finished.'} {matches
          ? 'The count includes linked rows. Linking keeps the first date and score unless you select a rating update. Separate records in Reading history.'
          : !provider && 'Each new work adds one completion and one unshelved book.'}</p>}
        {provider && additions.length > (audible ? 0 : 1) && <button className="secondary select-new" onClick={() => {
          setError('')
          setSelected(allNew ? selected.filter(line => !additions.includes(line)) : [...new Set([...selected, ...additions])])
        }}>{audible
          ? allNew ? 'Clear these selections' : filter === 'unconfirmed' ? 'Mark as finished' : 'Select marked finished'
          : (allNew ? 'Clear new ' : 'Select all new ') + (storygraph ? 'entries' : 'books')} ({additions.length})</button>}
        <button className="secondary change-columns" onClick={() => discard('remap')}>{provider ? 'Back to file' : 'Change columns'}</button>
        <button className="secondary change-columns" onClick={pause}>Save &amp; close</button>
        {!!preview.missing.length && <details className="absent">
          <summary>Missing from this file ({preview.missing.length})</summary>
          <p>These records stay in your library. Nothing will be removed.</p>
          <ul>{preview.missing.map((item, i) => <li key={i}>
            <bdi>{item.title}</bdi> by <bdi>{item.author}</bdi>
            <p><bdi>{item.source ?? 'CSV'}</bdi> · <DateText date={item.finished} /> · <ScoreText value={item} /></p>
            {item.recordId && <p>Record ID · <bdi>{item.recordId}</bdi></p>}
          </li>)}</ul>
        </details>}
        {visible.map(row => row.update ? <RatingUpdate key={row.selectionId} row={row}
          result={proposedRating(row, checkedRows, decisions)} checked={selected.includes(row.selectionId)}
          toggle={checked => toggleRow(row.selectionId, checked)} /> : <ReviewRow key={row.selectionId} row={row}
          choice={decisions[row.selectionId] ?? row.defaultChoice}
          choose={index => { setError(''); decide({ ...decisions, [row.selectionId]: index }) }}
          checked={selected.includes(row.selectionId)} toggle={checked => toggleRow(row.selectionId, checked)} />)}
      </fieldset>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="history-actions">
      <button className="secondary" disabled={locked} onClick={() => {
        if (!undo) return discard('close')
        setError('')
        setUndo(undefined)
      }}>{pending && !ticket ? 'Close' : 'Cancel'}</button>
      {progress ? <button onClick={pause}>Pause review</button> : busy ? <p role="status">{busy}</p> : undo
        ? !!changes.length && <button onClick={confirmUndo}>{conflicts.length ? 'Undo changes' : 'Undo import'}</button>
        : preview
        ? <button disabled={!selected.length} onClick={apply}>Import selected ({selected.length})</button>
        : ticket && !pending ? <button onClick={() => discard('remap')}>Back to file</button>
        : source && !unsupported && <button form="csv-map">Review rows</button>}
    </div>
  </dialog>
}

function reviewLabel(row: ReviewedRow) {
  const data = row.storygraph
  return 'Row ' + row.line + (data && Number(data.count) > 1 && row.status !== 'error' ? ' · Read ' + data.ordinal + ' of ' + data.count : '')
}

function ReviewRow({ row, choice, choose, checked, toggle }: {
  row: ReviewedRow
  choice?: number
  choose: (index: number) => void
  checked: boolean
  toggle: (checked: boolean) => void
}) {
  const { title, author, status, reason, finished, choices } = row
  const rowLabel = reviewLabel(row)
  const label = { list: 'Reading list', add: 'New', update: 'Update', match: 'Match', skip: 'Skipped', error: 'Invalid' }[status]
  const option = choice === undefined ? undefined : choices?.[choice]
  const reads = choices?.filter(item => item.readId) ?? []
  const state = listState(row)
  const action = state ? 'Save as ' + (state === 'planned' ? 'planned' : state === 'reading' ? 'reading' : 'abandoned')
    : 'I finished this book'
  const confirm = (status === 'list' || status === 'add' || choices) && <label className="confirm-row">
    <input type="checkbox" checked={checked} disabled={!!choices && !option}
      aria-label={`${action} · ${rowLabel} · ${title}`}
      onChange={event => toggle(event.target.checked)} />
    {action}
  </label>
  // Incoming details stay together; options and confirmation form a second
  // group so a tall saved read cannot spread the details apart.
  return <div className={'csv-row ' + status + (row.goodreads || row.storygraph || row.audible ? ' provider' : '')}>
    <div className="incoming">
      <strong>{rowLabel} · {label}{row.source && <> · <bdi>{row.source}</bdi></>}</strong>
      <div><bdi>{title || '—'}</bdi> · <bdi>{author || '—'}</bdi></div>
      {row.audible && status !== 'error' && <>
        <p className="audible-status">{row.audible.marked ? 'Marked finished' : 'Unconfirmed'}</p>
        {row.audible.purchased && <p>Purchased · <bdi>{row.audible.purchased}</bdi></p>}
      </>}
      {row.goodreads && <GoodreadsDetails data={row.goodreads} />}
      {row.storygraph && <StoryGraphDetails data={row.storygraph} invalid={status === 'error'} />}
      {row.storygraph && (status === 'error' || row.storygraph.status !== 'read') ? null
        : row.goodreads && row.goodreads.shelf !== 'read'
        ? row.goodreads.rawDate && <p>Date Read · <bdi>{row.goodreads.rawDate}</bdi></p>
        : <p>{finished?.trim() ? <>Finished · <bdi className="together">{finished}</bdi></> : 'Unknown finish date'}</p>}
      {row.recordId && <p>Record ID · <bdi>{row.recordId}</bdi></p>}
      {row.storygraph?.binding && !row.format && <p>Format · <bdi>{row.storygraph.binding}</bdi></p>}
      {row.format && <p>{row.format}{!row.goodreads && !row.storygraph && row.edition && <> · <bdi>{row.edition}</bdi></>}</p>}
      {row.rating && <p>Original rating · <span className="together">{row.rating} / {row.scale}</span></p>}
      {reason && <p className="match-reason"><KeepDates text={reason} /></p>}
    </div>
    {choices ? <div className="match-side">
      <div className="match-options">
        {reads.length === 1 && <SavedReadSummary label="Saved read 1" read={reads[0].read!} />}
        {reads.length > 1 && <details>
          <summary>Compare saved reads ({reads.length})</summary>
          {reads.map(item => <SavedReadSummary key={item.label} label={item.label} read={item.read!} />)}
        </details>}
        <label>Save {rowLabel.toLowerCase()} as
          <select value={choice ?? ''} onChange={e => choose(Number(e.target.value))}>
            <option disabled value="">Choose how to save</option>
            {choices.map(({ label, readId }, i) => <option key={i} value={i}>{readId ? 'Link to ' + label : label}</option>)}
          </select>
        </label>
        {option?.read && reads.length > 1 && <p>{option.label} shows <DateText date={option.read.finished} /></p>}
        {option?.linkSelection && <p>Keep both records as one completion. Select {row.storygraph ? 'the matching read in ' : ''}row {option.afterLine} too.</p>}
        {option && !state && !option.readId && !option.linkSelection && <p>{option.workId || option.afterLine
          ? 'Add a completion to the same work.' : 'Add a new work and one completion.'}</p>}
      </div>
      {confirm}
    </div> : confirm}
  </div>
}

// Keep dates and scores whole on narrow screens unless wider than the row.
function KeepDates({ text }: { text: string }) {
  return text.split(/(\(?\d{4}-\d{2}-\d{2}\)?[.,;:]?|\d(?:\.\d+)? \/ 5\.?)/).map((part, i) =>
    i % 2 ? <span key={i} className="together">{part}</span> : part)
}

// Closing punctuation travels with the date rather than starting a line.
function DateText({ date, end = '' }: { date: string | null; end?: string }) {
  return date ? <span className="together"><bdi>{date}</bdi>{end}</span> : <>Unknown date{end}</>
}

// Each separator stays after the value before it, so a wrapped line never
// starts with “·”. A no-break space is not enough after a date's box.
function sourceText({ name, finished, edition }: SourceRecord) {
  return <><bdi>{name}</bdi>{'\u00a0· '}<DateText date={finished} end={edition ? '\u00a0·' : ''} />
    {edition && <> <bdi>{edition}</bdi></>}</>
}

// The displayed finish date belongs to the read. A matching record keeps its
// own date, which can differ, so label the two separately.
function SavedReadSummary({ label, read }: { label: string; read: SavedRead }) {
  const { finished, editions, rating, sources, matched } = read
  return <section className="saved-read" aria-label={label}>
    <b>{label}</b>
    <dl>
      <div><dt>Shown finish date</dt><dd><DateText date={finished} /></dd></div>
      <div><dt>Edition</dt><dd><bdi>{editions || 'Unknown edition'}</bdi></dd></div>
      <div><dt>Rating</dt><dd>{rating ? <span className="together">{rating}</span> : 'Unrated'}</dd></div>
      <div><dt>Source records</dt><dd>{sources.map((source, i) =>
        <span key={i} className="source-record">{sourceText(source)}</span>)}</dd></div>
    </dl>
    {matched && <p className="matched-record">
      <b>Matching record</b> {sourceText(matched)}
      {matched.finished !== finished && <><br />Linking keeps the shown finish date, <DateText date={finished} end="." /></>}
    </p>}
  </section>
}

function ScoreText({ value }: { value: Score }) {
  return value.rating ? <span className="together"><bdi>{value.rating}</bdi> / <bdi>{value.scale}</bdi></span> : <>Unrated</>
}

function RatingUpdate({ row, result, checked, toggle }: {
  row: ReviewedRow
  result: ReturnType<typeof proposedRating>
  checked: boolean
  toggle: (value: boolean) => void
}) {
  const { state, index, readNumber, finished } = row.update!
  const display = (score: number | null) => score === null ? 'Unrated' : score + ' / 5'
  return <div className="csv-row match update">
    <div className="incoming">
      <strong>{reviewLabel(row)} · Update · <bdi>{row.source ?? 'CSV'}</bdi></strong>
      <div><bdi>{row.title}</bdi> by <bdi>{row.author}</bdi></div>
      <p>Read {readNumber} · <DateText date={finished} /></p>
      {row.recordId && <p>Record ID · <bdi>{row.recordId}</bdi></p>}
      {row.goodreads && <GoodreadsDetails data={row.goodreads} />}
      {row.storygraph && <>
        <StoryGraphDetails data={row.storygraph} />
        <p>Source finish · <DateText date={row.finished} /></p>
      </>}
      <p>Saved source rating <ScoreText value={state.scores[index]} /></p>
      <p>Incoming rating <ScoreText value={row} /></p>
      {state.scores.map((source, i) => i !== index &&
        <p key={i}>Other source · <bdi>{source.source}</bdi> · <ScoreText value={source} /></p>)}
    </div>
    <div className="match-side">
      <div className="match-options" aria-live="polite">
        <strong>{result.score === state.current ? 'Keep' : 'Change to'} <span className="together">{display(result.score)}</span></strong>
        {result.score !== state.current && <p>Currently <span className="together">{display(state.current)}</span></p>}
        {state.preferred && <p>Preferred source · <bdi>{state.preferred}</bdi></p>}
        {!result.usedPreference && <p>{result.reason}</p>}
        {state.override && <p>Only the source record changes to <ScoreText value={row} />.</p>}
      </div>
      <label className="confirm-row">
        <input type="checkbox" checked={checked} aria-label={`Update source rating · ${reviewLabel(row)} · ${row.title}`}
          onChange={event => toggle(event.target.checked)} />
        Update source rating
      </label>
    </div>
  </div>
}
