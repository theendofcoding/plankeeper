/** What the plan said about each project, day by day. SPEC.md has the rules. */
import { addDays, type Day } from './day.ts'
import type { PlannedProject } from './model.ts'
import { byFirstDifference } from './sorting.ts'

/** A project at the end of a day. It stays true until the next one of the same project. */
export type PlanEntry = {
  projectId: string
  on: Day
  /** For when the project is gone. */
  title: string
  /** `null` means the backlog. */
  periodId: string | null
  rank: number
  startOn: Day | null
  dueOn: Day | null
  finishedOn: Day | null
  personIds: string[]
  issueIds: string[]
  /** Canceled or deleted. */
  isGone: boolean
  /** Why it changed on this day, if someone said so. */
  reason: string
}

export type PlanChange =
  | { kind: 'added' | 'canceled' | 'restored' | 'delivered' | 'reopened' }
  | { kind: 'period'; from: string | null; to: string | null }
  | { kind: 'priority'; from: number; to: number }
  | { kind: 'start' | 'end'; from: Day | null; to: Day | null }
  | { kind: 'people'; from: string[]; to: string[] }
  | { kind: 'issues'; added: string[]; left: string[] }

const isSameList = (one: readonly string[], other: readonly string[]): boolean =>
  one.length === other.length && one.every((id) => other.includes(id))

const isSame = (one: PlanEntry, other: PlanEntry): boolean =>
  one.title === other.title &&
  one.periodId === other.periodId &&
  one.rank === other.rank &&
  one.startOn === other.startOn &&
  one.dueOn === other.dueOn &&
  one.finishedOn === other.finishedOn &&
  one.isGone === other.isGone &&
  isSameList(one.personIds, other.personIds) &&
  isSameList(one.issueIds, other.issueIds)

/** What the plan said at the end of a day, by the id of the project. */
export type PlanOfDay = ReadonlyMap<string, PlanEntry>

export const planOn = (history: readonly PlanEntry[], day: Day): PlanOfDay => {
  const plan = new Map<string, PlanEntry>()
  for (const entry of history) {
    const last = plan.get(entry.projectId)
    if (entry.on <= day && (!last || last.on < entry.on)) {
      plan.set(entry.projectId, entry)
    }
  }
  return plan
}

/** The first day that is known, or `null` before there is any. */
export const firstDayOf = (history: readonly PlanEntry[]): Day | null =>
  history.reduce<Day | null>((first, { on }) => (first === null || on < first ? on : first), null)

/**
 * What to add to the history, so that it ends with the plan of today. A project comes in once it is in
 * a period: before that, it is only an idea.
 */
export const missingEntries = (
  projects: readonly PlannedProject[],
  history: readonly PlanEntry[],
  today: Day,
  /** Whether the tracker would have given this project. Otherwise, nobody knows what became of it. */
  isInSight: (projectId: string) => boolean,
): PlanEntry[] => {
  const latest = planOn(history, today)
  const now = projects.flatMap(({ project, plan, issues }): PlanEntry[] => {
    const last = latest.get(project.id)
    if (!last && plan.periodId === null) {
      return []
    }
    const { title, startOn, dueOn, finishedOn } = project
    const entry = {
      projectId: project.id,
      on: today,
      title,
      periodId: plan.periodId,
      rank: plan.rank,
      startOn,
      dueOn,
      finishedOn,
      personIds: plan.personIds,
      issueIds: issues.map(({ id }) => id),
      isGone: false,
      reason: '',
    }
    return last && isSame(last, entry) ? [] : [entry]
  })
  const ids = new Set(projects.map(({ project }) => project.id))
  const gone = [...latest.values()]
    .filter(({ projectId, isGone }) => !isGone && !ids.has(projectId) && isInSight(projectId))
    .map((last) => ({ ...last, on: today, isGone: true, reason: '' }))
  return [...now, ...gone]
}

/**
 * Puts entries in the history. One of the same project and day takes the place of the other. A
 * project that came in and went back to the backlog on its first day was never in the plan.
 */
