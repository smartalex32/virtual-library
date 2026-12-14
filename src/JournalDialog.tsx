import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { LockKeyhole, PenLine, X } from 'lucide-react'
import { saveNote, type CatalogBook, type GuestLibrary } from './catalog'
import { attachments, type Attachment, type JournalEntry } from './journal'
import { dateLabel, ReadingError } from './reading'
import './history.css'
import './journal.css'

type Editor = { book: CatalogBook; entry: JournalEntry | null }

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
  const entries = (work ? [work] : books).flatMap(book => {
    if (!book.journal?.length) return []
    const targets = attachments(book)
    return book.journal.map(entry => ({ book, entry, label: targets.get(entry.target) }))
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
      })
      onSaved(library)
      changeEditor()
      setNotice('Note saved.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Note not saved. Copy your text or free up space and retry.')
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
      {editor ? editor.entry ? 'Edit note' : 'New note' : work ? 'Book journal' : 'Reading journal'}
    </h2>
    {context && <p className="journal-book"><bdi>{context.title}</bdi> · <bdi>{context.author}</bdi></p>}
    <p className="privacy"><LockKeyhole size={15} aria-hidden />Private · Saved in this browser</p>
    {editor ? <form onSubmit={save}>
      <fieldset disabled={saving}>
        <label>Attach to
          <select name="target" defaultValue={editor.entry?.target ?? 'work'}>
            {[...attachments(editor.book)].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>Note
          <textarea dir="auto" name="text" rows={4} required defaultValue={editor.entry?.text} />
        </label>
        <label>Event date
          <input name="eventDate" aria-describedby="date-help" defaultValue={editor.entry?.eventDate ?? ''} />
        </label>
        <p id="date-help">Use <span>2010-05-12</span>, <span>2010-05</span>, 2010 or ~2010. Leave blank if unknown.</p>
        <div ref={alert} role="alert">{error}</div>
        <div className="history-actions">
          <button type="button" className="secondary" onClick={() => changeEditor()}>Cancel</button>
          <button>{saving ? 'Saving…' : 'Save note'}</button>
        </div>
      </fieldset>
    </form> : <>
      <div role="status">{notice}</div>
      {work && <button className="write-note" onClick={() => changeEditor({ book: work, entry: null })}>
        <PenLine size={18} aria-hidden />Write a note
      </button>}
      {!entries.length && <p>{work ? 'No notes for this book yet.' : 'Choose Journal beside a book to write your first note.'}</p>}
      {entries.map(({ book, entry, label }) => <article key={book.id + ':' + entry.id}>
        {!work && <h3><bdi>{book.title}</bdi> · <bdi>{book.author}</bdi></h3>}
        <p className="attachment"><bdi>{label}</bdi></p>
        <p className="note-text" dir="auto">{entry.text}</p>
        <p>Event · {dateLabel(entry.eventDate)}</p>
        <p>Written · <Written at={entry.createdAt} /></p>
        {entry.modifiedAt !== entry.createdAt && <p>Edited · <Written at={entry.modifiedAt} /></p>}
        <button className="secondary" onClick={() => changeEditor({ book, entry })}>Edit note</button>
      </article>)}
    </>}
  </dialog>
}
