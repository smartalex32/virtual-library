import { recordedDimensionsFor } from './binding'
import type { CompletedBook, GuestLibrary } from './catalog'
import { collectionsForWork, type ReaderCollection } from './collections'
import { intendedVolumes } from './display'
import {
  activeBookcases, bookcaseConfigLimits, DEFAULT_BOOKCASE_ID, defaultBookcaseConfig, DIVIDER_THICKNESS,
  resolveBookcaseConfig, type BookcaseConfig,
} from './scene/layout'
import {
  caseView, emptyProtection, isShelved, isShelfLocked, occupiedWidth,
  shelfDividers, shelfGaps, shelfNumbers, shelfRow, shelfUnits, takesUpright, withCase,
  type DisplayPlacement, type Placement, type ShelfProtection,
} from './nook'
import {
  buildOpenSegments, compareSortCandidates, createSortCandidate, defaultBookDimensions,
  defaultOrganizationOptions, densityPreset, isDensityPresetId, isOrganizationOrder,
  type DensityPresetId, type OrganizationOrder, type SegmentCursor,
} from './organizePresets'
import { ReadingError } from './reading'

export type OrganizationMode = 'manual' | 'assisted' | 'automatic'

export const defaultOrganizationMode: OrganizationMode = 'assisted'

export const organizationModes: readonly {
  id: OrganizationMode
  label: string
  summary: string
}[] = [
  {
    id: 'manual',
    label: 'Manual',
    summary: 'Leave newly finished copies waiting off-shelf until you place them yourself.',
  },
  {
    id: 'assisted',
    label: 'Assisted',
    summary: 'Preview suggested placements by default and confirm before shelving.',
  },
  {
    id: 'automatic',
    label: 'Automatic',
    summary: 'Automatically place new arrivals only inside allowed unlocked areas.',
  },
]

export type DestinationLocation =
  | { scope: 'bookcase' }
  | { scope: 'shelf'; shelf: number }

export type ShelfPlacementRule = {
  shelf: number
  mode?: OrganizationMode
  order?: OrganizationOrder
  density?: DensityPresetId
}

export type CollectionAssignment = {
  collectionId: string
  target: DestinationLocation
  priority: number
}

export type DestinationDecision = {
  workId: string
  collectionId: string
  competingIds: string[]
}

export type PlacementRules = {
  bookcaseMode?: OrganizationMode
  bookcaseOrder?: OrganizationOrder
  bookcaseDensity?: DensityPresetId
  shelfRules?: ShelfPlacementRule[]
  assignments?: CollectionAssignment[]
  decisions?: DestinationDecision[]
}

export type EffectiveShelfRule = {
  shelf: number
  mode: OrganizationMode
  order: OrganizationOrder
  density: DensityPresetId
  inherited: {
    mode: boolean
    order: boolean
    density: boolean
  }
}

const validModes = new Set<OrganizationMode>(['manual', 'assisted', 'automatic'])
const allowedRuleKeys = new Set([
  'bookcaseMode', 'bookcaseOrder', 'bookcaseDensity', 'shelfRules', 'assignments', 'decisions',
])
const allowedShelfRuleKeys = new Set(['shelf', 'mode', 'order', 'density'])
const allowedAssignmentKeys = new Set(['collectionId', 'target', 'priority'])
const allowedDecisionKeys = new Set(['workId', 'collectionId', 'competingIds'])

export function isOrganizationMode(value: unknown): value is OrganizationMode {
  return typeof value === 'string' && validModes.has(value as OrganizationMode)
}

export function isValidShelfNumber(value: unknown): value is number {
  // Rules cover every shelf a bookcase can have, so shrinking one never discards them.
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= bookcaseConfigLimits.shelfCount.max
}

export function formatDestination(target: DestinationLocation): string {
  return target.scope === 'bookcase' ? 'Bookcase' : `Shelf ${target.shelf}`
}

export function sameDestination(a: DestinationLocation, b: DestinationLocation): boolean {
  if (a.scope !== b.scope) return false
  return a.scope === 'bookcase' || (b.scope === 'shelf' && a.shelf === b.shelf)
}

export function workIdForVolume(bookId: string): string {
  const sep = bookId.indexOf(':')
  return sep === -1 ? bookId : bookId.slice(0, sep)
}

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function normalizeTarget(target: DestinationLocation | undefined): DestinationLocation | undefined {
  if (!isPlainObject(target)) return undefined
  if (target.scope === 'bookcase') return { scope: 'bookcase' }
  if (target.scope === 'shelf' && isValidShelfNumber(target.shelf)) {
    return { scope: 'shelf', shelf: target.shelf }
  }
  return undefined
}

