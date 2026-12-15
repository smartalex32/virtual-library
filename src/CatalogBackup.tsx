import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, X } from 'lucide-react'
import { CsvImport } from './CsvImport'
import { verifyCatalog } from './backup'
import { CatalogOccupied, exportCatalog, restoreCatalog, type BookInput, type GuestLibrary } from './catalog'

export function ExportButton({ unsaved }: { unsaved?: BookInput }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  async function download() {
    setBusy(true)
    setError(false)
    try {
      const file = await exportCatalog(unsaved)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([file], { type: 'application/json' }))
      link.download = unsaved ? 'virtual-library-rescue.json' : 'virtual-library.json'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return <>
    <button type="button" disabled={busy} onClick={download}>
      <Download size={18} aria-hidden />
      {busy ? 'Preparing file…' : unsaved ? 'Export with unsaved book' : 'Export catalog'}
    </button>
    {error && <p role="alert">Couldn’t create the file. Keep this tab open and try again.</p>}
  </>
}

export function CatalogFiles({ empty, onSaved }: {
  empty: boolean
  onSaved: (library: GuestLibrary) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const [preview, setPreview] = useState<{ file: string; count: number; displayed: number }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [importing, setImporting] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (!busy && (preview || error)) feedback.current?.scrollIntoView({ block: 'nearest' })
  }, [busy, preview, error])

  async function check(file: File) {
    setBusy(true)
    setPreview(undefined)
    setError('')
    try {
      const text = await file.text()
      const library = await verifyCatalog(text)
      setPreview({ file: text, count: library.books.length + (library.unfinished?.length ?? 0), displayed: library.placements.length })
    } catch {
      setError('This file is damaged or unsupported. Choose a Virtual Library JSON export.')
    } finally {
      setBusy(false)
    }
  }

  async function restore() {
    if (!preview || busy) return
    setBusy(true)
    setError('')
    try {
      const library = await restoreCatalog(preview.file)
      onSaved(library)
      setNotice('Catalog restored in this browser.')
      dialog.current?.close()
    } catch (cause) {
      setError(cause instanceof CatalogOccupied ? cause.message :
        'Restore failed. Keep your file, free up space on this device and try again.')
    } finally {
      setBusy(false)
    }
  }

  return <>
    <div className="file-actions">
      <button className="secondary" aria-haspopup="dialog" onClick={() => {
        setNotice('')
        setError('')
        setPreview(undefined)
        dialog.current?.showModal()
      }}>
        <Download size={18} aria-hidden />Export &amp; restore
      </button>
      <button className="secondary" aria-haspopup="dialog" onClick={() => {
        setNotice('')
        setImporting(true)
      }}>
        <FileUp size={18} aria-hidden />Import CSV
      </button>
    </div>
    {importing && <CsvImport onSaved={onSaved} close={message => {
      setImporting(false)
      setNotice(message ?? '')
    }} />}
    <span aria-live="polite">{notice}</span>
    <dialog ref={dialog} className="backup" aria-labelledby="backup-title"
      onCancel={event => { if (busy) event.preventDefault() }}>
      <button className="close-backup" aria-label="Close" disabled={busy} onClick={() => dialog.current?.close()}>
        <X size={20} aria-hidden />
      </button>
      <h2 id="backup-title">Export &amp; restore</h2>
      <div>
        <p>Download your saved books, reading progress, journal entries, original photos, revisions, recoverable trash and positions as a JSON file. Keep this unencrypted file private.</p>
        <ExportButton />
      </div>
      <div>
        <h3>Restore from a file</h3>
        <p>{empty ? 'Choose an export to check it before restoring.' :
          'To protect your books, restore in an empty guest library on another browser or device.'}</p>
        {empty && <>
          <input ref={picker} hidden type="file" accept=".json,application/json" onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void check(file)
          }} />
          <button className="secondary" disabled={busy} onClick={() => picker.current?.click()}>
            <FileUp size={18} aria-hidden />Choose file
          </button>
          <div ref={feedback}>
            <div aria-live="polite">
              {busy ? (preview ? 'Restoring catalog…' : 'Checking catalog…') : preview &&
                <p>Verified · {preview.count} {preview.count === 1 ? 'book' : 'books'} · {preview.displayed} on display</p>}
            </div>
            {preview && <button disabled={busy} onClick={restore}>Restore catalog</button>}
            {error && <p role="alert">{error}</p>}
          </div>
        </>}
      </div>
    </dialog>
  </>
}
