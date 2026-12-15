import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChartNoAxesColumn, X } from 'lucide-react'
import type { CompletedBook, GuestLibrary } from './catalog'
import { dateLabel } from './reading'
import { readingTotals, type Portion } from './readingTotals'
import { ReadingHistoryDialog } from './ReadingHistoryDialog'
import { ReadingPatterns } from './PatternChart'
import { AnnualRetrospective } from './AnnualRetrospective'
import './totals.css'

const measures = { works: 'Unique works', completions: 'Completions', rereads: 'Rereads' }
type Measure = keyof typeof measures
type AuditView = 'overview' | 'patterns' | 'retrospective'
type Props = { library: GuestLibrary; onSaved: (library: GuestLibrary) => void }

function missing(count: number) {
  return count === 1 ? '1 read missing data' : count + ' reads missing data'
}

function amount(portion: Portion, unit: string) {
  if (portion === 'missing') return unit === 'pages' ? 'Pages missing' : 'Audio length missing'
  if (portion) return portion.amount + ' ' + unit + (portion.estimated ? ' (estimated)' : '')
}

export function ReadingTotals(props: Props) {
  const [open, setOpen] = useState(false)
  return <>
    <button className="secondary" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <ChartNoAxesColumn size={18} aria-hidden />Reading totals
    </button>
    {open && <Audit {...props} exit={() => setOpen(false)} />}
  </>
}

function Audit({ library, onSaved, exit }: Props & { exit: () => void }) {
  const books = library.books
  const dialog = useRef<HTMLDialogElement>(null)
  const [view, setView] = useState<AuditView>('overview')
  const [period, setPeriod] = useState('')
  const [measure, setMeasure] = useState<Measure>('completions')
  const [historyId, setHistoryId] = useState<string>()
  const book = books.find(item => item.id === historyId)
  const year = view === 'overview' ? period : undefined
  const totals = useMemo(() => readingTotals(books, year), [books, year])
  const { years, approximate, undated, unresolved } = totals
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  function titleLink(book: CompletedBook, title: string) {
    return <button aria-haspopup="dialog" onClick={() => setHistoryId(book.id)}><bdi>{title}</bdi></button>
  }

  return <>
    <dialog className="history audit" ref={dialog} aria-labelledby="audit-title" onCancel={exit}>
      <button className="dismiss" aria-label="Close reading totals" onClick={exit}><X size={20} /></button>
      <div className="audit-heading">
        <h2 id="audit-title">Reading totals</h2>
        {view === 'overview' && <select aria-label="Reading period" value={period} onChange={event => setPeriod(event.target.value)}>
          <option value="">Lifetime</option>
          {period && !years.includes(period) && <option>{period}</option>}
          {years.map(year => <option key={year}>{year}</option>)}
        </select>}
      </div>
      <div className="audit-views">
        <button aria-pressed={view === 'overview'} onClick={() => setView('overview')}>Overview</button>
        <button aria-pressed={view === 'patterns'} onClick={() => setView('patterns')}>Reading patterns</button>
        <button aria-pressed={view === 'retrospective'} onClick={() => setView('retrospective')}>Retrospective</button>
      </div>
      {view === 'patterns' ? <ReadingPatterns reads={totals.completions} period={period} openHistory={setHistoryId} /> :
       view === 'retrospective' ? <AnnualRetrospective library={library} initialPeriod={period} /> : <>
        <p>Lifetime only · {approximate} approximate {approximate === 1 ? 'date' : 'dates'} · {undated} undated</p>
        <div className="measures">
          {(Object.keys(measures) as Measure[]).map(key =>
            <button key={key} aria-pressed={measure === key} onClick={() => setMeasure(key)}>
              <strong>{totals[key].length}</strong>{measures[key]}
            </button>)}
        </div>
        <div className="coverage">
          <p><strong>{totals.pages.known} known pages</strong>{totals.pages.estimated} estimated pages<br />{missing(totals.pages.missing)}</p>
          <p><strong>{totals.audioMinutes.known} known min at 1×</strong>{totals.audioMinutes.estimated} estimated min<br />{missing(totals.audioMinutes.missing)}</p>
        </div>
        {unresolved > 0 && <p>Format and amount unknown for {unresolved} {unresolved === 1 ? 'read' : 'reads'}.</p>}
        <h3 aria-live="polite">{measures[measure]} · {period || 'Lifetime'}</h3>
        <p>{measure === 'works' ? 'Each credited title counts once, including archived books.' :
          measure === 'rereads' ? 'Rereads follow the first finish across all years. Unclear dates use reading history order.' :
          'Each read counts once, even across formats.'} Select a title to check its history.</p>
        {!totals[measure].length ? <p className="no-reads">No {measures[measure].toLowerCase()} in this period.</p> :
          <table aria-label={measures[measure]}>
            <thead><tr><th scope="col">Title</th><th scope="col">{measure === 'works' ? 'Contributing reads' : 'Read details'}</th></tr></thead>
            <tbody>
              {measure === 'works' ? totals.works.map(({ title, volume, book, reads }, i) =>
                <tr key={i}>
                  <th scope="row">{titleLink(book, title)}{volume && <span>In <bdi>{volume}</bdi></span>}<span><bdi>{book.author}</bdi></span></th>
                  <td>{reads.map(({ read, number }) => <span key={read.id}>Read {number} · {dateLabel(read.finished)}</span>)}</td>
                </tr>) : totals[measure].map(({ book, number, read, formats, pages, audioMinutes, reread }) =>
                <tr key={JSON.stringify([book.id, read.id])}>
                  <th scope="row">{titleLink(book, book.title)}<span><bdi>{book.author}</bdi></span><span>Read {number}{reread && ' · Reread'}</span></th>
                  <td>
                    <strong>{dateLabel(read.finished)}</strong>
                    <span>{formats.join(' + ') || 'Unknown edition'}</span>
                    {pages && <span>{amount(pages, 'pages')}</span>}
                    {audioMinutes && <span>{amount(audioMinutes, 'min at 1×')}</span>}
                    {!pages && !audioMinutes && <span>Amount unknown</span>}
                  </td>
                </tr>)}
            </tbody>
          </table>}
      </>}
    </dialog>
    {book && <ReadingHistoryDialog book={book} onSaved={onSaved} exit={() => setHistoryId(undefined)} />}
  </>
}