export function normalizePlacementRules(
  rules: PlacementRules | undefined,
  collections: ReaderCollection[] | undefined,
  validWorkIds: Set<string>,
): PlacementRules | undefined {
  if (!isPlainObject(rules)) return undefined

  const bookcaseMode = isOrganizationMode(rules.bookcaseMode) && rules.bookcaseMode !== defaultOrganizationMode
    ? rules.bookcaseMode
    : undefined
  const bookcaseOrder = isOrganizationOrder(rules.bookcaseOrder) && rules.bookcaseOrder !== defaultOrganizationOptions.order
    ? rules.bookcaseOrder
    : undefined
  const bookcaseDensity = isDensityPresetId(rules.bookcaseDensity) && rules.bookcaseDensity !== defaultOrganizationOptions.density
    ? rules.bookcaseDensity
    : undefined

  const seenShelves = new Set<number>()
  const shelfRules: ShelfPlacementRule[] = []
  for (const entry of Array.isArray(rules.shelfRules) ? rules.shelfRules : []) {
    if (!isPlainObject(entry) || !isValidShelfNumber(entry.shelf) || seenShelves.has(entry.shelf)) continue
    const mode = isOrganizationMode(entry.mode) ? entry.mode : undefined
    const order = isOrganizationOrder(entry.order) ? entry.order : undefined
    const density = isDensityPresetId(entry.density) ? entry.density : undefined
    if (mode === undefined && order === undefined && density === undefined) continue
    seenShelves.add(entry.shelf)
    shelfRules.push({
      shelf: entry.shelf,
      ...(mode !== undefined ? { mode } : {}),
      ...(order !== undefined ? { order } : {}),
      ...(density !== undefined ? { density } : {}),
    })
  }
  shelfRules.sort((a, b) => a.shelf - b.shelf)

  const validCollectionIds = new Set((collections ?? []).map(col => col.id))
  const seenAssignments = new Set<string>()
  const assignments: CollectionAssignment[] = []
  for (const entry of Array.isArray(rules.assignments) ? rules.assignments : []) {
    if (!isPlainObject(entry) || typeof entry.collectionId !== 'string' ||
        !validCollectionIds.has(entry.collectionId) || seenAssignments.has(entry.collectionId)) {
      continue
    }
    const target = normalizeTarget(entry.target as DestinationLocation)
    if (!target || typeof entry.priority !== 'number' || !Number.isFinite(entry.priority)) continue
    const priority = Math.min(99, Math.max(1, Math.round(entry.priority)))
    seenAssignments.add(entry.collectionId)
    assignments.push({ collectionId: entry.collectionId, target, priority })
  }
  assignments.sort((a, b) => a.priority - b.priority || compareIds(a.collectionId, b.collectionId))

  const assignedIds = new Set(assignments.map(a => a.collectionId))
  const seenDecisions = new Set<string>()
  const decisions: DestinationDecision[] = []
  for (const entry of Array.isArray(rules.decisions) ? rules.decisions : []) {
    if (!isPlainObject(entry) || typeof entry.workId !== 'string' || !validWorkIds.has(entry.workId) ||
        seenDecisions.has(entry.workId) || typeof entry.collectionId !== 'string' ||
        !assignedIds.has(entry.collectionId) || !Array.isArray(entry.competingIds)) {
      continue
    }
    const competingIds = [...new Set(entry.competingIds.filter(
      (id): id is string => typeof id === 'string' && assignedIds.has(id),
    ))].sort(compareIds)
    if (competingIds.length < 2 || !competingIds.includes(entry.collectionId)) continue
    seenDecisions.add(entry.workId)
    decisions.push({
      workId: entry.workId,
      collectionId: entry.collectionId,
      competingIds,
    })
  }
  decisions.sort((a, b) => compareIds(a.workId, b.workId))

  if (!bookcaseMode && !bookcaseOrder && !bookcaseDensity &&
      !shelfRules.length && !assignments.length && !decisions.length) {
    return undefined
  }

  return {
    ...(bookcaseMode ? { bookcaseMode } : {}),
    ...(bookcaseOrder ? { bookcaseOrder } : {}),
    ...(bookcaseDensity ? { bookcaseDensity } : {}),
    ...(shelfRules.length ? { shelfRules } : {}),
    ...(assignments.length ? { assignments } : {}),
    ...(decisions.length ? { decisions } : {}),
  }
}

