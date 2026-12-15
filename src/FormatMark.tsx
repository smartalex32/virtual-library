import { useEffect, useState } from 'react'
import { BookText, Headphones, Tablet } from 'lucide-react'
import type { ResolvedFormat } from './binding'

export function useBlobUrl(blob?: Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) {
      setUrl(undefined)
      return
    }
    const objectUrl = URL.createObjectURL(blob)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [blob])
  return url
}

export function FormatMark({
  format,
  size = 12,
  className,
}: {
  format?: ResolvedFormat
  size?: number
  className?: string
}) {
  if (!format) return null
  const Icon = format === 'audiobook' ? Headphones : format === 'ebook' ? Tablet : BookText
  return <Icon className={className} size={size} aria-hidden="true" />
}
