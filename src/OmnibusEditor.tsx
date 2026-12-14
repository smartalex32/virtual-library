import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import type { CompletedBook, GuestLibrary } from './catalog'
import { volumes } from './display'
import { locationName } from './nook'
import { newPart, readingCredit, type OmnibusDraft } from './omnibus'

export function Credit({ volume }: { volume: OmnibusDraft }) {
  const { works, pages } = readingCredit(volume)
  return <>{works} {works === 1 ? 'work' : 'works'} credited · {pages === null ? 'Pages unknown' :
    <>{pages} {pages === 1 ? 'page' : 'pages'} total</>}</>
}

export function OmnibusEditor({ book, library, busy, save, cancel }: {
  book: CompletedBook
  library: GuestLibrary
  busy: boolean
  save: (draft: OmnibusDraft | null) => void
  cancel: () => void
}) {
  const saved = book.display?.omnibus
  const [draft, set] = useState<OmnibusDraft>(() => saved ?? {
    kind: 'Omnibus', pages: null, split: false, works: [newPart('Omnibus'), newPart('Omnibus')],
  })
  const [reset, setReset] = useState(false)
  const { kind, works, split } = draft
  function edit(index: number, change: { title?: string; credited?: boolean }) {
    set({ ...draft, works: works.map((work, i) => i === index ? { ...work, ...change } : work) })
  }
  const released = volumes(book).slice(1).filter(copy => !copy.extra &&
    (reset || !split || !works.some(work => work.copyId === copy.copyId)))
  const freed = released.flatMap(copy => library.placements.filter(p => p.bookId === copy.book.id))

  return <form className="omnibus" onSubmit={event => {
    event.preventDefault()
    save(reset ? null : draft)
  }}>
    <fieldset disabled={busy}>
      {reset ? <p>Remove the list of titles and page count? This will count the book as one work.
        Your original reading and ratings will stay.</p> : <>
        <div className="volume-details">
          <label>Collection type
            <select value={kind} onChange={event => {
              const kind = event.target.value as OmnibusDraft['kind']
              set({ ...draft, kind, works: works.map(work => ({ ...work, credited: kind === 'Omnibus' })) })
            }}>
              <option>Omnibus</option><option>Anthology</option>
            </select>
          </label>
          <label>Total pages
            <input inputMode="numeric" type="number" min="1" step="1" placeholder="Unknown"
              value={draft.pages ?? ''} onChange={event =>
                set({ ...draft, pages: event.target.value ? event.target.valueAsNumber : null })} />
          </label>
        </div>
        <fieldset>
          <legend>Titles and reading credit</legend>
          <p>Check each work you finished. Leave all unchecked to count the {kind.toLowerCase()} as one work.</p>
          {works.map((work, i) => <div key={i} className="part">
            <label><input type="checkbox" aria-label={'Credit work ' + (i + 1)} checked={work.credited}
              onChange={event => edit(i, { credited: event.target.checked })} /></label>
            <input aria-label={'Title of work ' + (i + 1)} placeholder={'Title ' + (i + 1)} dir="auto"
              value={work.title} required pattern=".*\S.*" onChange={event => edit(i, { title: event.target.value })} />
            {i > 0 && works.length > 2 && <button type="button" className="add-edition"
              aria-label={'Remove work ' + (i + 1)} onClick={() =>
                set({ ...draft, works: works.filter((_, index) => index !== i) })}><X size={18} /></button>}
          </div>)}
          <button type="button" className="add-edition"
            onClick={() => set({ ...draft, works: [...works, newPart(kind)] })}><Plus size={18} />Add title</button>
        </fieldset>
        <label>Display
          <select value={split ? 'split' : 'whole'} onChange={event => set({ ...draft, split: event.target.value === 'split' })}>
            <option value="whole">One volume</option>
            <option value="split">Separate volumes</option>
          </select>
        </label>
        {split && <p>The first title keeps the original position. Place new titles from the catalog.</p>}
        <div className="credit" aria-live="polite">
          <strong><Credit volume={draft} /></strong>
          <p>Changing the display keeps your original reading.</p>
        </div>
        {saved && <button type="button" className="add-edition" onClick={() => setReset(true)}>Remove collection details</button>}
      </>}
      {freed.length > 0 && <p className="release">Saving frees {freed.map(locationName).join(' and ')}.</p>}
      <div className="history-actions">
        <button type="button" className="secondary" onClick={cancel}>Cancel</button>
        <button>{reset ? 'Confirm removal' : 'Save volume'}</button>
      </div>
    </fieldset>
  </form>
}
