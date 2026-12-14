import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { previewCsv, type GuestLibrary } from './catalog'
import { maxCsvBytes, parseCsv, type ReviewedRow } from './csv'
import type { SavedRead, SourceRecord } from './reconcile'
import { ReadingError } from './reading'
import './history.css'
import './csv.css'

const extraColumns = [
  ['format', 'Format'], ['edition', 'Edition'], ['rating', 'Rating'], ['scale', 'Rating scale'], ['recordId', 'Record ID'],
] as const

type Preview = Awaited<ReturnType<typeof previewCsv>>
type Source = { name: string; text: string; headers: string[] }

export function CsvImport({ onSaved, close }: {
  onSaved: (library: GuestLibrary) => void
  close: (message?: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [source, setSource] = useState<Source>()
  const [preview, setPreview] = useState<Preview>()
  const [selected, setSelected] = useState<number[]>([])
  const [decisions, decide] = useState<Record<number, number>>({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  useLayoutEffect(() => {
    heading.current?.focus()
    body.current!.scrollTop = 0
  }, [preview, source])

  async function choose(file: File) {
    setBusy('Reading file…')
    setSource(undefined)
    setError('')
    try {
      if (file.size > maxCsvBytes) throw new ReadingError('Choose a CSV up to 256 KB.')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      setSource({ name: file.name, text, headers: parseCsv(text).headers })
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Couldn’t read this file. Choose a UTF‑8 CSV.')
    } finally {
      setBusy('')
    }
  }

  async function review(form: HTMLFormElement) {
    if (!source || busy) return
    const fields = new FormData(form)
    setBusy('Checking rows…')
    setError('')
    try {
      setPreview(await previewCsv(source.text, {
        source: String(fields.get('source') ?? '').trim(),
        ...Object.fromEntries(extraColumns.flatMap(([key]) =>
          fields.get(key) ? [[key, Number(fields.get(key))]] : [])),
        title: Number(fields.get('title')), author: Number(fields.get('author')),
        finished: fields.get('finished') === 'none' ? null : Number(fields.get('finished')),
      }))
      decide({})
      setSelected([])
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Couldn’t check your catalog. Try again.')
    } finally {
      setBusy('')
    }
  }

  async function apply() {
    if (!preview || !selected.length || busy) return
    setBusy('Importing…')
    setError('')
    try {
      const { library, added } = await preview.apply(selected, decisions)
      onSaved(library)
      const matched = preview.rows.some(row => selected.includes(row.line) && row.status === 'match')
      close(added && matched ? 'Saved source records. Review or separate them in Reading history.' : added ? `Imported ${added} completed ${added === 1 ? 'book' : 'books'}.` :
        'These books are already in your catalog. Nothing added.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Nothing imported. Free up space and try again.')
    } finally {
      setBusy('')
    }
  }

  const count = (status: ReviewedRow['status']) => preview?.rows.filter(row => row.status === status).length ?? 0
  const matches = count('match')
  return <dialog ref={dialog} className="history csv" aria-labelledby="csv-title"
    onCancel={event => { event.preventDefault(); if (!busy) close() }}>
    <button className="dismiss" aria-label="Close import" disabled={!!busy} onClick={() => close()}>
      <X size={20} aria-hidden />
    </button>
    <h2 ref={heading} tabIndex={-1} id="csv-title">{preview ? 'Review books' : 'Import CSV'}</h2>
    <div className="csv-body" ref={body}>
      <fieldset disabled={!!busy} hidden={!!preview}>
        {!source && <>
          <p>Bring in completed books from a CSV with column headers. Your file stays on this device.</p>
          <p>Up to 500 books · 64 columns · 256 KB · UTF‑8</p>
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
        {source && <form id="csv-map" onSubmit={event => {
          event.preventDefault()
          void review(event.currentTarget)
        }}>
          <label className="source-name">Source name
            <input name="source" placeholder="CSV" />
          </label>
          <p>Use a different name for each log. Reuse it for later exports.</p>
          <h3>Match columns</h3>
          {(['title', 'author', 'finished'] as const).map((field, i) => {
            const match = source.headers.findIndex(name => name.toLowerCase() === field)
            return <label key={field}>{['Title', 'Author', 'Finish date'][i]}
              <select name={field} required defaultValue={match < 0 ? '' : match}>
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
                  <select name={key} defaultValue={match === -1 ? '' : match}>
                    <option value="">{key === 'scale' ? 'Out of 5' : 'Not mapped'}</option>
                    {source.headers.map((name, index) =>
                      <option key={index} value={index}>{index + 1} · {name}</option>)}
                  </select>
                </label>
              })}
            </div>
            <p>Map a record ID only if it identifies one read across exports.</p>
          </details>
        </form>}
      </fieldset>
      {preview && <fieldset disabled={!!busy}>
        <legend>{count('add')} new · {matches ? matches + (matches === 1 ? ' match · ' : ' matches · ') : ''}{count('skip')} skipped · {count('error')} invalid</legend>
        <p>Check only books you finished. {matches
          ? 'The count includes linked rows. Linking keeps the first date and score. Separate records in Reading history.'
          : 'Each new work adds one completion and one unshelved book.'}</p>
        <button className="secondary change-columns" onClick={() => { setError(''); setPreview(undefined) }}>Change columns</button>
        {preview.rows.map(row => <ReviewRow key={row.line} row={row}
          choice={decisions[row.line] ?? row.defaultChoice}
          choose={index => { setError(''); decide({ ...decisions, [row.line]: index }) }}
          checked={selected.includes(row.line)} toggle={checked => {
            setError('')
            setSelected(checked ? [...selected, row.line] : selected.filter(id => id !== row.line))
          }} />)}
      </fieldset>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="history-actions">
      <button className="secondary" disabled={!!busy} onClick={() => close()}>Cancel</button>
      {busy ? <p role="status">{busy}</p> : preview
        ? <button disabled={!selected.length} onClick={apply}>Import selected ({selected.length})</button>
        : source && <button form="csv-map">Review rows</button>}
    </div>
  </dialog>
}

function ReviewRow({ row, choice, choose, checked, toggle }: {
  row: ReviewedRow
  choice?: number
  choose: (index: number) => void
  checked: boolean
  toggle: (checked: boolean) => void
}) {
  const { line, title, author, status, reason, finished, choices } = row
  const label = { add: 'New', match: 'Match', skip: 'Skipped', error: 'Invalid' }[status]
  const option = choice === undefined ? undefined : choices?.[choice]
  const reads = choices?.filter(item => item.readId) ?? []
  const confirm = (status === 'add' || choices) && <label className="confirm-row">
    <input type="checkbox" checked={checked} disabled={!!choices && !option}
      aria-label={`I finished this book · Row ${line} · ${title}`}
      onChange={event => toggle(event.target.checked)} />
    I finished this book
  </label>
  // Incoming details stay together; options and confirmation form a second
  // group so a tall saved read cannot spread the details apart.
  return <div className={'csv-row ' + status}>
    <div className="incoming">
      <strong>Row {line} · {label}{row.source && <> · <bdi>{row.source}</bdi></>}</strong>
      <div><bdi>{title || '—'}</bdi> · <bdi>{author || '—'}</bdi></div>
      <p>{finished?.trim() ? <>Finished · <bdi className="together">{finished}</bdi></> : 'Unknown finish date'}</p>
      {row.recordId && <p>Record ID · <bdi>{row.recordId}</bdi></p>}
      {row.format && <p>{row.format}{row.edition && <> · <bdi>{row.edition}</bdi></>}</p>}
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
        <label>Save row {line} as
          <select value={choice ?? ''} onChange={e => choose(Number(e.target.value))}>
            <option disabled value="">Choose how to save</option>
            {choices.map(({ label, readId }, i) => <option key={i} value={i}>{readId ? 'Link to ' + label : label}</option>)}
          </select>
        </label>
        {option?.read && reads.length > 1 && <p>{option.label} shows <DateText date={option.read.finished} /></p>}
        {option?.linkToFirst && <p>Keep both records as one completion. Select row {option.afterLine} too.</p>}
        {option && !option.readId && !option.linkToFirst && <p>{option.workId || option.afterLine
          ? 'Add a completion to the same work.' : 'Add a new work and one completion.'}</p>}
      </div>
      {confirm}
    </div> : confirm}
  </div>
}

// Keep dates and scores whole on narrow screens unless wider than the row.
function KeepDates({ text }: { text: string }) {
  return text.split(/(\(?\d{4}-\d{2}-\d{2}\)?[.,;:]?)/).map((part, i) =>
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