export function validatePlacementRules(
  rules: PlacementRules | undefined,
  collections: ReaderCollection[] | undefined,
  validWorkIds: Set<string>,
): void {
  if (rules === undefined) return
  if (!isPlainObject(rules)) throw new ReadingError('Invalid placement rules.')
  for (const key of Object.keys(rules)) {
    if (!allowedRuleKeys.has(key)) throw new ReadingError('Invalid placement rules.')
  }
  if (rules.bookcaseMode !== undefined && !isOrganizationMode(rules.bookcaseMode)) {
    throw new ReadingError('Choose a valid placement mode.')
  }
  if (rules.bookcaseOrder !== undefined && !isOrganizationOrder(rules.bookcaseOrder)) {
    throw new ReadingError('Choose a valid default sort order.')
  }
  if (rules.bookcaseDensity !== undefined && !isDensityPresetId(rules.bookcaseDensity)) {
    throw new ReadingError('Choose a valid default shelf density.')
  }

  if (rules.shelfRules !== undefined) {
    if (!Array.isArray(rules.shelfRules) || !rules.shelfRules.length) {
      throw new ReadingError('Invalid shelf rules.')
    }
    const seenShelves = new Set<number>()
    for (const rule of rules.shelfRules) {
      if (!isPlainObject(rule)) throw new ReadingError('Invalid shelf rule.')
      for (const key of Object.keys(rule)) {
        if (!allowedShelfRuleKeys.has(key)) throw new ReadingError('Invalid shelf rule.')
      }
      if (!isValidShelfNumber(rule.shelf) || seenShelves.has(rule.shelf)) {
        throw new ReadingError('Invalid shelf number in placement rules.')
      }
      if (rule.mode !== undefined && !isOrganizationMode(rule.mode)) {
        throw new ReadingError('Choose a valid shelf placement mode.')
      }
      if (rule.order !== undefined && !isOrganizationOrder(rule.order)) {
        throw new ReadingError('Choose a valid shelf sort order.')
      }
      if (rule.density !== undefined && !isDensityPresetId(rule.density)) {
        throw new ReadingError('Choose a valid shelf density.')
      }
      if (rule.mode === undefined && rule.order === undefined && rule.density === undefined) {
        throw new ReadingError('Shelf rule has no overrides.')
      }
      seenShelves.add(rule.shelf)
    }
  }

  const validCollectionIds = new Set((collections ?? []).map(col => col.id))
  const assignedIds = new Set<string>()
  if (rules.assignments !== undefined) {
    if (!Array.isArray(rules.assignments) || !rules.assignments.length) {
      throw new ReadingError('Invalid collection destinations.')
    }
    for (const assignment of rules.assignments) {
      if (!isPlainObject(assignment)) throw new ReadingError('Invalid collection destination.')
      for (const key of Object.keys(assignment)) {
        if (!allowedAssignmentKeys.has(key)) throw new ReadingError('Invalid collection destination.')
      }
      if (typeof assignment.collectionId !== 'string' || !validCollectionIds.has(assignment.collectionId) ||
          assignedIds.has(assignment.collectionId)) {
        throw new ReadingError('Collection destination references an unknown or duplicate collection.')
      }
      if (!isPlainObject(assignment.target)) throw new ReadingError('Invalid destination location.')
      const targetKeys = Object.keys(assignment.target)
      if (assignment.target.scope === 'bookcase') {
        if (targetKeys.length !== 1) throw new ReadingError('Invalid destination location.')
      } else if (assignment.target.scope === 'shelf') {
        if (targetKeys.length !== 2 || !isValidShelfNumber(assignment.target.shelf)) {
          throw new ReadingError('Choose a valid shelf destination.')
        }
      } else {
        throw new ReadingError('Invalid destination location.')
      }
      if (typeof assignment.priority !== 'number' || !Number.isInteger(assignment.priority) ||
          assignment.priority < 1 || assignment.priority > 99) {
        throw new ReadingError('Collection priority must be a whole number from 1 to 99.')
      }
      assignedIds.add(assignment.collectionId)
    }
  }

  if (rules.decisions !== undefined) {
    if (!Array.isArray(rules.decisions) || !rules.decisions.length) {
      throw new ReadingError('Invalid destination review choices.')
    }
    const seenWorks = new Set<string>()
    for (const decision of rules.decisions) {
      if (!isPlainObject(decision)) throw new ReadingError('Invalid destination review choice.')
      for (const key of Object.keys(decision)) {
        if (!allowedDecisionKeys.has(key)) throw new ReadingError('Invalid destination review choice.')
      }
      if (typeof decision.workId !== 'string' || !validWorkIds.has(decision.workId) || seenWorks.has(decision.workId)) {
        throw new ReadingError('Destination decision references an unknown or duplicate book.')
      }
      if (typeof decision.collectionId !== 'string' || !assignedIds.has(decision.collectionId)) {
        throw new ReadingError('Destination decision references an unassigned collection.')
      }
      if (!Array.isArray(decision.competingIds) || decision.competingIds.length < 2) {
        throw new ReadingError('Destination decision must record at least two competing collections.')
      }
      for (let i = 0; i < decision.competingIds.length; i++) {
        const id = decision.competingIds[i]
        if (typeof id !== 'string' || !assignedIds.has(id) ||
            (i > 0 && compareIds(decision.competingIds[i - 1], id) >= 0)) {
          throw new ReadingError('Invalid competing collections in destination decision.')
        }
      }
      if (!decision.competingIds.includes(decision.collectionId)) {
        throw new ReadingError('Chosen collection must belong to the competing collections.')
      }
      seenWorks.add(decision.workId)
    }
  }

  const hasCustomRule = (rules.bookcaseMode !== undefined && rules.bookcaseMode !== defaultOrganizationMode) ||
    (rules.bookcaseOrder !== undefined && rules.bookcaseOrder !== defaultOrganizationOptions.order) ||
    (rules.bookcaseDensity !== undefined && rules.bookcaseDensity !== defaultOrganizationOptions.density) ||
    !!rules.shelfRules?.length || !!rules.assignments?.length || !!rules.decisions?.length
  if (!hasCustomRule) {
    throw new ReadingError('Invalid placement rules.')
  }
}

