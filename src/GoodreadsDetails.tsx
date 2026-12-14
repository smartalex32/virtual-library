import type { ImportRecord } from './reading'

export function GoodreadsDetails({ data }: { data: NonNullable<ImportRecord['goodreads']> }) {
  return <>
    <p>Exclusive shelf · <bdi>{data.shelf || 'Unknown'}</bdi></p>
    {data.isbn && <p>ISBN · <bdi>{data.isbn}</bdi></p>}
    {data.isbn13 && <p>ISBN13 · <bdi>{data.isbn13}</bdi></p>}
  </>
}
