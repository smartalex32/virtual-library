import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { checkOriginal, photoTypes, type MemoryPhoto } from './photo'

function usePhotoUrl(original?: Blob) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!original) return
    const source = URL.createObjectURL(original)
    setUrl(source)
    return () => URL.revokeObjectURL(source)
  }, [original])
  return url
}

export function PhotoFields({ setError }: { setError: (message: string) => void }) {
  const [file, select] = useState<File>()
  const [preview, show] = useState<File>()
  const url = usePhotoUrl(preview)
  useEffect(() => {
    if (!file) return
    let current = true
    checkOriginal(file).then(() => {
      if (current) show(file)
    }, cause => {
      if (current) setError(cause.message)
    })
    return () => { current = false }
  }, [file, setError])
  return <div className="photo-fields">
    <div>
      <label>Private photo
        <input type="file" name="photo" required accept={photoTypes.join(',')} aria-describedby="photo-help"
          onChange={event => { show(undefined); setError(''); select(event.target.files?.[0]) }} />
      </label>
      <p id="photo-help">JPEG, PNG or WebP. Removing the book insert keeps the original in your journal.</p>
    </div>
    {preview && url && <img src={url} alt="Selected photo" />}
    <label>Caption<input name="caption" required dir="auto" /></label>
  </div>
}

export function PhotoPrint({ photo, inBook }: { photo: MemoryPhoto; inBook?: boolean }) {
  const url = usePhotoUrl(photo.original)
  return <figure className="memory-photo">
    {url && <img src={url} alt={photo.caption} loading="lazy" />}
    <figcaption dir="auto">{photo.caption}</figcaption>
    {!inBook && url && <a href={url} download={'memory.' + photo.original.type.slice(6)}>
      <Download size={16} aria-hidden />Download original
    </a>}
  </figure>
}
