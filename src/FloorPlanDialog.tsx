import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import { Map as MapIcon, X } from 'lucide-react'
import { PlannerControls, usePlanner, type Planner, type PlannerMode } from './BookcasePlanner'
import { centreBookcase } from './bookcases'
import type { GuestLibrary, ShelfHistory } from './catalog'
import { casePlacements } from './nook'
import {
  armchair, bookcaseFootprint, bookcaseLocation, doorways, facingNormal, overlaps, pilasters, room,
  roomStops, teaTable, windowBay, type Rect, type SizedPose,
} from './scene/layout'
import './floorplan.css'

/** Plan units are centimetres, north (the window) at the top. */
const cm = 100
const wall = 14
const box = ({ minX, maxX, minZ, maxZ }: Rect) =>
  ({ x: minX * cm, y: minZ * cm, width: (maxX - minX) * cm, height: (maxZ - minZ) * cm })

/** A leaf hinged at `x`, opening into the room, with the arc it sweeps. */
function Door({ x, z, width, into }: { x: number; z: number; width: number; into: 1 | -1 }) {
  const w = width * cm, left = x * cm, y = z * cm
  return <g className="plan-door">
    <rect x={left} y={into > 0 ? y - wall : y} width={w} height={wall} />
    <path d={`M${left} ${y}v${into * w}A${w} ${w} 0 0 ${into > 0 ? 0 : 1} ${left + w} ${y}`} />
  </g>
}

/** One case: its body, a bar along the open shelves, and how many books it holds. */
function CaseShape({ pose, label, className, onClick }: {
  pose: SizedPose; label: string; className: string; onClick?: () => void
}) {
  const own = box(bookcaseFootprint(pose))
  const n = facingNormal(pose.facing)
  const cx = own.x + own.width / 2, cy = own.y + own.height / 2
  const bar = 7
  const front = {
    x: n.x > 0 ? own.x + own.width - bar : own.x, y: n.z > 0 ? own.y + own.height - bar : own.y,
    width: n.x ? bar : own.width, height: n.z ? bar : own.height,
  }
  const tip = { x: cx + n.x * (own.width / 2 + 16), y: cy + n.z * (own.height / 2 + 16) }
  const side = { x: n.z * 10, y: n.x * 10 }
  const base = { x: tip.x - n.x * 11, y: tip.y - n.z * 11 }
  return <g className={className} onClick={onClick && (event => { event.stopPropagation(); onClick() })}>
    <rect {...own} rx={2} />
    <rect className="plan-front" {...front} />
    <path className="plan-arrow" d={`M${tip.x} ${tip.y}L${base.x + side.x} ${base.y + side.y}L${base.x - side.x} ${base.y - side.y}Z`} />
    <text x={cx - n.x * 4} y={cy - n.z * 4} transform={n.x ? `rotate(${n.x * 90} ${cx - n.x * 4} ${cy})` : undefined}>{label}</text>
  </g>
}

