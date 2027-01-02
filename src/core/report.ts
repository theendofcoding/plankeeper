/** What someone outside the team wants to know about a period. SPEC.md has the rules. */
import { addDays, type Day } from './day.ts'
import {
  type Compared,
  comparePlans,
  type Fate,
  fatesOf,
  type PlanChange,
  type PlanEntry,
} from './history.ts'
import type { Period, PlannedProject, WholePlan } from './model.ts'
import { leftOver } from './periods.ts'
import { byPriority, earlierEnd } from './planning.ts'
import { type Signal, signalsFor } from './signals.ts'

type Kind = PlanChange['kind']
export type Told = Compared & {
  /** What became of it in the period that had it, which can be an earlier one. */
  fates: Fate[]
  /** The reasons for what the report tells, the first one first. */
  reasons: string[]
  /** The end date that people counted on first, when it moved. */
  firstEnd: Day | null
  /** The earlier period that did not finish it, when it is not in the one of the report. */
  leftFrom: Period | null
}
type Group = 'delivered' | 'planned' | 'moved' | 'added' | 'stopped'
export type Report = Record<Group, Told[]> & {
  /** What earlier periods did not finish, and still needs a place in the plan. */
  before: PlannedProject[]
  /** What the team cannot settle alone, with why. */
  toDecide: { planned: PlannedProject; signals: Signal[] }[]
}

/** What changes the promise. That an issue is blocked, or that nothing moved, is for the team. */
const TO_DECIDE = new Set<Signal['kind']>([
  'likely-late',
  'date-at-risk',
  'ends-after-period',
  'waits',
  'nobody-on-it',
  'scope-grew',
])

/** What the report tells of each group. A reason for anything else would explain nothing. */
const TOLD: Record<Group, ReadonlySet<Kind>> = {
  delivered: new Set(['delivered', 'period']),
  planned: new Set(['start', 'end']),
  moved: new Set(['reopened', 'priority', 'start', 'end']),
  added: new Set(['added', 'period', 'restored', 'start', 'end']),
  stopped: new Set(['canceled', 'period']),
}

/** Nothing moves when a project gets its first dates. */
const hasFirstDates = ({ before, changes }: Compared): boolean =>
  before?.entry.startOn === null &&
  before.entry.dueOn === null &&
  changes.some(({ kind }) => kind === 'start' || kind === 'end')

const groupOf = (compared: Compared, [fate]: readonly Fate[]): Group | null => {
  if (fate === 'canceled' || fate === 'left') {
    return 'stopped'
  }
  if (fate === 'delivered') {
    return fate
  }
  if (fate !== undefined && fate !== 'reopened') {
    return 'added'
  }
  if (fate === undefined && hasFirstDates(compared)) {
    return 'planned'
  }
  return compared.changes.some(({ kind }) => TOLD.moved.has(kind)) ? 'moved' : null
}

const firstEndOf = (
  { projectId, after, changes }: Compared,
  projects: readonly PlannedProject[],
): Day | null => {
  const planned = projects.find(({ project }) => project.id === projectId)
  if (planned) {
    return earlierEnd(planned)
  }
  const moved = changes.find(({ kind }) => kind === 'end')
  return moved?.kind === 'end' && moved.from !== after.entry.dueOn ? moved.from : null
}

const toldOf = (
  compared: Compared,
  { group, ...rest }: { group: Group } & Pick<Told, 'fates' | 'leftFrom'>,
  projects: readonly PlannedProject[],
): Told => {
  const { days, changes } = compared
  const firstEnd = firstEndOf(compared, projects)
  const isHere = (kind: Kind): boolean => changes.some((one) => one.kind === kind)
  const isMove = (kind: Kind): boolean => group === 'moved' || kind === 'start' || kind === 'end'
  const isTold = (kind: Kind): boolean =>
    group === 'delivered' && kind === 'end'
      ? firstEnd !== null
      : // What moved and then moved back is not in the report.
        TOLD[group].has(kind) && (!isMove(kind) || isHere(kind))
  const reasons = days
    .filter((day) => day.reason !== '' && day.changes.some(({ kind }) => isTold(kind)))
    .map(({ reason }) => reason)
    .toReversed()
  return { ...compared, ...rest, firstEnd, reasons: [...new Set(reasons)] }
}

/** What the periods that are over had at their end, or on a later day, and what it is now. */
const lateIn = (
  over: readonly Period[],
  from: Day,
  history: readonly PlanEntry[],
  today: Day,
): { one: Compared; old: Period }[] => {
  // The last one that had it is the one that did not finish it.
  const found = new Map(
    over
      .toSorted((one, other) => one.endOn.localeCompare(other.endOn))
      .flatMap((old) =>
        comparePlans(history, old.id, from > old.endOn ? from : old.endOn, today)
          .filter(({ before }) => before?.entry.periodId === old.id)
          .map((one) => [one.projectId, { one, old }] as const),
      ),
  )
  return [...found.values()]
}

/** Since a day that counts too. Nothing in it is about one person, and nothing ever should be. */
export const reportOn = (
  { id, teamId, endOn }: Pick<Period, 'id' | 'teamId' | 'endOn'>,
  since: Day,
  history: readonly PlanEntry[],
  whole: WholePlan,
): Report => {
  const { projects, periods, today } = whole
  const from = addDays(since, -1)
  const isOver = endOn < today
  const before = isOver ? [] : leftOver(projects, teamId, today)
  const over = isOver ? [] : periods.filter((one) => one.teamId === teamId && one.endOn < today)
  const own = comparePlans(history, id, from, today)
  const ownIds = new Set(own.map(({ projectId }) => projectId))
  const late = lateIn(over, from, history, today).filter(({ one: { projectId, after }, old }) => {
    const { periodId } = after.entry
    // One that went on to another period is told there.
    return !ownIds.has(projectId) && (periodId === null || periodId === old.id || periodId === id)
  })
  const all = [
    ...late.map(({ one, old }) => {
      const { finishedOn } = one.after.entry
      // It can be finished on the last day, and be seen here only later.
      const isLeft = finishedOn === null || finishedOn > old.endOn
      return { one, fates: fatesOf(one, old.id), leftFrom: isLeft ? old : null }
    }),
    ...own.map((one) => ({ one, fates: fatesOf(one, id), leftFrom: null })),
  ]
  const inGroup = (group: Group): Told[] =>
    all
      .filter(({ one, fates }) => groupOf(one, fates) === group)
      .map(({ one, fates, leftFrom }) => toldOf(one, { group, fates, leftFrom }, projects))
  const inPeriod = byPriority(projects.filter(({ plan }) => plan.periodId === id))
  return {
    before,
    toDecide: [...before, ...inPeriod]
      .map((planned) => ({
        planned,
        signals: signalsFor(planned, whole).filter(({ kind }) => TO_DECIDE.has(kind)),
      }))
      .filter(({ signals }) => signals.length > 0),
    delivered: inGroup('delivered'),
    planned: inGroup('planned'),
    moved: inGroup('moved'),
    added: inGroup('added'),
    stopped: inGroup('stopped'),
  }
}