export function samePlacementRules(
  a: PlacementRules | undefined,
  b: PlacementRules | undefined,
): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

export function effectiveBookcaseRule(rules?: PlacementRules): {
  mode: OrganizationMode
  order: OrganizationOrder
  density: DensityPresetId
} {
  return {
    mode: rules?.bookcaseMode ?? defaultOrganizationMode,
    order: rules?.bookcaseOrder ?? defaultOrganizationOptions.order,
    density: rules?.bookcaseDensity ?? defaultOrganizationOptions.density,
  }
}

export function effectiveShelfRule(rules: PlacementRules | undefined, shelf: number): EffectiveShelfRule {
  const base = effectiveBookcaseRule(rules)
  const override = rules?.shelfRules?.find(rule => rule.shelf === shelf)
  return {
    shelf,
    mode: override?.mode ?? base.mode,
    order: override?.order ?? base.order,
    density: override?.density ?? base.density,
    inherited: {
      mode: override?.mode === undefined,
      order: override?.order === undefined,
      density: override?.density === undefined,
    },
  }
}

export function effectiveModeForTarget(
  rules: PlacementRules | undefined,
  target: DestinationLocation,
): OrganizationMode {
  return target.scope === 'shelf'
    ? effectiveShelfRule(rules, target.shelf).mode
    : effectiveBookcaseRule(rules).mode
}

export function allowedShelvesForDestination(
  rules: PlacementRules | undefined,
  protection: ShelfProtection | undefined,
  target: DestinationLocation,
  modeFilter: 'automatic' | 'assisted' | 'all' = 'all',
  config: BookcaseConfig = defaultBookcaseConfig,
): number[] {
  const shelfNums = shelfNumbers(config)
  if (target.scope === 'shelf') {
    if (!shelfNums.includes(target.shelf)) return []
    if (isShelfLocked(protection, target.shelf)) return []
    const shelfMode = effectiveShelfRule(rules, target.shelf).mode
    if (shelfMode === 'manual') return []
    if (modeFilter === 'automatic' && shelfMode !== 'automatic') return []
    return [target.shelf]
  }

  const bookcaseMode = effectiveBookcaseRule(rules).mode
  if (bookcaseMode === 'manual') return []
  if (modeFilter === 'automatic') {
    if (bookcaseMode !== 'automatic') return []
    return shelfNums.filter(s => !isShelfLocked(protection, s) && effectiveShelfRule(rules, s).mode === 'automatic')
  }
  const unlockedNonManual = shelfNums.filter(s => !isShelfLocked(protection, s) && effectiveShelfRule(rules, s).mode !== 'manual')
  if (bookcaseMode === 'automatic') {
    const autoShelves = unlockedNonManual.filter(s => effectiveShelfRule(rules, s).mode === 'automatic')
    const assistedShelves = unlockedNonManual.filter(s => effectiveShelfRule(rules, s).mode === 'assisted')
    return [...autoShelves, ...assistedShelves]
  }
  return unlockedNonManual
}

