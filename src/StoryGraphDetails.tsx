import type { ImportRecord } from './reading'

export function StoryGraphDetails({ data, invalid, history }: {
  data: NonNullable<ImportRecord['storygraph']>
  invalid?: boolean
  history?: boolean
}) {
  return <>
    <p>Read status · <bdi>{data.status || 'Unknown'}</bdi></p>
    {data.uid && <p>ISBN/UID · <bdi>{data.uid}</bdi></p>}
    {!history && !data.binding && !data.uid && <p>Unknown edition</p>}
    {invalid && <p>Read count · <bdi>{data.count || 'Missing'}</bdi></p>}
    {history && Number(data.count) > 1 && <p>Read {data.ordinal} of {data.count}</p>}
    {data.started && <p>Started · <bdi className="together">{data.started}</bdi></p>}
    {(invalid || data.status !== 'read') && data.raw && <p>Dates read · <bdi>{data.raw}</bdi></p>}
    {invalid && data.last && <p>Last date read · <bdi>{data.last}</bdi></p>}
  </>
}
