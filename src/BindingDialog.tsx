import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import {
  bindingCssVars, bindingDataAttrs, bindingMaterials, bindingPalettes, bindingWears, coverStyles,
  estimateVolumeDimensions, formatMarkers, resolveBinding, spineTypes, volumeBindingKey,
  type BindingCustomization, type BindingMaterial, type BindingPaletteId, type BindingWear,
  type CoverStyle, type FormatMarker, type SpineType,
} from './binding'
import { caseConfig, saveVolumeBinding, ShelfHistory, type CompletedBook, type GuestLibrary } from './catalog'
import { intendedVolumes, volumes } from './display'
import { FormatMark, useBlobUrl } from './FormatMark'
import {
  caseView, defaultDimensions, dimensionLimits, isShelved, isValidDimensions, locationName, placementCaseId,
  PlacementConflict, placeName, previewResize, sameDimensions, shelfGaps, type Dimensions,
} from './nook'
import { checkOriginal, photoTypes } from './photo'
import { editionLabel, ReadingError, type Edition } from './reading'
import { DEFAULT_BOOKCASE_ID } from './scene/layout'
import { ReservedGaps, ShelfDividers, shelfProps, Spines } from './ShelfEditor'
import './binding.css'

export function BindingDialog({
  history,
  library,
  work,
  volumeBookId,
  edition,
  onSaved,
  exit,
}: {
  history: ShelfHistory
  library: GuestLibrary
  work: CompletedBook
  volumeBookId: string
  edition?: Edition
  onSaved: (library: GuestLibrary) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const spineInput = useRef<HTMLInputElement>(null)
  const resizePanelRef = useRef<HTMLDivElement>(null)

  const activeWork = library.books.find(b => b.id === work.id) ?? work
  const activeVolume = volumes(activeWork).find(v => v.book.id === volumeBookId)
  const activeBook = activeVolume?.book ?? activeWork
  const activeEdition = activeVolume?.edition ?? edition
  const placed = library.placements.find(p => p.bookId === volumeBookId)
  // Resizing only considers the bookcase this copy stands in.
  const view = useMemo(() => placed && isShelved(placed) ? caseView(library, placementCaseId(placed)) : library,
    [library, placed])
  const config = caseConfig(library, placed && isShelved(placed) ? placementCaseId(placed) : DEFAULT_BOOKCASE_ID)
  const key = volumeBindingKey(activeWork.id, volumeBookId)
  const savedEntry = activeWork.bindings?.[key]
  const savedBinding = savedEntry?.binding
  const savedRecorded = savedEntry?.recordedDimensions

  const initialDims = savedRecorded ?? placed?.dimensions ?? defaultDimensions
  const [palette, setPalette] = useState<BindingPaletteId | 'auto'>(savedBinding?.palette ?? 'auto')
  const [coverStyle, setCoverStyle] = useState<CoverStyle>(savedBinding?.coverStyle ?? 'classic')
  const [spineType, setSpineType] = useState<SpineType>(savedBinding?.spineType ?? 'classic-serif')
  const [material, setMaterial] = useState<BindingMaterial>(savedBinding?.material ?? 'cloth')
  const [formatMarker, setFormatMarker] = useState<FormatMarker>(savedBinding?.formatMarker ?? 'none')
  const [wear, setWear] = useState<BindingWear>(savedBinding?.wear ?? 'none')
  const [coverImage, setCoverImage] = useState<Blob | undefined>(savedBinding?.coverImage)
  const [spineImage, setSpineImage] = useState<Blob | undefined>(savedBinding?.spineImage)
  const [frameSquareArt, setFrameSquareArt] = useState<boolean>(Boolean(savedBinding?.frameSquareArt))

  const [thickness, setThickness] = useState(String(initialDims.thickness))
  const [height, setHeight] = useState(String(initialDims.height))
  const [depth, setDepth] = useState(String(initialDims.depth))
  const [estimateBasis, setEstimateBasis] = useState('')
  const [previewingResize, setPreviewingResize] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    heading.current?.focus({ preventScroll: true })
    return () => modal.close()
  }, [])

  useEffect(() => {
    if (previewingResize) resizePanelRef.current?.scrollIntoView({ block: 'nearest' })
  }, [previewingResize])

  const draftBinding: BindingCustomization = useMemo(() => ({
    ...(palette !== 'auto' ? { palette } : {}),
    ...(coverStyle !== 'classic' ? { coverStyle } : {}),
    ...(spineType !== 'classic-serif' ? { spineType } : {}),
    ...(material !== 'cloth' ? { material } : {}),
    ...(formatMarker !== 'none' ? { formatMarker } : {}),
    ...(wear !== 'none' ? { wear } : {}),
    ...(coverImage ? { coverImage } : {}),
    ...(spineImage ? { spineImage } : {}),
    ...(frameSquareArt ? { frameSquareArt: true } : {}),
    // Editing one volume keeps its place in a coordinated set.
    ...(savedBinding?.series ? { series: savedBinding.series } : {}),
  }), [palette, coverStyle, spineType, material, formatMarker, wear, coverImage, spineImage, frameSquareArt,
    savedBinding?.series])

  const resolved = useMemo(
    () => resolveBinding(activeBook, activeEdition, draftBinding),
    [activeBook, activeEdition, draftBinding],
  )
  const coverUrl = useBlobUrl(resolved.coverImage)
  const spineUrl = useBlobUrl(resolved.spineImage)

  const parsedDimensions: Dimensions | undefined = useMemo(() => {
    const t = Number(thickness)
    const h = Number(height)
    const d = Number(depth)
    if (!thickness.trim() || !height.trim() || !depth.trim()) return undefined
    const candidate = { thickness: t, height: h, depth: d }
    return isValidDimensions(candidate) ? candidate : undefined
  }, [thickness, height, depth])

  const resizePlan = useMemo(() => {
    if (!placed || !previewingResize || !parsedDimensions) return undefined
    return previewResize(view.placements, volumeBookId, parsedDimensions, view.protection, config)
  }, [placed, previewingResize, parsedDimensions, view, volumeBookId, config])

  const allVolumes = useMemo(() => intendedVolumes(library.books), [library.books])
  const titleFor = (bookId: string) => allVolumes.find(v => v.book.id === bookId)?.book.title ?? 'Book'

  async function pickImage(kind: 'cover' | 'spine', file?: File) {
    setError('')
    setNotice('')
    if (!file) return
    try {
      await checkOriginal(file)
      if (kind === 'cover') setCoverImage(file)
      else setSpineImage(file)
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Choose a readable JPEG, PNG or WebP image.')
    }
  }

  async function saveAppearance() {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await saveVolumeBinding(activeWork.id, volumeBookId, { binding: draftBinding })
      onSaved(saved)
      setNotice(resolved.customized ? 'Binding customization saved.' : 'Automatic binding saved.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Binding customization not saved.')
    } finally {
      setBusy(false)
    }
  }

  async function restoreAutomatic() {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await saveVolumeBinding(activeWork.id, volumeBookId, { binding: null })
      setPalette('auto')
      setCoverStyle('classic')
      setSpineType('classic-serif')
      setMaterial('cloth')
      setFormatMarker('none')
      setWear('none')
      setCoverImage(undefined)
      setSpineImage(undefined)
      setFrameSquareArt(false)
      if (coverInput.current) coverInput.current.value = ''
      if (spineInput.current) spineInput.current.value = ''
      onSaved(saved)
      setNotice('Automatic binding restored.')
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Could not restore automatic binding.')
    } finally {
      setBusy(false)
    }
  }

  async function saveRecordedDimensions() {
    if (busy) return
    if (!parsedDimensions) {
      setError(
        `Enter whole millimetres: thickness ${dimensionLimits.thickness.min}–${dimensionLimits.thickness.max}, ` +
        `height ${dimensionLimits.height.min}–${dimensionLimits.height.max}, depth ${dimensionLimits.depth.min}–${dimensionLimits.depth.max}.`,
      )
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saved = await saveVolumeBinding(activeWork.id, volumeBookId, { recordedDimensions: parsedDimensions })
      onSaved(saved)
      setNotice(
        placed
          ? 'Catalog dimensions saved. Placed neighbors stayed in place.'
          : 'Catalog dimensions saved.',
      )
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.message : 'Dimensions not saved.')
    } finally {
      setBusy(false)
    }
  }

  async function applyResize() {
    if (busy || !placed || !parsedDimensions || !resizePlan || resizePlan.problem || resizePlan.unchanged) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (!savedRecorded || !sameDimensions(savedRecorded, parsedDimensions)) {
        await saveVolumeBinding(activeWork.id, volumeBookId, { recordedDimensions: parsedDimensions })
      }
      const saved = await history.resize(view.placements, volumeBookId, parsedDimensions, view.protection, config)
      const nextPlaced = saved.placements.find(p => p.bookId === volumeBookId)
      setPreviewingResize(false)
      onSaved(saved)
      setNotice(
        nextPlaced
          ? `Resized “${activeBook.title}” on ${placeName(nextPlaced, saved.bookcases)}.`
          : `Resized “${activeBook.title}”.`,
      )
    } catch (cause) {
      setError(
        cause instanceof PlacementConflict || cause instanceof ReadingError
          ? cause.message
          : 'Resize not applied. Free up shelf space and try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  const fit = (ok: boolean) => (ok ? undefined : 'over')
  const dimsInvalidMessage = !parsedDimensions
    ? `Enter whole millimetres: thickness ${dimensionLimits.thickness.min}–${dimensionLimits.thickness.max}, ` +
      `height ${dimensionLimits.height.min}–${dimensionLimits.height.max}, depth ${dimensionLimits.depth.min}–${dimensionLimits.depth.max}.`
    : ''

  return (
    <dialog
      ref={dialog}
      className="history binding-dialog"
      aria-labelledby="binding-title"
      onKeyDown={event => {
        if (event.key === 'Escape') event.stopPropagation()
      }}
      onCancel={event => {
        event.preventDefault()
        event.stopPropagation()
        if (!busy) exit()
      }}
    >
      <button className="dismiss" aria-label="Close binding editor" onClick={exit} disabled={busy}>
        <X size={20} />
      </button>
      <h2 id="binding-title" ref={heading} tabIndex={-1}>Personalize binding</h2>
      <p className="work">
        <bdi>{activeBook.title}</bdi> · <bdi>{activeBook.author}</bdi>
        {activeEdition ? <> · <bdi>{editionLabel(activeEdition)}</bdi></> : null}
      </p>

      {error && <p role="alert">{error}</p>}
      {!error && notice && <p role="status">{notice}</p>}

      <section className="binding-preview-card" aria-label="Binding preview">
        <div className="binding-preview-stage" style={bindingCssVars(resolved)} {...bindingDataAttrs(resolved)}>
          <div className="preview-spine" aria-hidden="true">
            {spineUrl && <img className="binding-art-img" src={spineUrl} alt="" />}
            <span className="preview-spine-title"><bdi>{activeBook.title}</bdi></span>
            <FormatMark format={resolved.resolvedFormat} size={13} className="preview-format-mark" />
          </div>
          <div
            className="preview-cover"
            aria-hidden="true"
            data-square={resolved.frameSquareArt || undefined}
          >
            {coverUrl ? (
              <div className="preview-cover-art">
                <img src={coverUrl} alt="" />
              </div>
            ) : (
              <>
                <span className="preview-cover-title"><bdi>{activeBook.title}</bdi></span>
                <span className="preview-cover-ornament">❧</span>
                <span className="preview-cover-author"><bdi>{activeBook.author}</bdi></span>
              </>
            )}
            <FormatMark format={resolved.resolvedFormat} size={14} className="preview-cover-mark" />
          </div>
        </div>
        <div className="binding-preview-meta">
          <strong>{resolved.customized ? 'Customized binding' : 'Automatic binding'}</strong>
          <span>{resolved.paletteLabel} · {bindingMaterials.find(m => m.id === resolved.material)?.label}</span>
          <span>
            {resolved.completions} {resolved.completions === 1 ? 'completed read' : 'completed reads'}
            {resolved.resolvedWear !== 'none' ? ` · ${resolved.resolvedWear === 'well-loved' ? 'Well-loved wear' : 'Light wear'}` : ''}
          </span>
          {resolved.series && (
            <span>
              Coordinated set{resolved.series.setName ? <> “<bdi>{resolved.series.setName}</bdi>”</> : ''} ·{' '}
              {resolved.series.numberLabel ?? `Book ${resolved.series.index + 1}`} of {resolved.series.count}
              {resolved.series.panorama !== 'none' ? ' · The panorama covers spine artwork' : ''}
            </span>
          )}
        </div>
      </section>

      <fieldset className="binding-section">
        <legend>Cover &amp; spine appearance</legend>
        <div className="palette-grid" role="radiogroup" aria-label="Binding color">
          <label className="palette-choice">
            <input
              type="radio"
              name="binding-palette"
              checked={palette === 'auto'}
              disabled={busy}
              onChange={() => { setPalette('auto'); setError(''); setNotice('') }}
            />
            <span className="palette-swatch" style={{ background: bindingCssVars(resolveBinding(activeBook, activeEdition, {}) )['--binding-color'] }} aria-hidden="true" />
            <span>Auto</span>
          </label>
          {bindingPalettes.map(item => (
            <label className="palette-choice" key={item.id}>
              <input
                type="radio"
                name="binding-palette"
                checked={palette === item.id}
                disabled={busy}
                onChange={() => { setPalette(item.id); setError(''); setNotice('') }}
              />
              <span className="palette-swatch" style={{ background: item.color }} aria-hidden="true" />
              <span>{item.label}</span>
            </label>
          ))}
        </div>

        <div className="named binding-selects">
          <label>
            Cover style
            <select
              value={coverStyle}
              disabled={busy}
              onChange={event => { setCoverStyle(event.target.value as CoverStyle); setError(''); setNotice('') }}
            >
              {coverStyles.map(style => <option key={style.id} value={style.id}>{style.label}</option>)}
            </select>
          </label>
          <label>
            Spine lettering
            <select
              value={spineType}
              disabled={busy}
              onChange={event => { setSpineType(event.target.value as SpineType); setError(''); setNotice('') }}
            >
              {spineTypes.map(type => <option key={type.id} value={type.id}>{type.label}</option>)}
            </select>
          </label>
          <label>
            Material
            <select
              value={material}
              disabled={busy}
              onChange={event => { setMaterial(event.target.value as BindingMaterial); setError(''); setNotice('') }}
            >
              {bindingMaterials.map(mat => <option key={mat.id} value={mat.id}>{mat.label}</option>)}
            </select>
          </label>
          <label>
            Format mark
            <select
              value={formatMarker}
              disabled={busy}
              onChange={event => { setFormatMarker(event.target.value as FormatMarker); setError(''); setNotice('') }}
            >
              {formatMarkers.map(mark => <option key={mark.id} value={mark.id}>{mark.label}</option>)}
            </select>
          </label>
          <label>
            Wear
            <select
              value={wear}
              disabled={busy}
              onChange={event => { setWear(event.target.value as BindingWear); setError(''); setNotice('') }}
            >
              {bindingWears.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select>
          </label>
        </div>

        <div className="binding-uploads">
          <div className="binding-upload-row">
            <label>
              Cover artwork (optional)
              <input
                ref={coverInput}
                type="file"
                accept={photoTypes.join(',')}
                disabled={busy}
                onChange={event => void pickImage('cover', event.target.files?.[0])}
              />
            </label>
            {coverImage && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setCoverImage(undefined)
                  if (coverInput.current) coverInput.current.value = ''
                }}
              >
                Remove cover image
              </button>
            )}
          </div>
          <label className="confirmation binding-square-toggle">
            <input
              type="checkbox"
              checked={frameSquareArt || coverStyle === 'audiobook-square'}
              disabled={busy || coverStyle === 'audiobook-square'}
              onChange={event => setFrameSquareArt(event.target.checked)}
            />
            Frame square art without stretching
          </label>
          <div className="binding-upload-row">
            <label>
              Spine artwork (optional)
              <input
                ref={spineInput}
                type="file"
                accept={photoTypes.join(',')}
                disabled={busy}
                onChange={event => void pickImage('spine', event.target.files?.[0])}
              />
            </label>
            {spineImage && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() => {
                  setSpineImage(undefined)
                  if (spineInput.current) spineInput.current.value = ''
                }}
              >
                Remove spine image
              </button>
            )}
          </div>
        </div>

        <div className="history-actions binding-action-row">
          <button type="button" className="secondary" disabled={busy} onClick={() => void restoreAutomatic()}>
            Restore automatic binding
          </button>
          <button type="button" disabled={busy} onClick={() => void saveAppearance()}>
            {busy ? 'Saving…' : 'Save binding'}
          </button>
        </div>
      </fieldset>

      <fieldset className="binding-section">
        <legend>Dimensions &amp; shelf fit</legend>
        {placed ? (
          <p className="binding-note">
            Currently placed at <strong>{placeName(placed, library.bookcases)}</strong> using display size{' '}
            <strong>{placed.dimensions.thickness} × {placed.dimensions.height} × {placed.dimensions.depth} mm</strong>.
            Saving catalog dimensions updates the record without shifting neighbors; resize separately when ready.
          </p>
        ) : (
          <p className="binding-note">
            Set the volume’s dimensions in millimetres. Future placements will use this size.
          </p>
        )}
        {placed && savedRecorded && !sameDimensions(savedRecorded, placed.dimensions) && (
          <p className="binding-diff-note">
            Recorded size ({savedRecorded.thickness} × {savedRecorded.height} × {savedRecorded.depth} mm) differs from placed shelf size.
          </p>
        )}

        <div className="dimension-inputs">
          <label>
            Thickness (mm)
            <input
              type="number"
              inputMode="numeric"
              min={dimensionLimits.thickness.min}
              max={dimensionLimits.thickness.max}
              value={thickness}
              disabled={busy}
              onChange={event => { setThickness(event.target.value); setError(''); setNotice('') }}
            />
          </label>
          <label>
            Height (mm)
            <input
              type="number"
              inputMode="numeric"
              min={dimensionLimits.height.min}
              max={dimensionLimits.height.max}
              value={height}
              disabled={busy}
              onChange={event => { setHeight(event.target.value); setError(''); setNotice('') }}
            />
          </label>
          <label>
            Depth (mm)
            <input
              type="number"
              inputMode="numeric"
              min={dimensionLimits.depth.min}
              max={dimensionLimits.depth.max}
              value={depth}
              disabled={busy}
              onChange={event => { setDepth(event.target.value); setError(''); setNotice('') }}
            />
          </label>
        </div>

        <div className="binding-helper-actions">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              const est = estimateVolumeDimensions(activeBook, activeEdition)
              setThickness(String(est.dimensions.thickness))
              setHeight(String(est.dimensions.height))
              setDepth(String(est.dimensions.depth))
              setEstimateBasis(est.basis)
              setError('')
              setNotice('')
            }}
          >
            Estimate from edition
          </button>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => {
              setThickness(String(defaultDimensions.thickness))
              setHeight(String(defaultDimensions.height))
              setDepth(String(defaultDimensions.depth))
              setEstimateBasis(`Standard edition size (${defaultDimensions.thickness} × ${defaultDimensions.height} × ${defaultDimensions.depth} mm)`)
              setError('')
              setNotice('')
            }}
          >
            Standard size
          </button>
        </div>
        {estimateBasis && <p className="binding-note">{estimateBasis}</p>}
        {dimsInvalidMessage && <p className="binding-note">{dimsInvalidMessage}</p>}

        <div className="history-actions binding-action-row">
          <button type="button" className="secondary" disabled={busy || !parsedDimensions} onClick={() => void saveRecordedDimensions()}>
            Save dimensions
          </button>
          {placed && (
            <button
              type="button"
              disabled={busy || !parsedDimensions || sameDimensions(parsedDimensions, placed.dimensions)}
              onClick={() => {
                setError('')
                setNotice('')
                setPreviewingResize(true)
              }}
            >
              Preview resize
            </button>
          )}
        </div>

        {placed && previewingResize && resizePlan && (
          <div ref={resizePanelRef} className="resize-preview-panel" aria-live="polite">
            {resizePlan.surface !== 'desk' ? (
              <div className="editor-row resize-shelf-preview">
                <strong>Shelf {resizePlan.surface} · {resizePlan.problem ? 'Blocked' : 'Resize preview'}</strong>
                <div className="shelf" role="group" aria-label="Resize shelf preview"
                  {...shelfProps(config, resizePlan.surface)}>
                  <ShelfDividers config={config} shelf={resizePlan.surface} />
                  <Spines
                    books={allVolumes.map(v => v.book)}
                    placements={resizePlan.row}
                    highlight={resizePlan.problem ? undefined : volumeBookId}
                    config={config}
                  />
                  <ReservedGaps gaps={shelfGaps(view.protection, resizePlan.surface)} config={config} />
                </div>
              </div>
            ) : (
              <p className="binding-note">
                <strong>Reading desk</strong> · {resizePlan.toDimensions.thickness} × {resizePlan.toDimensions.height} × {resizePlan.toDimensions.depth} mm
              </p>
            )}

            <div className="change-summary">
              {resizePlan.problem ? (
                <>
                  <strong role="alert">{resizePlan.problem}</strong>
                  {resizePlan.alternatives.length > 0 && (
                    <p>
                      Available space:{' '}
                      {resizePlan.alternatives
                        .slice(0, 3)
                        .map(alt => (alt.kind === 'desk' ? 'Reading desk' : locationName(alt.position)))
                        .join(' · ')}
                    </p>
                  )}
                </>
              ) : resizePlan.unchanged ? (
                <p>Change thickness, height, or depth to preview a resize.</p>
              ) : (
                <>
                  <strong>
                    {resizePlan.fromDimensions.thickness} × {resizePlan.fromDimensions.height} × {resizePlan.fromDimensions.depth} mm →{' '}
                    {resizePlan.toDimensions.thickness} × {resizePlan.toDimensions.height} × {resizePlan.toDimensions.depth} mm
                  </strong>
                  {(() => {
                    const nextSelf = resizePlan.surface !== 'desk'
                      ? resizePlan.after.find(p => p.copyId === resizePlan.copyId)
                      : undefined
                    if (nextSelf && isShelved(placed) && isShelved(nextSelf) && nextSelf.offset !== placed.offset) {
                      return <p>“{activeBook.title}” shifts from {placed.offset} to {nextSelf.offset} mm.</p>
                    }
                    return null
                  })()}
                  {resizePlan.shifts.length ? (
                    resizePlan.shifts.map((shift, index) => (
                      <p key={index}>
                        {shift.kind === 'offset'
                          ? `“${titleFor(shift.bookId)}” moves from ${shift.from} to ${shift.to} mm.`
                          : `“${titleFor(shift.bookId)}” settles from ${shift.from} to ${shift.to} mm up.`}
                      </p>
                    ))
                  ) : (
                    <p>No other books move.</p>
                  )}
                </>
              )}
              <p className="clearance" aria-label="Resized clearance">
                <span data-fit={fit(resizePlan.clearance.widthFits)}>
                  Width {resizePlan.clearance.width} of {resizePlan.clearance.shelfWidth} mm
                </span>
                <span data-fit={fit(resizePlan.clearance.heightFits)}>
                  Height {resizePlan.clearance.height} of {resizePlan.clearance.shelfHeight} mm
                </span>
                <span data-fit={fit(resizePlan.clearance.depthFits)}>
                  Depth {resizePlan.clearance.depth} of {resizePlan.clearance.shelfDepth} mm
                </span>
                {resizePlan.clearance.overhang > 0 && (
                  <span>Overhangs {resizePlan.clearance.overhang} of {resizePlan.clearance.maxOverhang} mm</span>
                )}
                {resizePlan.clearance.stackCount !== undefined && (
                  <span>Stack of {resizePlan.clearance.stackCount}, resting {resizePlan.clearance.elevation} mm up</span>
                )}
              </p>
            </div>

            <div className="history-actions binding-action-row">
              <button type="button" className="secondary" disabled={busy} onClick={() => setPreviewingResize(false)}>
                Cancel resize
              </button>
              <button
                type="button"
                disabled={busy || !!resizePlan.problem || resizePlan.unchanged}
                onClick={() => void applyResize()}
              >
                {busy ? 'Resizing…' : 'Apply resize'}
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </dialog>
  )
}
