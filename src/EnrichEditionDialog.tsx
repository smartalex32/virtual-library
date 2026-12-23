import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { bindingCssVars, bindingDataAttrs, resolveBinding, volumeBindingKey } from './binding'
import { applyEditionEnrichment, type CompletedBook, type GuestLibrary } from './catalog'
import { volumes } from './display'
import {
  buildEnrichmentProposal,
  createOpenLibraryProvider,
  EnrichmentError,
  existingIsbnForWork,
  fetchCoverForMatch,
  lookupEditionEnrichment,
  normalizeIsbn,
  type EnrichmentFieldKey,
  type EnrichmentMatch,
  type EnrichmentProvider,
} from './enrichment'
import { FormatMark, useBlobUrl } from './FormatMark'
import { editionLabel, historyOf, ReadingError, type Edition } from './reading'
import './binding.css'
import './enrichment.css'

export function EnrichEditionDialog({
  library,
  work,
  volumeBookId,
  edition,
  provider: customProvider,
  onSaved,
  exit,
}: {
  library: GuestLibrary
  work: CompletedBook
  volumeBookId: string
  edition?: Edition
  provider?: EnrichmentProvider
  onSaved: (library: GuestLibrary) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const coverAbortRef = useRef<AbortController | null>(null)

  const activeWork = library.books.find(b => b.id === work.id) ?? work
  const activeVolume = volumes(activeWork).find(v => v.book.id === volumeBookId)
  const activeBook = activeVolume?.book ?? activeWork
  const activeEdition = (edition ? historyOf(activeWork).editions.find(e => e.id === edition.id) : undefined) ??
    activeVolume?.edition ??
    edition
  const isExtraOrSplitPart = volumeBookId !== activeWork.id || Boolean(activeWork.display?.omnibus?.split)
  const queryTitle = activeWork.display?.omnibus?.split ? activeBook.title : activeWork.title
  const key = volumeBindingKey(activeWork.id, volumeBookId)
  const existingEnrichment = activeWork.bindings?.[key]?.enrichment

  const [isbnInput, setIsbnInput] = useState(() => existingIsbnForWork(activeWork, volumeBookId, activeEdition?.id) ?? '')
  const [consent, setConsent] = useState(false)
  const [stage, setStage] = useState<'consent' | 'compare'>('consent')
  const [lookingUp, setLookingUp] = useState(false)
  const [fetchingCover, setFetchingCover] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [matches, setMatches] = useState<EnrichmentMatch[]>([])
  const [lookupSeq, setLookupSeq] = useState(0)
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [activeProvider, setActiveProvider] = useState<EnrichmentProvider | undefined>(customProvider)
  const [selectedFields, setSelectedFields] = useState<Set<EnrichmentFieldKey>>(() => new Set())

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    heading.current?.focus({ preventScroll: true })
    return () => {
      abortRef.current?.abort()
      coverAbortRef.current?.abort()
      modal.close()
    }
  }, [])

  const selectedMatch = matches[selectedIndex]

  const proposal = useMemo(() => {
    if (!selectedMatch) return undefined
    return buildEnrichmentProposal({
      work: activeWork,
      volumeBookId,
      edition: activeEdition,
      match: selectedMatch,
      isExtraOrSplitPart,
    })
  }, [activeWork, volumeBookId, activeEdition, selectedMatch, isExtraOrSplitPart])

  const currentResolved = useMemo(
    () => resolveBinding(activeBook, activeEdition),
    [activeBook, activeEdition],
  )
  const currentCoverUrl = useBlobUrl(currentResolved.coverImage)
  const proposedCoverUrl = useBlobUrl(selectedMatch?.cover.permission === 'permitted' ? selectedMatch.cover.blob : undefined)

  useEffect(() => {
    if (!proposal) return
    const defaults = new Set<EnrichmentFieldKey>()
    for (const field of proposal.fields) {
      if (!field.same && field.defaultSelected) defaults.add(field.key)
    }
    if (proposal.coverStatus === 'available' && proposal.coverDefaultSelected) {
      defaults.add('coverImage')
    }
    setSelectedFields(defaults)
  }, [lookupSeq, selectedIndex]) // eslint-disable-line react-hooks/exhaustive-deps

  function cancelActiveLookup() {
    abortRef.current?.abort()
    abortRef.current = null
    setLookingUp(false)
  }

  async function runLookup() {
    if (lookingUp || saving) return
    if (!consent) {
      setError(`Grant permission above before contacting ${providerLabel}.`)
      return
    }
    const rawIsbn = isbnInput.trim()
    const normalized = normalizeIsbn(rawIsbn)
    if (rawIsbn && !normalized) {
      setError('Enter a valid 10- or 13-digit ISBN, or leave the ISBN field blank.')
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setLookingUp(true)
    setError('')

    try {
      const provider = customProvider ?? createOpenLibraryProvider()
      const result = await lookupEditionEnrichment(
        {
          title: queryTitle,
          author: activeBook.author,
          ...(normalized ? { isbn: normalized } : {}),
          ...(activeEdition?.format ? { format: activeEdition.format } : {}),
        },
        {
          consent: true,
          provider,
          signal: controller.signal,
        },
      )
      setActiveProvider(result.provider)
      setMatches(result.matches)
      setSelectedIndex(0)
      setLookupSeq(seq => seq + 1)
      setStage('compare')
    } catch (cause) {
      if (controller.signal.aborted) return
      setError(
        cause instanceof EnrichmentError || cause instanceof ReadingError
          ? cause.message
          : 'Edition lookup failed. Your book stays inspectable with original artwork and local edits intact.',
      )
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      setLookingUp(false)
    }
  }

  async function selectCandidate(nextIndex: number) {
    coverAbortRef.current?.abort()
    coverAbortRef.current = null
    setFetchingCover(false)
    setSelectedIndex(nextIndex)
    setError('')
    const candidate = matches[nextIndex]
    if (!candidate || candidate.cover.permission !== 'permitted' || candidate.cover.blob || !candidate.cover.url) {
      return
    }
    const controller = new AbortController()
    coverAbortRef.current = controller
    setFetchingCover(true)
    try {
      const enriched = await fetchCoverForMatch(candidate, {
        provider: activeProvider ?? customProvider ?? createOpenLibraryProvider(),
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      setMatches(prev => prev.map((item, idx) => (idx === nextIndex ? enriched : item)))
      if (enriched.cover.permission === 'permitted' && enriched.cover.blob && !currentResolved.coverImage) {
        setSelectedFields(prev => {
          const next = new Set(prev)
          next.add('coverImage')
          return next
        })
      }
    } catch {
      // fetchCoverForMatch falls back to missing artwork on non-abort failures
    } finally {
      if (coverAbortRef.current === controller) {
        coverAbortRef.current = null
        setFetchingCover(false)
      }
    }
  }

  function toggleField(fieldKey: EnrichmentFieldKey) {
    setSelectedFields(prev => {
      const next = new Set(prev)
      if (next.has(fieldKey)) next.delete(fieldKey)
      else next.add(fieldKey)
      return next
    })
  }

  async function applySelected() {
    if (!selectedMatch || !selectedFields.size || saving || fetchingCover) return
    setSaving(true)
    setError('')
    try {
      const saved = await applyEditionEnrichment(activeWork.id, volumeBookId, {
        match: selectedMatch,
        selectedFields: [...selectedFields],
        editionId: activeEdition?.id,
      })
      onSaved(saved)
      exit()
    } catch (cause) {
      setError(
        cause instanceof ReadingError
          ? cause.message
          : 'Could not save edition changes. Your local record remains unchanged.',
      )
    } finally {
      setSaving(false)
    }
  }

  const providerLabel = activeProvider?.name ?? customProvider?.name ?? 'Open Library'
  const providerHost = activeProvider?.host ?? customProvider?.host ?? 'openlibrary.org'

  return (
    <dialog
      ref={dialog}
      className="history enrich-dialog"
      aria-labelledby="enrich-title"
      onKeyDown={event => {
        if (event.key === 'Escape') event.stopPropagation()
      }}
      onCancel={event => {
        event.preventDefault()
        event.stopPropagation()
        if (lookingUp) cancelActiveLookup()
        else if (!saving) exit()
      }}
    >
      <button
        className="dismiss"
        aria-label="Close edition enrichment"
        onClick={() => {
          if (lookingUp) cancelActiveLookup()
          exit()
        }}
        disabled={saving}
      >
        <X size={20} />
      </button>

      <h2 id="enrich-title" ref={heading} tabIndex={-1}>Enrich edition</h2>
      <p className="work">
        <bdi>{activeBook.title}</bdi> · <bdi>{activeBook.author}</bdi>
        {activeEdition ? <> · <bdi>{editionLabel(activeEdition)}</bdi></> : null}
      </p>

      {error && <p role="alert">{error}</p>}

      {stage === 'consent' ? (
        <div className="enrich-consent-panel">
          <div className="enrich-disclosure">
            <h3>What leaves this device</h3>
            <p className="enrich-provider-line">
              Provider: <strong>{providerLabel}</strong> ({providerHost})
            </p>
            <dl className="enrich-query-summary">
              <div>
                <dt>Title</dt>
                <dd><bdi>{queryTitle}</bdi></dd>
              </div>
              <div>
                <dt>Author</dt>
                <dd><bdi>{activeBook.author}</bdi></dd>
              </div>
            </dl>
            <label className="enrich-isbn-field">
              ISBN (optional)
              <input
                id="enrich-isbn"
                type="text"
                inputMode="text"
                placeholder="e.g. 9780441013593"
                value={isbnInput}
                disabled={lookingUp || saving}
                onChange={event => { setIsbnInput(event.target.value); setError('') }}
              />
            </label>
            <p className="enrich-privacy-note">
              No lookup starts until you grant permission below. Private dates, ratings, journal entries, and shelf positions remain local.
            </p>
            {existingEnrichment && (
              <p className="enrich-previous-note">
                Previously enriched from {existingEnrichment.provider} ({existingEnrichment.recordId}).
              </p>
            )}
          </div>

          <label className="enrich-consent-check" htmlFor="enrich-consent">
            <input
              id="enrich-consent"
              type="checkbox"
              checked={consent}
              disabled={lookingUp || saving}
              onChange={event => { setConsent(event.target.checked); setError('') }}
            />
            <span>
              Allow sending this title, author, and optional ISBN to {providerLabel} to compare edition metadata and permitted cover art.
            </span>
          </label>

          {lookingUp && (
            <p role="status" className="enrich-status">
              Looking up edition details on {providerLabel}…
            </p>
          )}

          <div className="enrich-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                if (lookingUp) cancelActiveLookup()
                else exit()
              }}
            >
              {lookingUp ? 'Cancel lookup' : 'Cancel'}
            </button>
            {!lookingUp && (
              <button
                type="button"
                disabled={!consent || saving}
                onClick={() => void runLookup()}
              >
                Look up edition
              </button>
            )}
          </div>
        </div>
      ) : proposal && selectedMatch ? (
        <div className="enrich-compare-panel">
          <div className="enrich-source-bar">
            <div>
              <strong>Matched from {selectedMatch.source}</strong>
              <p className="enrich-source-meta">
                Record: <code>{selectedMatch.id}</code>
                {selectedMatch.sourceUrl && /^https?:\/\//i.test(selectedMatch.sourceUrl) && (
                  <>
                    {' · '}
                    <a href={selectedMatch.sourceUrl} target="_blank" rel="noreferrer">
                      View source record
                    </a>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              className="secondary enrich-back-btn"
              disabled={saving || fetchingCover}
              onClick={() => {
                coverAbortRef.current?.abort()
                coverAbortRef.current = null
                setFetchingCover(false)
                setStage('consent')
                setError('')
              }}
            >
              Search again
            </button>
          </div>

          {matches.length > 1 && (
            <label className="enrich-candidate-select">
              Matched editions ({matches.length})
              <select
                value={selectedIndex}
                disabled={saving || fetchingCover}
                onChange={event => void selectCandidate(Number(event.target.value))}
              >
                {matches.map((item, idx) => (
                  <option key={`${item.id}-${idx}`} value={idx}>
                    {item.title} — {item.author}{item.editionName ? ` (${item.editionName})` : ''}
                  </option>
                ))}
              </select>
            </label>
          )}

          <section className="enrich-artwork-section" aria-label="Cover artwork comparison">
            <div className="enrich-artwork-grid">
              <div className="enrich-art-card">
                <span className="enrich-art-heading">Current cover</span>
                <div className="binding-preview-stage enrich-art-stage" style={bindingCssVars(currentResolved)} {...bindingDataAttrs(currentResolved)}>
                  <div className="preview-cover" data-square={currentResolved.frameSquareArt || undefined}>
                    {currentCoverUrl ? (
                      <div className="preview-cover-art">
                        <img src={currentCoverUrl} alt="" />
                      </div>
                    ) : (
                      <>
                        <span className="preview-cover-title"><bdi>{activeBook.title}</bdi></span>
                        <span className="preview-cover-ornament" aria-hidden="true">❧</span>
                        <span className="preview-cover-author"><bdi>{activeBook.author}</bdi></span>
                      </>
                    )}
                    <FormatMark format={currentResolved.resolvedFormat} size={14} className="preview-cover-mark" />
                  </div>
                </div>
                <span className="enrich-art-caption">
                  {currentCoverUrl ? 'Reader cover artwork' : 'Generated typographic binding'}
                </span>
              </div>

              <div className="enrich-art-card">
                <span className="enrich-art-heading">From {selectedMatch.source}</span>
                {fetchingCover ? (
                  <div className="enrich-art-placeholder" role="status">
                    <strong>Loading artwork…</strong>
                    <span>Generated binding stays ready</span>
                  </div>
                ) : proposal.coverStatus === 'available' && proposedCoverUrl ? (
                  <div className="binding-preview-stage enrich-art-stage" style={bindingCssVars(currentResolved)} {...bindingDataAttrs(currentResolved)}>
                    <div
                      className="preview-cover"
                      data-square={selectedMatch.cover.squareArt || undefined}
                    >
                      <div className="preview-cover-art">
                        <img src={proposedCoverUrl} alt={`${selectedMatch.title} cover from ${selectedMatch.source}`} />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="enrich-art-placeholder">
                    <strong>{proposal.coverStatus === 'restricted' ? 'Artwork restricted' : 'Artwork unavailable'}</strong>
                    <span>Generated or current cover stays usable</span>
                  </div>
                )}
                <span className="enrich-art-caption">{selectedMatch.cover.attribution}</span>
              </div>
            </div>

            {fetchingCover ? (
              <p className="enrich-field-note enrich-cover-fallback-note">
                Checking cover artwork availability from {selectedMatch.source}…
              </p>
            ) : proposal.coverStatus === 'available' ? (
              <label className="enrich-field-choice enrich-cover-choice">
                <input
                  type="checkbox"
                  checked={selectedFields.has('coverImage')}
                  disabled={saving || fetchingCover}
                  onChange={() => toggleField('coverImage')}
                />
                <span className="enrich-field-body">
                  <span className="enrich-field-head">
                    <strong>
                      {proposal.coverHasReaderOverride
                        ? `Replace custom cover with ${selectedMatch.source} cover`
                        : `Use ${selectedMatch.source} cover artwork`}
                    </strong>
                    <span className={`enrich-badge ${proposal.coverHasReaderOverride ? 'override' : 'new'}`}>
                      {proposal.coverHasReaderOverride ? 'Reader override' : 'New'}
                    </span>
                  </span>
                  <span className="enrich-field-note">{proposal.coverNote}</span>
                </span>
              </label>
            ) : (
              <p className="enrich-field-note enrich-cover-fallback-note">{proposal.coverNote}</p>
            )}
          </section>

          <fieldset className="enrich-fields">
            <legend>Compare fields before accepting</legend>
            <p className="enrich-fields-hint">
              Blank fields are preselected. Fields you already entered stay unchecked unless you choose to replace them.
            </p>
            <ul className="enrich-field-list">
              {proposal.fields.map(field => {
                const checked = !field.same && selectedFields.has(field.key)
                return (
                  <li key={field.key} className="enrich-field-row" data-same={field.same || undefined}>
                    <label className="enrich-field-choice">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={field.same || saving}
                        onChange={() => toggleField(field.key)}
                      />
                      <span className="enrich-field-body">
                        <span className="enrich-field-head">
                          <strong>{field.label}</strong>
                          <span
                            className={`enrich-badge ${
                              field.same ? 'same' : field.hasReaderOverride ? 'override' : 'new'
                            }`}
                          >
                            {field.same ? 'Matches' : field.hasReaderOverride ? 'Reader override' : 'New'}
                          </span>
                        </span>
                        <span className="enrich-diff-grid">
                          <span className="enrich-diff-col">
                            <span className="enrich-diff-label">Current</span>
                            <span className="enrich-diff-value"><bdi>{field.currentLabel}</bdi></span>
                          </span>
                          <span className="enrich-diff-col">
                            <span className="enrich-diff-label">From {selectedMatch.source}</span>
                            <span className="enrich-diff-value"><bdi>{field.proposedLabel}</bdi></span>
                          </span>
                        </span>
                        {field.note && <span className="enrich-field-note">{field.note}</span>}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </fieldset>

          <div className="enrich-actions enrich-sticky-actions">
            <button type="button" className="secondary" disabled={saving} onClick={exit}>
              Keep local record
            </button>
            <button
              type="button"
              disabled={saving || fetchingCover || !selectedFields.size}
              onClick={() => void applySelected()}
            >
              {saving ? 'Applying…' : 'Apply selected changes'}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  )
}
