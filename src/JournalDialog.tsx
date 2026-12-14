import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { LockKeyhole, PenLine, Quote, X } from 'lucide-react'
import { saveNote, type CatalogBook, type GuestLibrary } from './catalog'
import { attachments, referenceKinds, type Attachment, type JournalEntry, type Passage } from './journal'
import { dateLabel, editionLabel, historyOf, ReadingError } from './reading'
import { Quotation } from './Quotation'
import './history.css'
import './journal.css'

type Editor = { book: CatalogBook; entry: JournalEntry | null; quote: boolean }

const examples = {
  Page: '42 or 42–45', Chapter: 'The Crossing', 'Ebook location': '1240–1256',
  Percentage: '37.5', Timestamp: '1:12:30', Custom: 'Inside the cover',
}

function PassageFields({ book, entry }: Pick<Editor, 'book' | 'entry'>) {
  const editions = book.completed ? historyOf(book).editions : []
  const [kind, setKind] = useState<Passage['kind']>(entry?.passage?.kind ?? 'Page')
  return <>
    <label>Edition
      <select name="target" required defaultValue={entry?.target ?? (editions.length === 1 ? 'edition:' + editions[0].id : '')}>
        <option value="" disabled>Choose an edition</option>
        {editions.map(edition => <option key={edition.id} value={'edition:' + edition.id}>{editionLabel(edition)}</option>)}
      </select>
    </label>
    <div className="reference-fields">
      <label>Location
        <select name="kind" value={kind} onChange={e => setKind(e.target.value as Passage['kind'])}>
          {referenceKinds.map(type => <option key={type}>{type}</option>)}
        </select>
      </label>
      {kind !== 'Unknown' && <label>{kind === 'Percentage' ? 'Percent (0–100)' : 'Reference'}
        <input key={kind} name="reference" required dir="auto" placeholder={examples[kind]}
          defaultValue={entry?.passage?.kind === kind ? entry.passage.value : ''} />
      </label>}
    </div>
  </>
}

function Written({ at }: { at: string }) {
  return <time dateTime={at}>{new Date(at).toLocaleString(undefined, {
    dateStyle: 'medium', timeStyle: 'short',
  })}</time>
}

export function JournalDialog({ library, workId, onSaved, exit }: {
  library: GuestLibrary
  workId?: string
  onSaved: (library: GuestLibrary) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const alert = useRef<HTMLDivElement>(null)
  const [editor, edit] = useState<Editor>()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const books = [...library.books, ...(library.unfinished ?? [])]
  const work = books.find(book => book.id === workId)
  const context = editor?.book ?? work
  const canQuote = work?.completed && historyOf(work).editions.length > 0
  const noun = editor?.quote ? 'quote' : 'note'
  const entries = (work ? [work] : books).flatMap(book => {
    if (!book.journal?.length) return []
    const targets = attachments(book)
    return book.journal.map(entry => ({ book, entry, label: targets.get(entry.target)! }))
  }).sort((a, b) => b.entry.modifiedAt.localeCompare(a.entry.modifiedAt))

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    dialog.current!.scrollTop = 0
  }, [editor])

  function changeEditor(next?: Editor) {
    setNotice('')
    setError('')
    edit(next)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || saving) return
    const data = new FormData(event.currentTarget)
    setSaving(true)
    try {
      const library = await saveNote(editor.book.id, editor.entry, {
        text: String(data.get('text')),
        eventDate: String(data.get('eventDate')).trim() || null,
        target: String(data.get('target')) as Attachment,
        ...(editor.quote && { passage: {
          kind: data.get('kind') as Passage['kind'],
          value: String(data.get('reference') ?? '').trim(),
        } }),
      })
      onSaved(library)
      changeEditor()
      setNotice(editor.quote ? 'Quote saved.' : 'Note saved.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Entry not saved. Copy your text or free up space and retry.')
      requestAnimationFrame(() => alert.current?.scrollIntoView({ block: 'nearest' }))
    } finally {
      setSaving(false)
    }
  }

  return <dialog ref={dialog} className="history journal" aria-labelledby="journal-heading"
    onCancel={event => {
      event.preventDefault()
      if (saving) return
      if (editor) changeEditor()
      else exit()
    }}>
    {!editor && <button className="dismiss" aria-label="Close journal" onClick={exit}><X size={20} aria-hidden /></button>}
    <h2 id="journal-heading" ref={heading} tabIndex={-1}>
      {editor ? (editor.entry ? 'Edit ' : 'New ') + noun : work ? 'Book journal' : 'Reading journal'}
    </h2>
    {context && <p className="journal-book"><bdi>{context.title}</bdi> · <bdi>{context.author}</bdi></p>}
    <p className="privacy"><LockKeyhole size={15} aria-hidden />Private · Saved in this browser</p>
    {editor ? <form onSubmit={save}>
      <fieldset disabled={saving}>
        {editor.quote ? <PassageFields book={editor.book} entry={editor.entry} /> : <label>Attach to
          <select name="target" defaultValue={editor.entry?.target ?? 'work'}>
            {[...attachments(editor.book)].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>}
        <label>{editor.quote ? 'Quotation' : 'Note'}
          <textarea dir="auto" name="text" rows={4} required defaultValue={editor.entry?.text} />
        </label>
        <label>Event date
          <input name="eventDate" aria-describedby="date-help" defaultValue={editor.entry?.eventDate ?? ''} />
        </label>
        <p id="date-help">Use <span>2010-05-12</span>, <span>2010-05</span>, 2010 or ~2010. Leave blank if unknown.</p>
        <div ref={alert} role="alert">{error}</div>
        <div className="history-actions">
          <button type="button" className="secondary" onClick={() => changeEditor()}>Cancel</button>
          <button>{saving ? 'Saving…' : 'Save ' + noun}</button>
        </div>
      </fieldset>
    </form> : <>
      <div role="status">{notice}</div>
      {work && <div className="journal-actions">
        <button onClick={() => changeEditor({ book: work, entry: null, quote: false })}>
          <PenLine size={18} aria-hidden />Write a note
        </button>
        {canQuote ? <button className="secondary" onClick={() => changeEditor({ book: work, entry: null, quote: true })}>
          <Quote size={18} aria-hidden />Add a quote
        </button> : work.completed && <p>To add a quote, save an edition in Reading history first.</p>}
      </div>}
      {!entries.length && <p>{work ? 'No notes for this book yet.' : 'Choose Journal beside a book to write your first note.'}</p>}
      {entries.map(({ book, entry, label }) => <article key={book.id + ':' + entry.id}>
        {!work && <h3><bdi>{book.title}</bdi> · <bdi>{book.author}</bdi></h3>}
        {entry.passage ? <Quotation text={entry.text} passage={entry.passage} edition={label} /> : <>
          <p className="attachment"><bdi>{label}</bdi></p>
          <p className="note-text" dir="auto">{entry.text}</p>
        </>}
        <p>Event · {dateLabel(entry.eventDate)}</p>
        <p>Written · <Written at={entry.createdAt} /></p>
        {entry.modifiedAt !== entry.createdAt && <p>Edited · <Written at={entry.modifiedAt} /></p>}
        <button className="secondary" onClick={() => changeEditor({ book, entry, quote: !!entry.passage })}>
          {entry.passage ? 'Edit quote' : 'Edit note'}
        </button>
      </article>)}
    </>}
  </dialog>
}
