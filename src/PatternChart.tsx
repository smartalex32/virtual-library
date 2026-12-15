import { Fragment, useMemo, useState } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { dateLabel } from './reading'
import { dimensions, fields, readingPatterns, type Completion, type Dimension, type Filters } from './readingPatterns'

export function ReadingPatterns({ reads, period, openHistory }: {
  reads: Completion[]
  period: string
  openHistory: (id: string) => void
}) {
  const [by, setBy] = useState<Dimension>('format')
  const [filters, setFilters] = useState<Filters>(period ? { year: { key: period, label: period } } : {})
  const [expanded, expand] = useState<string>()
  const [showFilters, setShowFilters] = useState(false)
  const active = fields.filter(field => filters[field])
  const chart = useMemo(() => readingPatterns(reads, by, filters), [reads, by, filters])
  const peak = chart.rows.reduce((max, row) => Math.max(max, row.reads.length), 0)

  function filter(next: Filters) {
    setFilters(next)
    expand(undefined)
  }

  return <>
    <div className="pattern-controls">
      <label>Group by
        <select value={by} onChange={event => { setBy(event.target.value as Dimension); expand(undefined) }}>
          {fields.map(field => <option key={field} value={field}>{dimensions[field]}</option>)}
        </select>
      </label>
      <button className="secondary" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
        <SlidersHorizontal size={16} aria-hidden />Filters{active.length > 0 && ' (' + active.length + ')'}
      </button>
    </div>
    {showFilters && <div className="pattern-filters">
      {fields.map(field => {
        const options = chart.choices.get(field)!
        return <label key={field}>{dimensions[field]}
          <select value={filters[field]?.key ?? ''} onChange={event =>
            filter({ ...filters, [field]: options.find(option => option.key === event.target.value) })}>
            <option value="">All</option>
            {options.map(({ key, label }) => <option key={key} value={key} dir="auto">{label}</option>)}
          </select>
        </label>
      })}
    </div>}
    {(showFilters || active.length > 0) && <div className="pattern-selection">
      <p>{active.map(field => <span key={field}>{dimensions[field]} · <bdi>{filters[field]!.label}</bdi></span>)}</p>
      <button className="secondary" onClick={() => filter({})}>Clear filters</button>
    </div>}
    <h3 aria-live="polite">{chart.count} {chart.count === 1 ? 'completion' : 'completions'}</h3>
    {chart.count ? <>
      <p>Open a row to see the books. Mixed reads count once and match each format used.</p>
      <table className="patterns" aria-label={'Completions by ' + dimensions[by].toLowerCase()}>
        <thead><tr><th scope="col">{dimensions[by]}</th><th scope="col">Completions</th></tr></thead>
        <tbody>
          {chart.rows.map(({ key, label, reads }) => <Fragment key={key}>
            <tr className="pattern-row">
              <th scope="row">
                <button aria-expanded={expanded === key} onClick={() => expand(expanded === key ? undefined : key)}>
                  <ChevronDown size={16} aria-hidden /><bdi>{label}</bdi>
                </button>
              </th>
              <td><div className="pattern-count">
                <span aria-hidden><span style={{ width: reads.length / peak * 100 + '%' }} /></span>
                <strong style={{ minWidth: String(peak).length + 'ch' }}>{reads.length}</strong>
              </div></td>
            </tr>
            {expanded === key && <tr><td colSpan={2} className="pattern-books">
              {reads.map(({ book, number, read }) =>
                <div key={JSON.stringify([book.id, read.id])}>
                  <button aria-haspopup="dialog" onClick={() => openHistory(book.id)}><bdi>{book.title}</bdi></button>
                  <span><bdi>{book.author}</bdi> · Read {number} · {dateLabel(read.finished)} · {read.rating == null ? 'Unrated' : read.rating + ' / 5'}</span>
                </div>)}
            </td></tr>}
          </Fragment>)}
        </tbody>
      </table>
    </> : <p>No reads match these filters.</p>}
    <p className="pattern-help">Add a genre or series in a book’s Display options.</p>
  </>
}
