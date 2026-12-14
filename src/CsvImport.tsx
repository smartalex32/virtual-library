import { useLayoutEffect, useRef, useState } from 'react'
import { FileUp, X } from 'lucide-react'
import { previewCsv, type GuestLibrary } from './catalog'
import { maxCsvBytes, parseCsv } from './csv'
import { ReadingError } from './reading'
import './history.css'
import './csv.css'

type Preview = Awaited<ReturnType<typeof previewCsv>>
type Source = { name: string; text: string; headers: string[] }
type Props = { onSaved: (library: GuestLibrary) => void }

export function CsvImport({ onSaved }: Props) {
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState('')
  return <>
    <button className="secondary" aria-haspopup="dialog" onClick={() => {
      setNotice('')
      setOpen(true)
    }}><FileUp size={18} aria-hidden />Import CSV</button>
    <span aria-live="polite">{notice}</span>
    {open && <ImportDialog onSaved={onSaved} close={message => {
      setOpen(false)
      setNotice(message ?? '')
    }} />}
  </>
}

function ImportDialog({ onSaved, close }: Props & { close: (message?: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [source, setSource] = useState<Source>()
  const [preview, setPreview] = useState<Preview>()
  const [selected, setSelected] = useState<number[]>([])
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
      setError(cause instanceof ReadingError ? cause.message : 'Couldn’t read this file. Choose a UTF-8 CSV.')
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
        title: Number(fields.get('title')), author: Number(fields.get('author')),
        finished: fields.get('finished') === 'none' ? null : Number(fields.get('finished')),
      }))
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
      const { library, added } = await preview.apply(selected)
      onSaved(library)
      close(added ? `Imported ${added} completed ${added === 1 ? 'book' : 'books'}.` :
        'These books are already in your catalog. Nothing added.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Nothing imported. Free up space and try again.')
    } finally {
      setBusy('')
    }
  }

  const count = (status: Preview['rows'][number]['status']) => preview?.rows.filter(row => row.status === status).length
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
          <p>Up to 500 books · 64 columns · 256 KB · UTF-8</p>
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
          <p>Use YYYY-MM-DD, YYYY-MM, YYYY or ~YYYY. Leave unknown dates blank or write “unknown”.</p>
        </form>}
      </fieldset>
      {preview && <fieldset disabled={!!busy}>
        <legend>{count('add')} new · {count('skip')} skipped · {count('error')} invalid</legend>
        <p>Check only books you finished. Each adds one completion and one unshelved book.</p>
        <button className="secondary change-columns" onClick={() => { setError(''); setPreview(undefined) }}>Change columns</button>
        {preview.rows.map(({ line, title, author, status, reason, finished }) =>
          <div key={line} className={'csv-row ' + status}>
            <strong>Row {line} · {status === 'add' ? 'New' : status === 'skip' ? 'Skipped' : 'Invalid'}</strong>
            <div><bdi>{title || '—'}</bdi> · <bdi>{author || '—'}</bdi></div>
            <p>{finished ? <>Finished · <bdi>{finished}</bdi></> : 'Unknown finish date'}</p>
            {reason ? <p>{reason}</p> : <label>
              <input type="checkbox" checked={selected.includes(line)}
                aria-label={`I finished this book · Row ${line} · ${title}`}
                onChange={event => setSelected(event.target.checked
                  ? [...selected, line] : selected.filter(id => id !== line))} />
              I finished this book
            </label>}
          </div>)}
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
