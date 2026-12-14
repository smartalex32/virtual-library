import { passageLabel, type Passage } from './journal'
import './quotation.css'

export function Quotation({ text, passage, edition }: { text: string; passage: Passage; edition: string }) {
  return <figure className="quotation">
    <blockquote dir="auto">{text}</blockquote>
    <figcaption><bdi>{edition}</bdi> · <bdi>{passageLabel(passage)}</bdi></figcaption>
  </figure>
}
