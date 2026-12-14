import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Plus, X } from 'lucide-react'
import { saveRead, type CompletedBook, type GuestLibrary } from './catalog'
import { formats, historyOf, ReadingError, type Edition, type Read } from './reading'
import './history.css'

function editionLabel(edition: Edition) {
  return edition.name ? edition.format + ' · ' + edition.name : edition.format
}

function dateLabel(value: string | null) {
  return value?.replace(/^~/, 'Around ') ?? 'Unknown'
}

export function ReadingHistoryDialog({ book, onSaved, exit }: {
  book: CompletedBook
  onSaved: (library: GuestLibrary) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const { editions, reads } = historyOf(book)
  const [editing, edit] = useState<number>()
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
  }, [editing])

  function openEditor(index: number) {
    setNotice('')
    edit(index)
  }

  return <dialog ref={dialog} className="history" aria-labelledby="history-heading"
    onCancel={event => {
      event.preventDefault()
      if (busy) return
      if (editing !== undefined) edit(undefined)
      else exit()
    }}>
    <button className="dismiss" aria-label="Close reading history" disabled={busy} onClick={exit}><X size={20} /></button>
    <h2 id="history-heading" tabIndex={-1} ref={heading}>
      {editing === undefined ? 'Reading history' : editing === reads.length ? 'Add a reread' : 'Edit read ' + (editing + 1)}
    </h2>
    <p className="work"><bdi>{book.title}</bdi> · <bdi>{book.author}</bdi></p>
    {editing === undefined ? <>
      <div role="status">{notice}</div>
      {reads.map((read, i) => <article key={read.id}>
        <div>
          <h3>Read {i + 1}</h3>
          <strong>{editions.filter(e => read.editionIds.includes(e.id)).map(editionLabel).join(' + ') || 'Unknown edition'}</strong>
          <p>Started · {dateLabel(read.started)}</p>
          <p>Finished · {dateLabel(read.finished)}</p>
        </div>
        <button className="secondary" aria-label={'Edit read ' + (i + 1)} onClick={() => openEditor(i)}>Edit</button>
      </article>)}
      <button onClick={() => openEditor(reads.length)}><Plus size={18} aria-hidden />Add a reread</button>
    </> : <ReadEditor book={book} previous={reads[editing] ?? null} busy={busy} setBusy={setBusy}
      cancel={() => edit(undefined)} saved={library => {
        onSaved(library)
        setNotice(editing === reads.length ? 'Reread added.' : 'Read ' + (editing + 1) + ' saved.')
        edit(undefined)
      }} />}
  </dialog>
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
        editionIds: selected,
      }, additions))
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
    <fieldset hidden={naming} disabled={busy}>
      <legend>Reading dates</legend>
      <p id="date-help">Enter a day (2024-03-18), month (2024-03), year (2024) or approximate year (~2024). Leave unknown dates blank.</p>
      <div className="dates">
        <label>Started<input name="started" aria-describedby="date-help" defaultValue={previous?.started ?? ''} /></label>
        <label>Finished<input name="finished" aria-describedby="date-help" defaultValue={previous?.finished ?? ''} /></label>
      </div>
    </fieldset>
    {error && <p ref={errorMessage} role="alert">{error}</p>}
    {!naming && <div className="history-actions">
      <button className="secondary" type="button" disabled={busy} onClick={cancel}>Cancel</button>
      <button disabled={busy}>{busy ? 'Saving…' : previous ? 'Save read' : 'Save reread'}</button>
    </div>}
  </form>
}