export type WorkDestinationResolution =
  | {
      status: 'default'
      target: DestinationLocation
      effectiveMode: OrganizationMode
      candidates: CollectionAssignment[]
      tied: CollectionAssignment[]
    }
  | {
      status: 'assigned' | 'resolved-by-priority' | 'resolved-by-review'
      target: DestinationLocation
      effectiveMode: OrganizationMode
      winner: CollectionAssignment
      candidates: CollectionAssignment[]
      tied: CollectionAssignment[]
    }
  | {
      status: 'review-required'
      target: undefined
      effectiveMode: 'assisted'
      candidates: CollectionAssignment[]
      tied: CollectionAssignment[]
    }

export function resolveWorkDestination(
  library: Pick<GuestLibrary, 'books' | 'unfinished' | 'collections' | 'placementRules'>,
  workId: string,
): WorkDestinationResolution {
  const baseId = workIdForVolume(workId)
  const rules = library.placementRules
  const assignments = rules?.assignments ?? []
  const bookcaseMode = effectiveBookcaseRule(rules).mode
  if (!assignments.length) {
    return {
      status: 'default',
      target: { scope: 'bookcase' },
      effectiveMode: bookcaseMode,
      candidates: [],
      tied: [],
    }
  }

  const memberIds = new Set(collectionsForWork(library, baseId).map(col => col.id))
  const candidates = assignments
    .filter(assignment => memberIds.has(assignment.collectionId))
    .sort((a, b) => a.priority - b.priority || compareIds(a.collectionId, b.collectionId))

  if (!candidates.length) {
    return {
      status: 'default',
      target: { scope: 'bookcase' },
      effectiveMode: bookcaseMode,
      candidates: [],
      tied: [],
    }
  }

  if (candidates.length === 1) {
    const winner = candidates[0]
    return {
      status: 'assigned',
      target: winner.target,
      effectiveMode: effectiveModeForTarget(rules, winner.target),
      winner,
      candidates,
      tied: [],
    }
  }

  const topPriority = candidates[0].priority
  const topTier = candidates.filter(candidate => candidate.priority === topPriority)
  const firstTarget = topTier[0].target
  if (topTier.every(candidate => sameDestination(candidate.target, firstTarget))) {
    return {
      status: 'resolved-by-priority',
      target: firstTarget,
      effectiveMode: effectiveModeForTarget(rules, firstTarget),
      winner: topTier[0],
      candidates,
      tied: [],
    }
  }

  const topIds = topTier.map(candidate => candidate.collectionId).sort(compareIds)
  const decision = rules?.decisions?.find(entry => entry.workId === baseId)
  if (decision) {
    const chosen = topTier.find(candidate => candidate.collectionId === decision.collectionId)
    const decisionSet = new Set(decision.competingIds)
    if (chosen && topIds.every(id => decisionSet.has(id))) {
      return {
        status: 'resolved-by-review',
        target: chosen.target,
        effectiveMode: effectiveModeForTarget(rules, chosen.target),
        winner: chosen,
        candidates,
        tied: topTier,
      }
    }
  }

  return {
    status: 'review-required',
    target: undefined,
    effectiveMode: 'assisted',
    candidates,
    tied: topTier,
  }
}

export type DestinationReviewEntry = {
  work: CompletedBook
  competing: { collection: ReaderCollection; assignment: CollectionAssignment }[]
  chosenCollectionId?: string
}

export function listDestinationReviews(
  library: Pick<GuestLibrary, 'books' | 'unfinished' | 'collections' | 'placementRules'>,
): {
  conflicts: DestinationReviewEntry[]
  resolved: DestinationReviewEntry[]
} {
  const byId = new Map((library.collections ?? []).map(col => [col.id, col]))
  const conflicts: DestinationReviewEntry[] = []
  const resolved: DestinationReviewEntry[] = []

  for (const book of library.books) {
    if (book.display?.archived) continue
    const resolution = resolveWorkDestination(library, book.id)
    if (resolution.status !== 'review-required' && resolution.status !== 'resolved-by-review') continue
    const competing = resolution.tied
      .map(assignment => {
        const collection = byId.get(assignment.collectionId)
        return collection ? { collection, assignment } : undefined
      })
      .filter((entry): entry is NonNullable<typeof entry> => !!entry)
    if (competing.length < 2) continue
    if (resolution.status === 'review-required') {
      conflicts.push({ work: book, competing })
    } else {
      resolved.push({
        work: book,
        competing,
        chosenCollectionId: resolution.winner.collectionId,
      })
    }
  }

  return { conflicts, resolved }
}

