import { Fragment, type ReactNode } from 'react'
import type { Note } from './journal'
import { Quotation } from './Quotation'

// Recognize only the shortcuts offered in the editor. Everything else,
// including HTML and non-web links, stays literal React text.
function inline(text: string) {
  const parts: ReactNode[] = []
  let start = 0
  for (const match of text.matchAll(/\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\[\]\n]+)\]\((https?:\/\/[^\s()]+)\)/gi)) {
    const [token, bold, italic, label, href] = match
    parts.push(text.slice(start, match.index))
    if (bold) parts.push(<strong key={match.index}>{bold}</strong>)
    else if (italic) parts.push(<em key={match.index}>{italic}</em>)
    else if (URL.canParse(href)) {
      parts.push(<a key={match.index} href={href} target="_blank" rel="noopener noreferrer">{label}</a>)
    } else parts.push(token)
    start = match.index + token.length
  }
  parts.push(text.slice(start))
  return parts
}

export function JournalText({ note, label, openBook }: { note: Note; label: string; openBook?: boolean }) {
  if (note.passage) return <Quotation text={note.text} passage={note.passage} edition={label} />
  return <>
    {(!openBook || note.writing) && <p className="attachment">
      {note.writing}{note.writing && !openBook && ' · '}{!openBook && <bdi>{label}</bdi>}
    </p>}
    <div dir="auto" className={openBook ? 'passage' : 'note-text'}>
      {note.writing ? note.text.split(/\|\|([\s\S]*?)\|\|/).map((part, i) =>
        i % 2 ? <details key={i + part}><summary>Spoiler</summary><span dir="auto">{inline(part)}</span></details>
          : <Fragment key={i}>{inline(part)}</Fragment>) : note.text}
    </div>
  </>
}