export const withEntries = (
  history: readonly PlanEntry[],
  entries: readonly PlanEntry[],
): PlanEntry[] => {
  const keyOf = ({ projectId, on }: PlanEntry): string => `${on} ${projectId}`
  const all = new Map(history.map((entry) => [keyOf(entry), entry]))
  for (const entry of entries) {
    const { projectId, on, periodId } = entry
    const isKnown = history.some((one) => one.projectId === projectId && one.on < on)
    if (periodId === null && !isKnown) {
      all.delete(keyOf(entry))
      continue
    }
    // The reason of that day is still a reason.
    const reason = entry.reason === '' ? (all.get(keyOf(entry))?.reason ?? '') : entry.reason
    all.set(keyOf(entry), { ...entry, reason })
  }
  return [...all.values()]
}

/** Its place among the projects of its period that are not delivered, from 1. */
const placeIn = (plan: PlanOfDay, entry: PlanEntry): number | null => {
  const isOpen = ({ periodId, isGone, finishedOn }: PlanEntry): boolean =>
    periodId === entry.periodId && !isGone && finishedOn === null
  const isBefore = (one: PlanEntry): boolean =>
    one.rank < entry.rank || (one.rank === entry.rank && one.projectId < entry.projectId)
  return entry.periodId === null || !isOpen(entry)
    ? null
    : [...plan.values()].filter((one) => isOpen(one) && isBefore(one)).length + 1
}

type Placed = { entry: PlanEntry; place: number | null }
const placedIn = (plan: PlanOfDay, projectId: string): Placed | null => {
  const entry = plan.get(projectId)
  return entry ? { entry, place: placeIn(plan, entry) } : null
}

const DELIVERED: PlanChange = { kind: 'delivered' }
const changesFrom = (before: Placed | null, after: Placed | null): PlanChange[] => {
  if (!after) {
    return []
  }
  const { entry: now } = after
  if (!before) {
    const isDelivered = now.finishedOn !== null
    return now.isGone ? [] : [{ kind: 'added' }, ...(isDelivered ? [DELIVERED] : [])]
  }
  const { entry: last } = before
  if (now.isGone !== last.isGone) {
    return [{ kind: now.isGone ? 'canceled' : 'restored' }]
  }
  const changes: (PlanChange | false)[] = [
    (now.finishedOn === null) !== (last.finishedOn === null) && {
      kind: now.finishedOn === null ? 'reopened' : 'delivered',
    },
    now.periodId !== last.periodId && { kind: 'period', from: last.periodId, to: now.periodId },
    // When another project moves past it, its place changes too, but nobody moved this one.
    now.periodId === last.periodId &&
      now.rank !== last.rank &&
      before.place !== null &&
      after.place !== null &&
      before.place !== after.place && {
        kind: 'priority',
        from: before.place,
        to: after.place,
      },
    now.startOn !== last.startOn && { kind: 'start', from: last.startOn, to: now.startOn },
    now.dueOn !== last.dueOn && { kind: 'end', from: last.dueOn, to: now.dueOn },
    !isSameList(now.personIds, last.personIds) && {
      kind: 'people',
      from: last.personIds,
      to: now.personIds,
    },
    !isSameList(now.issueIds, last.issueIds) && {
      kind: 'issues',
      added: now.issueIds.filter((id) => !last.issueIds.includes(id)),
      left: last.issueIds.filter((id) => !now.issueIds.includes(id)),
    },
  ]
  return changes.filter((one) => one !== false)
}

export type ChangedDay = { on: Day; changes: PlanChange[]; reason: string }

/** Puts the plan of a day together once, for all the projects that ask for it. */
const plansOf = (history: readonly PlanEntry[]): ((day: Day) => PlanOfDay) => {
  const known = new Map<Day, PlanOfDay>()
  return (day) => {
    const plan = known.get(day) ?? planOn(history, day)
    known.set(day, plan)
    return plan
  }
}

