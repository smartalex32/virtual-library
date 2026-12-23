import { useCallback, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import {
  ArrowLeft, Armchair, BookOpen, ChevronDown, ChevronLeft, ChevronRight, ChevronUp,
  Crosshair, DoorOpen, Eye, Footprints, MousePointer2, Move, SlidersHorizontal, Snowflake, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import type { CompletedBook, GuestLibrary, ShelfHistory } from './catalog'
import { ArrangePanel } from './ArrangePanel'
import { FocusButton } from './ShelfFocus'
import { isShelved, onLockedShelf, placeName } from './nook'
import { roomStops } from './scene/layout'
import type { explore } from './exploration'
import './explore.css'

const icons: Record<string, typeof BookOpen> = { Entrance: DoorOpen, Armchair, Window: Snowflake }

type ExploreProps = {
  library: GuestLibrary
  catalog: GuestLibrary
  /** Bookcase shown in the organizer, used until the reader stands at another. */
  caseId?: string
  demo?: boolean
  history?: ShelfHistory
  onSaved?: (library: GuestLibrary) => void
  onCarry?: (book: CompletedBook) => void
  panel?: ReactNode
  saving: boolean
  cancelCarry: () => void
}

export function Explore(props: ExploreProps) {
  const [open, setOpen] = useState(false)
  const [failure, setFailure] = useState(false)
  const close = useCallback((failed: boolean) => { setOpen(false); setFailure(failed) }, [])
  useLayoutEffect(() => {
    if (failure && props.panel && !props.saving) props.cancelCarry()
  }, [failure, props])
  return <>
    <button className="enter" onClick={() => { setFailure(false); setOpen(true) }}>
      <Footprints size={18} aria-hidden />Explore
    </button>
    {failure && <div role="alert">3D unavailable. You can still use the organizer or try Explore again.</div>}
    {open && <Room {...props} close={close} />}
  </>
}

function Room({ library, catalog, caseId, demo, history, onSaved, close, onCarry, panel, saving, cancelCarry }: ExploreProps & { close: (failed: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const engine = useRef<ReturnType<typeof explore> | null>(null)
  const [ready, setReady] = useState(false)
  const [location, setLocation] = useState<string | undefined>('Entrance')
  const [id, select] = useState<string>()
  const [settings, showSettings] = useState(false)
  const [arranging, setArranging] = useState(false)
  const [instant, setInstant] = useState(false)
  const [joystick, setJoystick] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [locked, setLocked] = useState(false)
  const [lockError, setLockError] = useState(false)
  const [keys, setKeys] = useState(['w', 'a', 's', 'd'])
  const rendered = useRef(library)
  const stops = useMemo(() => roomStops(library.bookcases), [library.bookcases])
  const nearCase = stops.find(stop => stop.name === location)?.caseId ?? caseId
  const arrangeTrigger = useRef<HTMLButtonElement>(null)
  const desk = library.placements.find(p => !isShelved(p))
  const deskBook = library.books.find(b => b.id === desk?.bookId)
  const copy = library.placements.find(p => p.copyId === id)
  const book = copy && library.books.find(b => b.id === copy.bookId)

  useLayoutEffect(() => {
    const modal = dialog.current!
    const view = canvas.current!
    modal.showModal()
    let active = true
    function failed() {
      if (active) close(true)
    }
    function lockChanged() {
      if (document.pointerLockElement === view) showSettings(false)
      setLocked(document.pointerLockElement === view)
    }
    function denied() {
      setLockError(true)
    }
    document.addEventListener('pointerlockchange', lockChanged)
    document.addEventListener('pointerlockerror', denied)
    import('./exploration').then(({ explore }) => {
      if (!active) return
      engine.current = explore(view, rendered.current, { location: setLocation, select, failed })
      setReady(true)
    }).catch(failed)
    return () => {
      active = false
      document.removeEventListener('pointerlockchange', lockChanged)
      document.removeEventListener('pointerlockerror', denied)
      engine.current?.dispose()
      modal.close()
    }
  }, [close])

  useLayoutEffect(() => {
    if (library !== rendered.current) {
      rendered.current = library
      engine.current?.refresh(library)
      select(undefined)
    }
  }, [library])

  useLayoutEffect(() => {
    if (ready) canvas.current?.focus()
  }, [ready, !!panel])

  const stickVisible = joystick && !settings && !locked && !arranging
  useLayoutEffect(() => {
    // Removing the element during a gesture also removes its capture listener.
    if (!stickVisible) engine.current?.steer(0, 0)
  }, [stickVisible])

  function magnify(enabled: boolean) {
    setZoom(enabled)
    engine.current?.magnify(enabled)
    canvas.current?.focus()
  }

  function stopArranging() {
    setArranging(false)
    requestAnimationFrame(() => arrangeTrigger.current?.focus())
  }

  function steer(e: PointerEvent<HTMLDivElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.getBoundingClientRect()
    engine.current?.steer((r.top + r.height / 2 - e.clientY) / 40, (e.clientX - r.left - r.width / 2) / 40)
  }

  return <dialog ref={dialog} className={arranging ? 'explore arranging' : 'explore'} aria-label={demo ? 'Explore demo library' : 'Explore Reading Nook'}
    onCancel={e => {
      e.preventDefault()
      if (locked) document.exitPointerLock()
      else if (settings) showSettings(false)
      else if (arranging) stopArranging()
      else if (panel) cancelCarry()
      else close(false)
    }}>
    <canvas ref={canvas} inert={!ready} tabIndex={0} aria-label="Reading Nook view" aria-describedby="movement-help" />
    <div className="tools">
      <button disabled={saving} onClick={() => {
        if (panel) cancelCarry()
        close(false)
      }}><ArrowLeft size={18} />{demo ? 'Demo library' : 'Organizer'}</button>
      {ready && !locked && <>
        {!panel && stops.some(stop => stop.caseId) && <FocusButton library={catalog} caseId={nearCase} history={history} onSaved={onSaved}
          selected={copy && isShelved(copy) ? copy : undefined}
          onCarry={onCarry && (book => { select(undefined); onCarry(book) })} onPause={paused => {
            showSettings(false)
            engine.current?.pause(paused)
          }} />}
        {!panel && !demo && history && onSaved && <button ref={arrangeTrigger} className="arrange-trigger" aria-label="Arrange"
          aria-expanded={arranging} onClick={() => {
            showSettings(false)
            select(undefined)
            setArranging(!arranging)
          }}><Move size={18} aria-hidden /><span>Arrange</span></button>}
        <button className="mouse" onClick={async () => {
          canvas.current!.focus()
          try {
            await canvas.current!.requestPointerLock()
            setLockError(false)
          } catch { setLockError(true) }
        }}><MousePointer2 size={16} />Free look</button>
        <button className="icon" aria-label={zoom ? 'Zoom out' : 'Zoom in'} onClick={() => magnify(!zoom)}>
          {zoom ? <ZoomOut size={20} /> : <ZoomIn size={20} />}
        </button>
        <button className="icon" aria-expanded={settings} aria-label="Controls" onClick={() => { setArranging(false); showSettings(!settings) }}>
          {settings ? <X /> : <SlidersHorizontal size={20} />}
        </button>
      </>}
    </div>
    {ready && !locked && !panel && arranging && history && onSaved && <ArrangePanel library={catalog} history={history}
      caseId={nearCase} show={preview => engine.current?.setPreview(preview)} onPause={paused => engine.current?.pause(paused)} onSaved={onSaved} exit={stopArranging} />}
    {ready && !locked && !settings && !arranging && <div className="room-info">
      {panel}
      {!demo && <div className="totals" aria-live="polite">
        {deskBook && <strong>Reading desk · <bdi>{deskBook.title}</bdi></strong>}
        {catalog.books.length} completed · {library.placements.length} on display
      </div>}
    </div>}
    {!ready && <p className="message" role="status">Opening the nook…</p>}
    {locked && <><span className="reticle" /><p className="message">Esc to release mouse</p></>}
    {lockError && <p className="message" role="alert">Mouse capture unavailable. Drag to look.</p>}
    {settings && <section className="preferences" aria-label="Movement controls">
      <h2>Controls</h2>
      <p>Choose a zone to travel. Drag to look, or use the arrow keys. Tap a spine to read its title.</p>
      <div className="turn">
        {(['left', 'up', 'down', 'right'] as const).map((direction, i) => {
          const Icon = [ChevronLeft, ChevronUp, ChevronDown, ChevronRight][i]
          return <button key={direction} aria-label={'Look ' + direction} onClick={() => {
            engine.current?.look([-.4, 0, 0, .4][i], [0, -.25, .25, 0][i])
          }}><Icon /></button>
        })}
      </div>
      <label><input type="checkbox" checked={instant} onChange={e => {
        setInstant(e.target.checked)
        engine.current?.teleport(e.target.checked)
      }} />Teleport between zones</label>
      <label><input type="checkbox" checked={joystick} onChange={e => setJoystick(e.target.checked)} />Show joystick</label>
      <fieldset>
        <legend>Walking keys</legend>
        {['Forward', 'Left', 'Back', 'Right'].map((action, index) =>
          <label key={action}>{action}
            <select value={keys[index]} onChange={e => {
              const next = [...keys]
              const taken = next.indexOf(e.target.value)
              if (taken >= 0) next[taken] = next[index]
              next[index] = e.target.value
              setKeys(next)
              engine.current?.remap(next)
            }}>
              {Array.from('abcdefghijklmnopqrstuvwxyz', key => <option value={key} key={key}>{key.toUpperCase()}</option>)}
            </select>
          </label>)}
      </fieldset>
      <button onClick={() => { showSettings(false); canvas.current?.focus() }}>Done</button>
    </section>}
    {stickVisible && <div className="joystick" aria-hidden="true"
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); steer(e) }}
      onPointerMove={steer} onPointerCancel={() => engine.current?.steer(0, 0)}
      onLostPointerCapture={() => engine.current?.steer(0, 0)}><Crosshair /></div>}
    <div className="dock" hidden={!ready || locked}>
      {location === 'Armchair' && !book && (desk || panel) && <button className="desk-view" onClick={() => {
        setZoom(true)
        engine.current?.faceDesk()
        canvas.current?.focus()
      }}>View desk</button>}
      {book && copy ? <button className="selection" onClick={() => select(undefined)}>
        <span aria-live="polite">
          <strong>{book.title}</strong> · {book.author}<br />
          {placeName(copy, library.bookcases)}{isShelved(copy) && (copy.locked || onLockedShelf(library.protection, copy)) ? ' · Locked' : ''}
        </span><X size={18} />
      </button> : location && <button className="face" onClick={() => {
        magnify(false)
        engine.current?.face(location)
      }}><Eye size={17} />{location === 'Entrance' ? 'Reset view' : 'Face ' + location.toLowerCase()}</button>}
      <nav aria-label="Movement zones">
        {stops.map(({ name }) => {
          const Icon = icons[name] ?? BookOpen
          return <button key={name} aria-current={location === name ? 'location' : undefined} onClick={() => {
            engine.current?.travel(name)
            canvas.current?.focus()
          }}><Icon size={19} aria-hidden />{name}</button>
        })}
      </nav>
      <p id="movement-help">
        <span>{keys.join('').toUpperCase()} to walk · Arrows to look · </span>Drag to look · Choose a zone to move
      </p>
    </div>
  </dialog>
}
