import { useState } from 'react'
import { CalendarDays, Search } from 'lucide-react'
import { personalTags, tagKey, type JournalEntry } from './journal'
import type { JournalFilter } from './journalTimeline'

export function TagFields({ entry, tags }: { entry: JournalEntry; tags: string[] }) {
  const [text, setText] = useState(entry.tags?.join(', ') ?? '')
  const selected = personalTags(text.split(','))
  const available = tags.filter(tag => !selected.some(value => tagKey(value) === tagKey(tag)))
  return <div className="tag-fields">
    <label>Personal tags
      <input dir="auto" name="tags" value={text} onChange={event => setText(event.target.value)}
        placeholder="Family, train journeys" aria-describedby="tag-help" />
    </label>
    <p id="tag-help">Separate tags with commas. Clear the field to remove them all.</p>
    {!!available.length && <label>Add a shared tag
      <select value="" onChange={event => setText([...selected, event.target.value].join(', '))}>
        <option disabled value="">Choose a tag</option>
        {available.map(tag => <option key={tag}>{tag}</option>)}
      </select>
    </label>}
  </div>
}

export function JournalBrowse({ filter, update, tags, enabled, toggle, saving, anniversaries, count, total }: {
  filter: JournalFilter
  update: (next: JournalFilter) => void
  tags: string[]
  enabled: boolean
  toggle: (enabled: boolean) => void
  saving: boolean
  anniversaries: number
  count: number
  total: number
}) {
  const { text = '', date = '', tag = '', favorites, today } = filter
  return <>
    <div className="journal-filters">
      <label className="find-entry">
        <Search size={18} aria-hidden />
        <input type="search" dir="auto" aria-label="Search journal" placeholder="Search text or tags"
          value={text} onChange={e => update({ ...filter, text: e.target.value })} />
      </label>
      <label>Personal tag
        <select value={tag} onChange={e => update({ ...filter, tag: e.target.value })}>
          <option value="">All tags</option>
          {tags.map(value => <option key={tagKey(value)} value={tagKey(value)}>{value}</option>)}
          {tag && !tags.some(value => tagKey(value) === tag) && <option value={tag}>{tag}</option>}
        </select>
      </label>
      <label>Event date
        <input type="date" value={date} onChange={e => update({ ...filter, date: e.target.value })} />
      </label>
      <label className="journal-check"><input type="checkbox" checked={!!favorites}
        onChange={e => update({ ...filter, favorites: e.target.checked })} />Favorite books only</label>
      {(text || date || tag || favorites || today) &&
        <button className="secondary" onClick={() => update({})}>Clear filters</button>}
    </div>
    <div className="on-this-day">
      <label className="journal-check"><input type="checkbox" checked={enabled} disabled={saving}
        onChange={e => toggle(e.target.checked)} />Show anniversaries</label>
      {enabled && <button className="secondary" aria-pressed={!!today}
        disabled={saving} onClick={() => update(today ? {} : { today: true })}>
        <CalendarDays size={17} aria-hidden />On this day ({anniversaries})
      </button>}
      <p>{enabled ? 'From past years with an exact date. Exclude a book in its journal.'
        : 'Revisit past events on this day in your journal.'}</p>
    </div>
    <div className="timeline-title">
      <h3>{today ? 'On this day' : 'Timeline'}</h3>
      <p aria-live="polite">{count} of {total} {total === 1 ? 'entry' : 'entries'}</p>
    </div>
  </>
}
