import type { ResolvedSeries } from './binding'
import { useBlobUrl } from './FormatMark'
import { panoramaHeight, panoramaShapes, panoramaWidth } from './series'

/** One volume's window of a series panorama, stretched to fill its spine. */
export function PanoramaSlice({ series }: { series?: ResolvedSeries }) {
  const url = useBlobUrl(series?.panorama === 'custom' ? series.panoramaImage : undefined)
  if (!series || series.panorama === 'none') return null
  const { sliceStart, sliceEnd, panorama } = series
  const span = sliceEnd - sliceStart
  return <span className="spine-panorama" aria-hidden="true">
    {panorama === 'custom'
      ? url && <img src={url} alt="" style={{ width: `${100 / span}%`, left: `${-sliceStart / span * 100}%` }} />
      : <svg viewBox={`${sliceStart * panoramaWidth} 0 ${span * panoramaWidth} ${panoramaHeight}`}
        preserveAspectRatio="none" aria-hidden="true">
        {panoramaShapes(panorama).map((shape, i) =>
          <path key={i} d={shape.d} fill={shape.fill ?? 'none'} stroke={shape.stroke} strokeWidth={shape.width} />)}
      </svg>}
  </span>
}
