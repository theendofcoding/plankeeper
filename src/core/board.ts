/** What the board shows about an issue, besides its status. */
import { type Day, daysBetween } from './day.ts'
import {
  currentStatus,
  type Issue,
  lastMovedOn,
  type PlannedProject,
  type Status,
  type Team,
} from './model.ts'
import { projectState } from './planning.ts'
import { areAllDone } from './progress.ts'

/** On a board with several projects, finished issues leave after this many days. */
export const RECENTLY_DONE_DAYS = 14
const LONG_IN_STATUS_DAYS = 7

const daysInStatus = (issue: Issue, today: Day): number =>
  daysBetween(lastMovedOn(issue) ?? issue.createdOn, today)

export const isRecent = (issue: Issue, today: Day): boolean =>
  currentStatus(issue) !== 'done' || daysInStatus(issue, today) < RECENTLY_DONE_DAYS

/** Someone is working on it, or it waits for someone. */
export const isStarted = (issue: Issue): boolean => !['todo', 'done'].includes(currentStatus(issue))

/**
 * What a board with several projects shows of one. Started work is always there, also when its project has
 * not started yet, or was delivered without it. So is what was finished lately. The board of some
 * people also has what they are asked to do in projects that start later. A project that someone chose
 * has all of its issues to do.
 */
export const issuesOnBoard = (
  { project, issues }: PlannedProject,
  today: Day,
  { personIds = [], isChosen = false }: { personIds?: readonly string[]; isChosen?: boolean } = {},
): Issue[] => {
  const state = projectState(project, today)
  const isAsked = ({ assigneeId }: Issue): boolean =>
    state === 'not-started' && assigneeId !== null && personIds.includes(assigneeId)
  return issues.filter(
    (issue) =>
      isRecent(issue, today) &&
      (isChosen || state === 'active' || currentStatus(issue) !== 'todo' || isAsked(issue)),
  )
}

/**
 * Whether a support issue belongs on the board of a team. One that somebody has is only on the
 * boards of their teams. One that nobody has, or someone without a team, is for every team with a
 * support rotation.
 */
export const isSupportOf = (
  assigneeId: string | null,
  team: Team,
  teams: readonly Team[],
): boolean => {
  const hasIt = ({ members }: Team): boolean =>
    members.some(({ personId }) => personId === assigneeId)
  return hasIt(team) || (team.supportPeople > 0 && teams.every((one) => !hasIt(one)))
}

/** The support issues on the board of a team. */
export const supportOnBoard = (
  support: readonly Issue[],
  team: Team,
  teams: readonly Team[],
  today: Day,
): Issue[] =>
  support.filter((issue) => isRecent(issue, today) && isSupportOf(issue.assigneeId, team, teams))

/**
 * Whether a project has a row on a board that is grouped by project. It has one with any issue to show.
 * On the board of everyone, an active one also has it without any, because it is still open. But
 * when only finished issues are left, and those are hidden, it is out of the way.
 */
export const hasRow = (
  { project, issues }: PlannedProject,
  shown: readonly Issue[],
  today: Day,
  { isForEveryone, isDoneHidden }: { isForEveryone: boolean; isDoneHidden: boolean },
): boolean =>
  shown.some((issue) => !isDoneHidden || currentStatus(issue) !== 'done') ||
  (isForEveryone &&
    projectState(project, today) === 'active' &&
    !(isDoneHidden && areAllDone(issues)))

/** How many days an issue has been blocked, or has waited long in another status. Otherwise `null`. */
export const daysWaiting = (issue: Issue, today: Day): number | null => {
  const status = currentStatus(issue)
  const days = daysInStatus(issue, today)
  if (status === 'blocked') {
    return days
  }
  return status !== 'todo' && status !== 'done' && days >= LONG_IN_STATUS_DAYS ? days : null
}

/** The issues with this status. Started work that waits longest comes first, and new results do. */
export const inLane = (issues: readonly Issue[], status: Status): Issue[] => {
  const cards = issues.filter((issue) => currentStatus(issue) === status)
  if (status === 'todo') {
    return cards
  }
  const movedOn = (issue: Issue): string => lastMovedOn(issue) ?? issue.createdOn
  const oldestFirst = cards.toSorted((one, other) => movedOn(one).localeCompare(movedOn(other)))
  return status === 'done' ? oldestFirst.toReversed() : oldestFirst
}