/**
 * The days on which one of these projects changed, or for which someone gave a reason, the latest
 * first. The first day of the history has no day before it.
 */
const changedDays = (
  entries: readonly PlanEntry[],
  planAt: (day: Day) => PlanOfDay,
): ChangedDay[] =>
  entries
    .toSorted((one, other) => other.on.localeCompare(one.on))
    .map(({ projectId, on, reason }) => {
      const before = placedIn(planAt(addDays(on, -1)), projectId)
      return { on, reason, changes: changesFrom(before, placedIn(planAt(on), projectId)) }
    })
    .filter(({ changes, reason }) => changes.length > 0 || reason !== '')

export const changesByDay = (projectId: string, history: readonly PlanEntry[]): ChangedDay[] => {
  const first = firstDayOf(history)
  const entries = history.filter((one) => one.projectId === projectId && one.on !== first)
  return changedDays(entries, plansOf(history))
}

/** A project on two days. `null` when the plan did not have it yet. */
export type Compared = {
  projectId: string
  before: Placed | null
  after: Placed
  changes: PlanChange[]
  /** The days in between on which it changed, the latest first. */
  days: ChangedDay[]
}

/** What became of the projects that a period had on one of two days, in the order of the later day. */
export const comparePlans = (
  history: readonly PlanEntry[],
  periodId: string,
  from: Day,
  to: Day,
): Compared[] => {
  const planAt = plansOf(history)
  const [then, now] = [planAt(from), planAt(to)]
  const isIn = (one: Placed | null): boolean =>
    one?.entry.periodId === periodId && !one.entry.isGone
  return [...now.keys()]
    .flatMap((projectId): Compared[] => {
      const [before, after] = [placedIn(then, projectId), placedIn(now, projectId)]
      if (!after || (!isIn(before) && !isIn(after))) {
        return []
      }
      const entries = history.filter(
        (one) => one.projectId === projectId && one.on > from && one.on <= to,
      )
      const days = changedDays(entries, planAt)
      return [{ projectId, before, after, changes: changesFrom(before, after), days }]
    })
    .toSorted(
      byFirstDifference(
        (one, other) => Number(isIn(other.after)) - Number(isIn(one.after)),
        (one, other) => one.after.entry.rank - other.after.entry.rank,
      ),
    )
}

/** What became of a project in a period, when that is more than another date. */
export type Fate = 'canceled' | 'left' | 'delivered' | 'reopened' | 'added' | 'came' | 'restored'

/** The one that matters most comes first. */
export const fatesOf = ({ after, changes }: Compared, periodId: string): Fate[] => {
  const hasOne = (wanted: PlanChange['kind']): boolean =>
    changes.some(({ kind }) => kind === wanted)
  if (hasOne('canceled')) {
    return ['canceled']
  }
  if (after.entry.periodId !== periodId) {
    return ['left']
  }
  const fates = ['delivered', 'reopened', 'added', 'restored'] as const
  return [...fates.filter((kind) => hasOne(kind)), ...(hasOne('period') ? ['came' as const] : [])]
}

/** Who works on something, and how it is cut into issues, is for the team. */
const isForTeam = ({ kind }: PlanChange): boolean => kind === 'people' || kind === 'issues'

/** What happens to a project in another period is explained there. */
const isForLeaving = ({ kind }: PlanChange): boolean => kind === 'period' || kind === 'canceled'

/** The day that needs a reason most: the last one with a change that others can read about. */
export const dayToExplain = (
  { after, changes, days }: Compared,
  periodId: string,
): ChangedDay | undefined => {
  if (changes.length === 0) {
    return undefined
  }
  const hasLeft = after.entry.periodId !== periodId
  const told = changes.filter((one) => (hasLeft ? isForLeaving(one) : !isForTeam(one)))
  const kinds = new Set(told.map(({ kind }) => kind))
  return days.find((day) => day.changes.some(({ kind }) => kinds.has(kind))) ?? days[0]
}