function Plan({ planner }: { planner: Planner }) {
  const { bookcases, entry, mode, pose, preview, library } = planner
  // A bookcase keeps its own size as it moves; a new one starts at the original size.
  const sized: SizedPose = { ...pose, config: mode === 'add' ? undefined : entry?.config }
  const ghost = mode !== 'remove' && !(mode === 'move' && preview.unchanged) && Number.isFinite(pose.x) && Number.isFinite(pose.z)
  const shape = ghost ? bookcaseFootprint(sized) : undefined
  const count = (id: string) => casePlacements(library.placements, id).length
  const stops = roomStops(preview.problem || mode === 'remove' ? bookcases : preview.bookcases)

  function place(event: MouseEvent<SVGSVGElement>) {
    if (mode === 'remove' || planner.busy) return
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    planner.place(centreBookcase({ x: point.x / cm, z: point.y / cm }, pose.facing, sized.config))
  }

  const bay = `M${windowBay.minX * cm} ${room.minZ * cm}l22 ${-windowBay.depth * cm}H${windowBay.maxX * cm - 22}L${windowBay.maxX * cm} ${room.minZ * cm}Z`
  return <svg className="floor-plan" viewBox="-262 -508 524 644" role="img" onClick={place}
    aria-label={`Floor plan of the Reading Nook. ${bookcases.map(b =>
      `${b.name}: ${bookcaseLocation(b)}, ${count(b.id)} on display.`).join(' ') || 'No bookcase stands here.'}`}>
    <path className="plan-wall" d={bay} strokeWidth={wall * 2} />
    <rect className="plan-wall" x={room.minX * cm - wall / 2} y={room.minZ * cm - wall / 2}
      width={(room.maxX - room.minX) * cm + wall} height={(room.maxZ - room.minZ) * cm + wall} strokeWidth={wall} />
    <path className="plan-floor" d={bay} />
    <rect className="plan-floor" x={room.minX * cm} y={room.minZ * cm} width={(room.maxX - room.minX) * cm} height={(room.maxZ - room.minZ) * cm} />
    <path className="plan-glass" d={`M${windowBay.minX * cm + 22} ${(room.minZ - windowBay.depth) * cm - wall / 2}H${windowBay.maxX * cm - 22}`} />
    <path className="plan-seat" d={bay} />
    <text className="plan-name" x={(windowBay.minX + windowBay.maxX) * cm / 2} y={(room.minZ - 0.36) * cm}>Window seat</text>
    {pilasters.map((p, i) => <rect className="plan-pilaster" key={i} {...box(p)} />)}
    <rect className="plan-rug" x={-110} y={-361} width={210} height={372} rx={3} />
    {([['Entrance', doorways.entrance], ['Inner door', doorways.inner]] as const).map(([name, { clearance }]) =>
      <g key={name}>
        <rect className="plan-clearance" data-blocked={(!!shape && overlaps(shape, clearance)) || undefined} {...box(clearance)} />
        <text className="plan-name" x={(clearance.minX + clearance.maxX) * cm / 2}
          y={name === 'Entrance' ? clearance.minZ * cm + 32 : clearance.maxZ * cm + 20}>{name}</text>
      </g>)}
    <Door x={-0.8} z={room.maxZ} width={1} into={-1} />
    <Door x={1.27} z={room.minZ} width={0.86} into={1} />
    <g className="plan-furniture" transform={`translate(${armchair.x * cm} ${armchair.z * cm}) rotate(${-armchair.yaw * 180 / Math.PI})`}>
      <rect x={-48} y={-46} width={96} height={92} rx={16} /><rect x={-30} y={-24} width={60} height={66} rx={9} />
    </g>
    <text className="plan-name on-dark" x={armchair.x * cm} y={armchair.z * cm + 5}>Armchair</text>
    <g className="plan-furniture"><circle cx={teaTable.x * cm} cy={teaTable.z * cm} r={teaTable.radius * cm} /></g>
    <text className="plan-name on-dark" x={teaTable.x * cm} y={teaTable.z * cm + 6}>Tea</text>
    {stops.map(({ name, point }) => <g className="plan-stop" key={name}>
      <circle cx={point.x * cm} cy={point.z * cm} r={18} /><circle cx={point.x * cm} cy={point.z * cm} r={4} />
    </g>)}
    {bookcases.map(b => <CaseShape key={b.id} pose={b} label={String(count(b.id))}
      className={`plan-case${b === entry && mode !== 'add' ? ' is-chosen' : ''}${ghost && mode === 'move' && b === entry ? ' is-leaving' : ''}${mode === 'remove' && b === entry ? ' is-removing' : ''}`}
      onClick={bookcases.length > 1 && b !== entry && mode !== 'add' ? () => planner.choose(b.id) : undefined} />)}
    {ghost && <CaseShape pose={sized} label={mode === 'add' ? 'New' : String(planner.books)}
      className={`plan-case plan-ghost is-${preview.status}`} />}
  </svg>
}

export function FloorPlanDialog({ library, history, caseId, mode, onSaved, onCase, exit }: {
  library: GuestLibrary
  history: ShelfHistory
  caseId?: string
  mode?: PlannerMode
  onSaved: (library: GuestLibrary, notice: string) => void
  onCase: (caseId?: string) => void
  exit: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const planner = usePlanner({ library, history, initialCaseId: caseId, initialMode: mode, onSaved })
  const chosen = planner.entry?.id

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    heading.current?.focus({ preventScroll: true })
    return () => modal.close()
  }, [])
  // The nook behind shows the bookcase last worked on.
  useLayoutEffect(() => onCase(chosen), [chosen])

  return <dialog ref={dialog} className="history floorplan-dialog" aria-labelledby="floorplan-title"
    onCancel={event => {
      event.preventDefault()
      if (!planner.busy) exit()
    }}>
    <button type="button" className="dismiss" aria-label="Close floor plan" disabled={planner.busy} onClick={exit}><X size={20} /></button>
    <h2 id="floorplan-title" ref={heading} tabIndex={-1}><MapIcon size={22} aria-hidden /> Floor plan</h2>
    <p className="work">Tap the plan or use the controls to preview a place. Books stay on their shelves as a bookcase moves.</p>
    <div className="floorplan-layout">
      <Plan planner={planner} />
      <PlannerControls planner={planner} />
    </div>
  </dialog>
}
