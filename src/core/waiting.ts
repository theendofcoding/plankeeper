/** Projects that wait for other ones: one should start after those end. SPEC.md has the rules. */
import { plannedEnd } from './calendar.ts'
import { addDays, type Day, latest, nextWorkday } from './day.ts'
import type { PlannedProject, WholePlan } from './model.ts'
import { projectState } from './planning.ts'
import { busyUntil } from './staffing.ts'

/** The ones that hold this project up. A delivered one does not anymore. */
export const waitsFor = (
  { project }: PlannedProject,
  projects: readonly PlannedProject[],
): PlannedProject[] =>
  projects.filter(
    (one) => project.blockedByIds.includes(one.project.id) && one.project.finishedOn === null,
  )

/** The unfinished projects that this one holds up. */
export const heldUpBy = (
  { project }: PlannedProject,
  projects: readonly PlannedProject[],
): PlannedProject[] =>
  projects.filter(
    (one) => one.project.blockedByIds.includes(project.id) && one.project.finishedOn === null,
  )

/** Whether a project waits for another one, also through others. */
export const isWaitingFor = (
  planned: PlannedProject,
  other: PlannedProject,
  projects: readonly PlannedProject[],
): boolean => {
  const met = new Set<string>()
  const canReachOther = (one: PlannedProject): boolean =>
    waitsFor(one, projects).some((next) => {
      if (next.project.id === other.project.id) {
        return true
      }
      if (met.has(next.project.id)) {
        return false
      }
      met.add(next.project.id)
      return canReachOther(next)
    })
  return canReachOther(planned)
}

/** The project it waits for that waits for it too, or `null` when there is no circle. */
export const circleWith = (
  planned: PlannedProject,
  projects: readonly PlannedProject[],
): PlannedProject | null =>
  waitsFor(planned, projects).find((one) => isWaitingFor(one, planned, projects)) ?? null

/**
 * When a project ends, or `null` when nothing says so. `isAtBest` when that is not the plan, but the
 * earliest it can finish at its pace.
 */
export type End = { end: Day | null; isAtBest: boolean }

export const endOf = (planned: PlannedProject, whole: WholePlan): End => {
  const end = busyUntil(planned, whole)
  return { end, isAtBest: end !== null && end !== plannedEnd(planned, whole) }
}

export type LastToEnd = End & { planned: PlannedProject }

/** Of the projects that this one waits for, the one that ends last. One without an end can be it. */
export const lastToEnd = (planned: PlannedProject, whole: WholePlan): LastToEnd | null => {
  const ends = waitsFor(planned, whole.projects).map((one): LastToEnd => {
    const { end, isAtBest } = endOf(one, whole)
    // While it is not delivered, it is not over before today.
    return { planned: one, end: end === null ? null : latest(end, whole.today), isAtBest }
  })
  return (
    ends.find(({ end }) => end === null) ??
    ends.toSorted((one, other) => (one.end ?? '').localeCompare(other.end ?? '')).at(-1) ??
    null
  )
}

/** The first working day after that end. */
export const dayAfter = (end: Day): Day => nextWorkday(addDays(end, 1))

export type Wait = {
  /** What it waits for. */
  on: PlannedProject
} & (
  | { problem: 'circle' }
  /** It has started, although the other one is not delivered. */
  | { problem: 'started' }
  | { problem: 'no-end' }
  /** It starts before this day is over. */
  | { problem: 'early'; until: Day; isAtBest: boolean }
)

/** What is wrong with the dates of a project that waits for another one, or `null`. */
export const waitProblem = (planned: PlannedProject, whole: WholePlan): Wait | null => {
  const { project } = planned
  if (project.finishedOn !== null) {
    return null
  }
  const circle = circleWith(planned, whole.projects)
  if (circle) {
    return { on: circle, problem: 'circle' }
  }
  if (project.startOn === null) {
    return null
  }
  const last = lastToEnd(planned, whole)
  if (last === null) {
    return null
  }
  const { planned: on, end, isAtBest } = last
  if (projectState(project, whole.today) === 'active') {
    return { on, problem: 'started' }
  }
  if (end === null) {
    return { on, problem: 'no-end' }
  }
  return project.startOn <= end ? { on, problem: 'early', until: end, isAtBest } : null
}
