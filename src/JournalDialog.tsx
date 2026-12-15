import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { BookOpenText, Feather, Heart, ImagePlus, Tags, LockKeyhole, PenLine, Quote, Trash2, X } from 'lucide-react'
import { changeJournalEntry, openLibrary, saveNote, setAnniversaries, setBookPreference, type CatalogBook, type GuestLibrary } from './catalog'
import { personalTags, attachments, expiresAt, referenceKinds, type JournalAction, type Revision, type Writing, type Attachment, type JournalEntry, type Passage } from './journal'
import { dateLabel, editionLabel, historyOf, ReadingError } from './reading'
import { PhotoFields, PhotoPrint } from './MemoryPhoto'
import { JournalText } from './JournalText'
import { JournalBrowse, TagFields } from './JournalBrowse'
import { journalTimeline, type JournalFilter } from './journalTimeline'
import { WritingEditor } from './WritingEditor'
import './history.css'
import './journal.css'

type Editor = { book: CatalogBook; entry: JournalEntry | null; quote?: boolean; writing?: Writing; photo?: boolean; tags?: boolean }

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

function EntryHistory({ versions, targets, saving, restore }: {
  versions: Revision[]
  targets: Map<Attachment, string>
  saving: boolean
  restore: (index: number) => void
}) {
  const [expanded, expand] = useState(false)
  return <details className="revisions" onToggle={event => expand(event.currentTarget.open)}>
    <summary>History ({versions.length})</summary>
    {expanded && versions.map((version, index) => <section key={index}>
      <p>Version {index + 1} · <Written at={version.modifiedAt} /></p>
      <JournalText note={version} label={targets.get(version.target)!} />
      <p>Event · {dateLabel(version.eventDate)}</p>
      <button className="secondary" disabled={saving} onClick={() => restore(index)}>Restore version {index + 1}</button>
    </section>).reverse()}
  </details>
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
  const channel = useRef<BroadcastChannel | null>(null)
  const [editor, edit] = useState<Editor>()
  const [trash, showTrash] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const books = [...library.books, ...(library.unfinished ?? [])]
  const work = books.find(book => book.id === workId)
  const context = editor?.book ?? work
  const canQuote = work?.completed && historyOf(work).editions.length > 0
  const noun = editor?.writing?.toLowerCase() ?? (editor?.quote ? 'quote' : 'note')
  const [filter, setFilter] = useState<JournalFilter>({})
  const timeline = journalTimeline(library, filter, work)
  const { removed } = timeline
  const entries = trash ? removed : timeline.entries

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true })
    dialog.current!.scrollTop = 0
  }, [editor, trash])

  // Notify other open journals without putting any journal content on the channel.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const updates = new BroadcastChannel('journal-changes')
    channel.current = updates
    return () => { channel.current = null; updates.close() }
  }, [])

  useEffect(() => {
    if (editor || saving || workId) return
    let active = true
    function refresh() {
      openLibrary().then(saved => {
        if (!active) return
        onSaved(saved)
        if (!saved.anniversaries) setFilter(current => current.today ? {} : current)
      }, () => {
        if (active) {
          setFilter({})
          setError('Couldn’t refresh your journal. Reopen your library to try again.')
        }
      })
    }
    const updates = channel.current
    updates?.addEventListener('message', refresh)
    refresh()
    return () => { active = false; updates?.removeEventListener('message', refresh) }
  }, [editor, saving, workId, onSaved])

  function publish(saved: GuestLibrary) {
    onSaved(saved)
    channel.current?.postMessage('refresh')
  }

  function changeEditor(next?: Editor) {
    setNotice('')
    setError('')
    edit(next)
  }

  function updateFilter(next: JournalFilter) {
    setNotice('')
    setFilter(next)
  }

  async function preference(request: Promise<GuestLibrary>) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      const saved = await request
      publish(saved)
      if (!saved.anniversaries && filter.today) setFilter({})
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Preference not saved. Please try again.')
      heading.current?.focus()
      dialog.current!.scrollTop = 0
    } finally {
      setSaving(false)
    }
  }

  async function change(book: CatalogBook, entry: JournalEntry, action: JournalAction) {
    setSaving(true)
    setError('')
    setNotice('')
    try {
      publish(await changeJournalEntry(book.id, entry, action))
      if (action === 'recover') {
        showTrash(false)
        setFilter({})
      }
      setNotice(typeof action === 'object' && 'insert' in action ?
        (action.insert ? 'Photo inserted in the book.' : 'Insert removed. Your original photo is still in the journal.') :
        action === 'trash' ? 'Moved to Trash for 30 days.' :
        action === 'recover' ? 'Entry recovered.' : 'Revision restored. Your previous version is in History.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Change not saved. Please try again.')
    } finally {
      setSaving(false)
      heading.current?.focus()
      dialog.current!.scrollTop = 0
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || saving) return
    const data = new FormData(event.currentTarget)
    setSaving(true)
    try {
      if (editor.tags && editor.entry) {
        publish(await changeJournalEntry(editor.book.id, editor.entry, { tags: String(data.get('tags')).split(',') }))
        changeEditor()
        setNotice('Tags saved.')
        return
      }
      if (editor.photo && editor.entry) {
        publish(await changeJournalEntry(editor.book.id, editor.entry, {
          attach: data.get('photo') as File, caption: String(data.get('caption')),
        }))
        changeEditor()
        setNotice('Photo saved and inserted in the book.')
        return
      }
      const library = await saveNote(editor.book.id, editor.entry, {
        text: String(data.get('text')),
        eventDate: String(data.get('eventDate')).trim() || null,
        target: String(data.get('target')) as Attachment,
        ...(editor.quote && { passage: {
          kind: data.get('kind') as Passage['kind'],
          value: String(data.get('reference') ?? '').trim(),
        } }),
      })
      publish(library)
      changeEditor()
      setNotice(editor.quote ? 'Quote saved.' : 'Note saved.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : editor.photo ?
        'Photo not saved. Check the file or free up space and try again.' : 'Entry not saved. Copy your text or free up space and retry.')
      requestAnimationFrame(() => alert.current?.scrollIntoView({ block: 'nearest' }))
    } finally {
      setSaving(false)
    }
  }

  return <dialog ref={dialog} className="history journal" aria-labelledby="journal-heading"
    onCancel={event => {
      event.preventDefault()
      if (saving) return
      if (editor?.writing) dialog.current!.querySelector('form')!.requestSubmit()
      else if (editor) changeEditor()
      else exit()
    }}>
    {!editor && <button className="dismiss" aria-label="Close journal" disabled={saving} onClick={exit}><X size={20} aria-hidden /></button>}
    <h2 id="journal-heading" ref={heading} tabIndex={-1}>
      {editor?.tags ? 'Edit tags' : editor?.photo ? 'Add a photo' : editor ? (editor.entry ? 'Edit ' : 'New ') + noun : trash ? 'Journal trash' : work ? 'Book journal' : 'Reading journal'}
    </h2>
    {context && <p className="journal-book"><bdi>{context.title}</bdi> · <bdi>{context.author}</bdi></p>}
    <p className="privacy"><LockKeyhole size={15} aria-hidden />Private · This browser only</p>
    {editor?.writing ? <WritingEditor book={editor.book} entry={editor.entry} writing={editor.writing}
      onSaved={publish} done={() => changeEditor()} /> : editor ? <form onSubmit={save}>
      <fieldset disabled={saving}>
        {editor.tags && editor.entry ? <TagFields entry={editor.entry}
          tags={personalTags(books.flatMap(book => book.journal?.flatMap(e => e.deletedAt ? [] : e.tags ?? []) ?? []))} />
          : editor.photo && editor.entry ? <>
          <div className="photo-entry">
            <JournalText note={editor.entry} label={attachments(editor.book).get(editor.entry.target)!} />
          </div>
          <PhotoFields setError={setError} />
        </> : <>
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
        </>}
        <div ref={alert} role="alert">{error}</div>
        <div className="history-actions">
          <button type="button" className="secondary" onClick={() => changeEditor()}>Cancel</button>
          <button>{saving ? 'Saving…' : editor.tags ? 'Save tags' : editor.photo ? 'Save photo' : 'Save ' + noun}</button>
        </div>
      </fieldset>
    </form> : <>
      <div role="status">{notice}</div>
      <div role="alert">{error}</div>
      {!work && !trash && <JournalBrowse filter={filter} update={updateFilter} tags={timeline.tags}
        enabled={!!library.anniversaries} toggle={enabled => preference(setAnniversaries(enabled))}
        saving={saving} anniversaries={timeline.anniversaries} count={entries.length} total={timeline.total} />}
      {work && !trash && <div className="journal-preferences">
        <button className="secondary" aria-pressed={!!work.favorite} disabled={saving}
          onClick={() => preference(setBookPreference(work.id, 'favorite', !work.favorite))}>
          <Heart size={17} fill={work.favorite ? 'currentColor' : 'none'} aria-hidden />Favorite
        </button>
        <label className="journal-check">
          <input type="checkbox" checked={!!work.excludeAnniversaries} disabled={saving}
            onChange={e => preference(setBookPreference(work.id, 'excludeAnniversaries', e.target.checked))} />
          Exclude book from anniversaries
        </label>
      </div>}
      {work && !trash && <fieldset disabled={saving} className="journal-actions">
        <button onClick={() => changeEditor({ book: work, entry: null, writing: 'Review' })}>
          <BookOpenText size={18} aria-hidden />Write a review
        </button>
        <button className="secondary" onClick={() => changeEditor({ book: work, entry: null, writing: 'Reflection' })}>
          <Feather size={18} aria-hidden />Reflect
        </button>
        <button className="secondary" onClick={() => changeEditor({ book: work, entry: null })}>
          <PenLine size={18} aria-hidden />Write a note
        </button>
        {canQuote ? <button className="secondary" onClick={() => changeEditor({ book: work, entry: null, quote: true })}>
          <Quote size={18} aria-hidden />Add a quote
        </button> : work.completed && <p>To add a quote, save an edition in Reading history first.</p>}
      </fieldset>}
      {(trash || removed.length > 0) && <button className="secondary trash-toggle" disabled={saving}
        onClick={() => { changeEditor(); showTrash(!trash) }}>
        {trash ? 'Back to journal' : 'Trash (' + removed.length + ')'}
      </button>}
      {trash && <p>Entries stay here for 30 days after deletion.</p>}
      {!trash && !entries.length && <p>{filter.today && !timeline.anniversaries ? 'No anniversaries today.' :
        timeline.total ? 'No matching entries. Try clearing the filters.' : work ? 'No notes for this book yet.' : 'Choose Journal beside a book to write your first note.'}</p>}
      {entries.map(({ book, entry, targets }) => <article key={book.id + ':' + entry.id}>
        {!work && <h3><bdi>{book.title}</bdi> · <bdi>{book.author}</bdi></h3>}
        <JournalText note={entry} label={targets.get(entry.target)!} />
        {!!entry.tags?.length && <p className="entry-tags">{entry.tags.map(tag => <bdi key={tag}>{tag}</bdi>)}</p>}
        {entry.photo && <PhotoPrint photo={entry.photo} />}
        <p>Event · {dateLabel(entry.eventDate)}</p>
        <p>Written · <Written at={entry.createdAt} /></p>
        {entry.modifiedAt !== entry.createdAt && <p>Edited · <Written at={entry.modifiedAt} /></p>}
        {entry.deletedAt ? <>
          <p>Recover before <Written at={new Date(expiresAt(entry.deletedAt)).toISOString()} /></p>
          <button className="secondary" disabled={saving} onClick={() => change(book, entry, 'recover')}>Recover entry</button>
        </> : <>
          <label className="journal-check">
            <input type="checkbox" checked={!!entry.excludeAnniversaries} disabled={saving}
              onChange={e => preference(changeJournalEntry(book.id, entry, { excludeAnniversaries: e.target.checked }))} />
            Exclude entry from anniversaries
          </label>
          {book.excludeAnniversaries && <p>This book is excluded from anniversaries.</p>}
          <div className="entry-actions">
            <button className="secondary" disabled={saving}
              onClick={() => changeEditor({ book, entry, quote: !!entry.passage, writing: entry.writing })}>
              Edit {entry.writing?.toLowerCase() ?? (entry.passage ? 'quote' : 'note')}
            </button>
            <button className="secondary" disabled={saving} onClick={() => changeEditor({ book, entry, tags: true })}>
              <Tags size={16} aria-hidden />Tags
            </button>
            {entry.photo ? <button className="secondary" disabled={saving}
              onClick={() => change(book, entry, { insert: !entry.photo!.inserted })}>
              {entry.photo.inserted ? 'Remove book insert' : 'Insert in book'}
            </button> : <button className="secondary" disabled={saving}
              onClick={() => changeEditor({ book, entry, photo: true })}>
              <ImagePlus size={16} aria-hidden />Add photo
            </button>}
            <button className="secondary" disabled={saving} onClick={() => change(book, entry, 'trash')}>
              <Trash2 size={16} aria-hidden />Trash
            </button>
          </div>
          {!!entry.revisions?.length && <EntryHistory key={entry.revisions.length}
            versions={entry.revisions} targets={targets} saving={saving}
            restore={index => change(book, entry, { restore: index })} />}
        </>}
      </article>)}
    </>}
  </dialog>
}
