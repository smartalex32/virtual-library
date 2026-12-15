import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, LockKeyhole } from 'lucide-react'
import { bindingCssVars, resolveBinding } from './binding'
import type { Volume } from './inspection'
import { attachments, type JournalEntry } from './journal'
import { dateLabel, editionLabel, historyOf, overallRating } from './reading'
import { PhotoPrint } from './MemoryPhoto'
import { JournalText } from './JournalText'
import './book-journal.css'

function journalPages({ work, edition }: Volume) {
  const targets = attachments(work)
  const entries = new Map<string, JournalEntry[]>()
  for (const note of work.journal ?? []) {
    if (note.deletedAt) continue
    const group = entries.get(note.target) ?? []
    group.push(note)
    entries.set(note.target, group)
  }
  const pages: { section: string; entry?: JournalEntry }[] = [{ section: 'Book details' }]
  // Keep the whole journal available, with the selected edition's notes first.
  const selected = edition && 'edition:' + edition.id
  const sections = [...targets].sort(([a], [b]) => Number(b === selected) - Number(a === selected))
  for (const [target, section] of sections) {
    for (const entry of entries.get(target) ?? []) pages.push({ section, entry })
  }
  return pages
}

export function BookJournal({ volume, location }: { volume: Volume; location: string }) {
  const { work, book, edition } = volume
  const [page, turn] = useState(0)
  const pages = useMemo(() => journalPages(volume), [volume])
  const { entry, section } = pages[page]
  const history = historyOf(work)
  const rating = overallRating(history)
  const label = 'Page ' + (page + 1) + ' of ' + pages.length

  const resolved = resolveBinding(book, edition)

  return <section className="open-book" aria-label="Book journal" data-binding={parseInt(book.id[0], 16) % 3}
    style={bindingCssVars(resolved)}>
    <div className="frontispiece" tabIndex={0} aria-live="polite">
      <span><LockKeyhole aria-hidden />Private journal</span>
      <h2 dir="auto">{book.title}</h2>
      <p dir="auto">{book.author}</p>
      <small>{location}</small>
    </div>
    <div className="leaf">
      {pages.length > 1 && <select aria-label="Jump to section" value={page}
        onChange={event => turn(Number(event.target.value))}>
        {pages.map(({ section }, i) => <option value={i} key={i}>{i + 1} · {section}</option>)}
      </select>}
      <article key={page} tabIndex={0} aria-label={section} aria-live="polite">
        {pages.length === 1 && <h3>{section}</h3>}
        {entry ? <>
          <JournalText note={entry} label={section} openBook />
          {entry.photo?.inserted && <PhotoPrint photo={entry.photo} inBook />}
          <p>Event · {dateLabel(entry.eventDate)}</p>
          <p>Written · <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleDateString()}</time></p>
          {entry.modifiedAt !== entry.createdAt && <p>Edited · <time dateTime={entry.modifiedAt}>
            {new Date(entry.modifiedAt).toLocaleDateString()}
          </time></p>}
        </> : <>
          {edition && <p>Edition · <bdi>{editionLabel(edition)}</bdi></p>}
          {work.series && <p>Series · <bdi>{work.series}</bdi></p>}
          {work.display?.omnibus?.split && <p>From <bdi>{work.title}</bdi></p>}
          {rating !== null && <p>Overall · {rating} / 5</p>}
          <p>{history.reads.length} {history.reads.length === 1 ? 'completed read' : 'completed reads'}</p>
          {pages.length === 1 && <p>No notes for this book yet.</p>}
        </>}
      </article>
      <div className="page-turn">
        {pages.length > 1 && <button aria-label="Previous page" disabled={!page} onClick={() => turn(page - 1)}><ChevronLeft /></button>}
        <span aria-live="polite">{label}</span>
        {pages.length > 1 && <button aria-label="Next page" disabled={page === pages.length - 1} onClick={() => turn(page + 1)}><ChevronRight /></button>}
      </div>
    </div>
  </section>
}