export type ArrivalAction = 'automatic' | 'assisted' | 'manual-waiting' | 'review-required' | 'blocked'

export type ArrivalPlanItem = {
  bookId: string
  workId: string
  copyId: string
  title: string
  author: string
  resolution: WorkDestinationResolution
  action: ArrivalAction
  suggested?: Placement
  reason: string
}

export type ArrivalShelfSummary = {
  shelf: number
  locked: boolean
  effective: EffectiveShelfRule
  usableMm: number
  targetBudgetMm: number
  usedBeforeMm: number
  usedAfterMm: number
  remainingPhysicalMm: number
  remainingTargetMm: number
  addedCount: number
}

export type ArrivalsPreview = {
  items: ArrivalPlanItem[]
  previewPlacements: DisplayPlacement[]
  readyCount: number
  automaticCount: number
  assistedCount: number
  manualWaitingCount: number
  reviewRequiredCount: number
  blockedCount: number
  shelves: ArrivalShelfSummary[]
}

type ShelfArrivalSlot = {
  shelf: number
  locked: boolean
  effective: EffectiveShelfRule
  usableMm: number
  targetBudgetMm: number
  usedBeforeMm: number
  remainingBudgetMm: number
  addedCount: number
  segments: SegmentCursor[]
  placed: Placement[]
}

