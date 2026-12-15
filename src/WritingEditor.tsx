import { useEffect, useRef, useState } from 'react'
import { Bold, EyeOff, Italic, Link2 } from 'lucide-react'
import { saveNote, type CatalogBook, type GuestLibrary } from './catalog'
import { attachments, type Attachment, type JournalEntry, type Writing } from './journal'
import { ReadingError } from './reading'

const tools = [
  { name: 'Bold', icon: Bold, mark: '**', sample: 'bold' },
  { name: 'Italic', icon: Italic, mark: '*', sample: 'italic' },
  { name: 'Link', icon: Link2, mark: '[', sample: 'link' },
  { name: 'Spoiler', icon: EyeOff, mark: '||', sample: 'spoiler' },
]

export function WritingEditor({ book, entry, writing, onSaved, done }: {
  book: CatalogBook
  entry: JournalEntry | null
  writing: Writing
  onSaved: (library: GuestLibrary) => void
  done: () => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const body = useRef<HTMLTextAreaElement>(null)
  const previous = useRef(entry)
  const timer = useRef<number | undefined>(undefined)
  const generation = useRef(0)
  const committed = useRef(0)
  const queue = useRef(Promise.resolve())
  const [status, setStatus] = useState(entry ? 'Saved' : 'Autosaves as you write')
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false)

  // Serialize writes so the next draft always uses the last committed snapshot,
  // even if the reader keeps typing or chooses Done during the first save.
  function flush(finish = false) {
    window.clearTimeout(timer.current)
    if (form.current?.querySelector('fieldset')?.disabled) return
    const version = generation.current
    const data = new FormData(form.current!)
    const text = String(data.get('text'))
    if (finish) setClosing(true)
    queue.current = queue.current.then(async () => {
      try {
        if (version !== committed.current && (previous.current || text.trim())) {
          if (!text.trim()) throw new ReadingError('Keep some text or move the entry to Trash from the journal.')
          const library = await saveNote(book.id, previous.current, {
            writing, text, target: data.get('target') as Attachment,
            eventDate: String(data.get('eventDate')).trim() || null,
          })
          const journal = [...library.books, ...(library.unfinished ?? [])].find(b => b.id === book.id)!.journal!
          previous.current = previous.current ? journal.find(e => e.id === previous.current!.id)! : journal.at(-1)!
          onSaved(library)
        }
        committed.current = version
        if (version !== generation.current) return
        setError('')
        setStatus(previous.current ? 'Saved in this browser' : 'Autosaves as you write')
        if (finish) done()
      } catch (cause) {
        if (version !== generation.current) return
        setStatus('')
        setClosing(false)
        setError(cause instanceof ReadingError ? cause.message : 'Not saved. Copy your text or free up space and try again.')
        if (finish) requestAnimationFrame(() => form.current?.querySelector('[role=alert]')?.scrollIntoView({ block: 'nearest' }))
      }
    })
  }

  useEffect(() => {
    function saveWhenHidden() {
      if (document.hidden && generation.current !== committed.current) flush()
    }
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      if (generation.current !== committed.current) event.preventDefault()
    }
    document.addEventListener('visibilitychange', saveWhenHidden)
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => {
      window.clearTimeout(timer.current)
      document.removeEventListener('visibilitychange', saveWhenHidden)
      window.removeEventListener('beforeunload', warnBeforeLeaving)
    }
  }, [])

  function schedule() {
    generation.current++
    setStatus('Saving…')
    setError('')
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => flush(), 700)
  }

  function format(mark: string, sample: string) {
    const input = body.current!
    const start = input.selectionStart
    const selection = input.value.slice(start, input.selectionEnd) || sample
    const link = mark === '['
    const url = 'https://example.com'
    input.setRangeText(mark + selection + (link ? '](' + url + ')' : mark))
    const from = start + (link ? selection.length + 3 : mark.length)
    input.focus()
    input.setSelectionRange(from, from + (link ? url : selection).length)
    schedule()
  }

  return <form className="writing" ref={form} onChange={schedule}
    onSubmit={event => { event.preventDefault(); if (!closing) flush(true) }}>
    <fieldset disabled={closing}>
      <label>Attach to
        <select name="target" defaultValue={entry?.target ?? 'work'}>
          {[...attachments(book)].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <div className="compose">
        <label htmlFor="writing-text">{writing}</label>
        <div role="group" aria-label="Formatting">
          {tools.map(({ name, icon: Icon, mark, sample }) =>
            <button key={name} type="button" aria-label={name} title={name} onClick={() => format(mark, sample)}>
              <Icon size={18} aria-hidden />
            </button>)}
        </div>
        <textarea id="writing-text" ref={body} name="text" dir="auto" rows={6} defaultValue={entry?.text}
          aria-describedby="writing-help" />
        <p id="writing-help">Select text to format it or type **bold**, *italic*, [link](https://…) or ||spoiler||.</p>
      </div>
      <label>Event date
        <input name="eventDate" aria-describedby="date-help" defaultValue={entry?.eventDate ?? ''} />
      </label>
      <p id="date-help">Try 2010-05-12, 2010-05, 2010 or ~2010. Leave blank if unknown.</p>
      <div role="alert">{error}</div>
      <div className="history-actions">
        {error ? <button type="button" className="secondary" onClick={done}>Discard changes</button>
          : <span role="status">{status}</span>}
        <button>{error ? 'Retry' : 'Done'}</button>
      </div>
    </fieldset>
  </form>
}