export function previewArrivals(
  library: GuestLibrary,
  options?: { onlyBookIds?: string[]; modeFilter?: 'automatic' | 'assisted' | 'all'; caseId?: string },
): ArrivalsPreview {
  // Arrivals join one bookcase: the one asked for, else the first one standing.
  const standing = activeBookcases(library.bookcases)
  const entry = standing.find(b => b.id === options?.caseId) ?? standing[0]
  const caseId = entry?.id
  const config = resolveBookcaseConfig(entry)
  const view = caseView(library, caseId ?? DEFAULT_BOOKCASE_ID)
  const modeFilter = options?.modeFilter ?? 'all'
  const onlySet = options?.onlyBookIds ? new Set(options.onlyBookIds) : undefined
  const protection = view.protection ?? emptyProtection
  const rules = library.placementRules
  const collectionsById = new Map((library.collections ?? []).map(col => [col.id, col]))

  const existingByBookId = new Map(library.placements.map(copy => [copy.bookId, copy]))
  const waiting = intendedVolumes(library.books).filter(volume =>
    !existingByBookId.has(volume.book.id) &&
    (!onlySet || onlySet.has(volume.book.id)),
  )

  const shelfSlots = new Map<number, ShelfArrivalSlot>()
  for (const shelfNum of shelfNumbers(config)) {
    const locked = isShelfLocked(protection, shelfNum)
    const effective = effectiveShelfRule(rules, shelfNum)
    const existingRow = shelfRow(view.placements, shelfNum)
    const gaps = shelfGaps(protection, shelfNum)
    const reservedMm = gaps.reduce((sum, gap) => sum + gap.width, 0)
    const usableMm = Math.max(0, config.width - reservedMm - shelfDividers(config, shelfNum).length * DIVIDER_THICKNESS)
    const usedBeforeMm = shelfUnits(existingRow).reduce((sum, unit) => sum + unit.width, 0)
    const preset = densityPreset(effective.density)
    const targetBudgetMm = locked ? usedBeforeMm : Math.floor(usableMm * preset.maxRatio)
    const remainingBudgetMm = locked ? 0 : Math.max(0, targetBudgetMm - usedBeforeMm)
    shelfSlots.set(shelfNum, {
      shelf: shelfNum,
      locked,
      effective,
      usableMm,
      targetBudgetMm,
      usedBeforeMm,
      remainingBudgetMm,
      addedCount: 0,
      segments: locked ? [] : buildOpenSegments(existingRow, gaps, config, shelfNum),
      placed: existingRow.map(copy => ({ ...copy })),
    })
  }

  type PendingCandidate = {
    volume: (typeof waiting)[number]
    resolution: WorkDestinationResolution
    orderIndex: number
    sortOrder: OrganizationOrder
    shelfPriority: number
  }

  const results = new Map<string, ArrivalPlanItem>()
  const eligible: PendingCandidate[] = []

  for (const [orderIndex, volume] of waiting.entries()) {
    const workId = workIdForVolume(volume.book.id)
    const copyId = volume.copyId ?? `arr-${volume.book.id}`
    const resolution = resolveWorkDestination(library, workId)

    if (resolution.status === 'review-required') {
      const names = resolution.tied.map(item => {
        const name = collectionsById.get(item.collectionId)?.name ?? 'Collection'
        return `${name} (${formatDestination(item.target)})`
      })
      results.set(volume.book.id, {
        bookId: volume.book.id,
        workId,
        copyId,
        title: volume.book.title,
        author: volume.book.author,
        resolution,
        action: 'review-required',
        reason: `Competing destinations at priority ${resolution.tied[0].priority}: ${names.join(' vs ')}.`,
      })
      continue
    }

    if (resolution.effectiveMode === 'manual') {
      const scopeNote = resolution.target.scope === 'shelf'
        ? `Shelf ${resolution.target.shelf} is in Manual mode.`
        : 'Bookcase is in Manual mode.'
      results.set(volume.book.id, {
        bookId: volume.book.id,
        workId,
        copyId,
        title: volume.book.title,
        author: volume.book.author,
        resolution,
        action: 'manual-waiting',
        reason: `${scopeNote} Arrival stays waiting until placed manually.`,
      })
      continue
    }

    if (modeFilter === 'automatic' && resolution.effectiveMode !== 'automatic') {
      results.set(volume.book.id, {
        bookId: volume.book.id,
        workId,
        copyId,
        title: volume.book.title,
        author: volume.book.author,
        resolution,
        action: 'assisted',
        reason: 'Waiting for Assisted placement approval.',
      })
      continue
    }

    if (modeFilter === 'assisted' && resolution.effectiveMode !== 'assisted') {
      results.set(volume.book.id, {
        bookId: volume.book.id,
        workId,
        copyId,
        title: volume.book.title,
        author: volume.book.author,
        resolution,
        action: 'automatic',
        reason: 'Configured for Automatic placement.',
      })
      continue
    }

    const sortOrder = resolution.target.scope === 'shelf'
      ? effectiveShelfRule(rules, resolution.target.shelf).order
      : effectiveBookcaseRule(rules).order

    eligible.push({
      volume,
      resolution,
      orderIndex,
      sortOrder,
      shelfPriority: resolution.target.scope === 'shelf' ? resolution.target.shelf : 99,
    })
  }

  eligible.sort((a, b) => {
    if (a.shelfPriority !== b.shelfPriority) return a.shelfPriority - b.shelfPriority
    const dimsA = recordedDimensionsFor(a.volume.book, a.volume.book.id) ?? defaultBookDimensions
    const dimsB = recordedDimensionsFor(b.volume.book, b.volume.book.id) ?? defaultBookDimensions
    const candA = createSortCandidate(a.volume.book, a.volume.copyId ?? '', dimsA, a.orderIndex)
    const candB = createSortCandidate(b.volume.book, b.volume.copyId ?? '', dimsB, b.orderIndex)
    return compareSortCandidates(a.sortOrder)(candA, candB)
  })

  const suggestedPlacements: Placement[] = []

  for (const entry of eligible) {
    const { volume, resolution } = entry
    const workId = workIdForVolume(volume.book.id)
    const copyId = volume.copyId ?? `arr-${volume.book.id}`
    const target = resolution.target!
    const allowed = caseId === undefined ? [] : allowedShelvesForDestination(rules, protection, target, modeFilter, config)
    const dimensions = recordedDimensionsFor(volume.book, volume.book.id) ?? defaultBookDimensions
    const thickness = dimensions.thickness
    const missingShelf = caseId !== undefined && target.scope === 'shelf' && !shelfSlots.has(target.shelf)
    const fitsUpright = (target.scope === 'shelf' ? [target.shelf] : shelfNumbers(config))
      .some(shelf => takesUpright(config, shelf, dimensions))

    let placed: Placement | undefined
    let chosenSlot: ShelfArrivalSlot | undefined
    if (fitsUpright) {
      for (const shelfNum of allowed) {
        const slot = shelfSlots.get(shelfNum)
        if (!slot || slot.locked || !takesUpright(config, shelfNum, dimensions) || slot.remainingBudgetMm < thickness) continue
        const segment = slot.segments.find(seg => seg.end - seg.cursor >= thickness)
        if (!segment) continue
        placed = withCase<Placement>({
          bookId: volume.book.id,
          copyId,
          dimensions: { ...dimensions },
          orientation: 'upright',
          shelf: shelfNum,
          offset: segment.cursor,
        }, caseId!)
        segment.cursor += thickness
        slot.remainingBudgetMm = Math.max(0, slot.remainingBudgetMm - thickness)
        slot.addedCount++
        slot.placed.push(placed)
        chosenSlot = slot
        suggestedPlacements.push(placed)
        break
      }
    }

    if (placed && chosenSlot) {
      const winnerName = 'winner' in resolution ? collectionsById.get(resolution.winner.collectionId)?.name : undefined
      const via = resolution.status === 'resolved-by-priority' && winnerName
        ? `Assigned via “${winnerName}” (priority ${resolution.winner.priority})`
        : resolution.status === 'resolved-by-review' && winnerName
          ? `Assigned via “${winnerName}” (reviewed choice)`
          : winnerName
            ? `Assigned via “${winnerName}”`
            : 'Default bookcase rules'
      results.set(volume.book.id, {
        bookId: volume.book.id,
        workId,
        copyId,
        title: volume.book.title,
        author: volume.book.author,
        resolution,
        action: chosenSlot.effective.mode === 'automatic' ? 'automatic' : 'assisted',
        suggested: placed,
        reason: `${via} → Shelf ${placed.shelf}, ${placed.offset} mm.`,
      })
    } else {
      let reason: string
      if (missingShelf) {
        reason = `${formatDestination(target)} is not part of this bookcase. Change the collection destination or add a shelf.`
      } else if (!fitsUpright) {
        reason = `Dimensions (${dimensions.thickness} × ${dimensions.height} × ${dimensions.depth} mm) exceed upright shelf clearance.`
      } else if (caseId === undefined) {
        reason = 'There is no bookcase in the nook. Add one from the floor plan.'
      } else if (target.scope === 'shelf' && isShelfLocked(protection, target.shelf)) {
        reason = `Shelf ${target.shelf} is locked. Unlock it or change the collection destination.`
      } else if (allowed.length === 0) {
        reason = modeFilter === 'automatic'
          ? 'No unlocked shelf permits Automatic placement.'
          : 'No unlocked shelf permits placement right now.'
      } else if (target.scope === 'shelf') {
        const slot = shelfSlots.get(target.shelf)!
        const preset = densityPreset(slot.effective.density)
        reason = `No open space within ${preset.label} (${preset.rangeLabel}) budget or reserved gaps on Shelf ${target.shelf}.`
      } else {
        reason = 'No open space inside permitted shelves under current density budgets and reserved gaps.'
      }
      results.set(volume.book.id, {
        bookId: volume.book.id,
        workId,
        copyId,
        title: volume.book.title,
        author: volume.book.author,
        resolution,
        action: 'blocked',
        reason,
      })
    }
  }

  const items = waiting.map(volume => results.get(volume.book.id)!)
  const shelfSummaries: ArrivalShelfSummary[] = [...shelfSlots.values()].map(slot => {
    const usedAfterMm = shelfUnits(slot.placed).reduce((sum, unit) => sum + unit.width, 0)
    return {
      shelf: slot.shelf,
      locked: slot.locked,
      effective: slot.effective,
      usableMm: slot.usableMm,
      targetBudgetMm: slot.targetBudgetMm,
      usedBeforeMm: slot.usedBeforeMm,
      usedAfterMm,
      remainingPhysicalMm: slot.locked ? 0 : Math.max(0, slot.usableMm - usedAfterMm),
      remainingTargetMm: slot.locked ? 0 : Math.max(0, slot.targetBudgetMm - usedAfterMm),
      addedCount: slot.addedCount,
    }
  })

  const readyCount = items.filter(item => !!item.suggested).length
  const automaticCount = items.filter(item => item.action === 'automatic' && !!item.suggested).length
  const assistedCount = items.filter(item => item.action === 'assisted' && !!item.suggested).length
  const manualWaitingCount = items.filter(item => item.action === 'manual-waiting').length
  const reviewRequiredCount = items.filter(item => item.action === 'review-required').length
  const blockedCount = items.filter(item => item.action === 'blocked').length

  return {
    items,
    previewPlacements: [...view.placements, ...suggestedPlacements],
    readyCount,
    automaticCount,
    assistedCount,
    manualWaitingCount,
    reviewRequiredCount,
    blockedCount,
    shelves: shelfSummaries,
  }
}
