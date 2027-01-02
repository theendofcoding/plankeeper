/**
 * The concepts from SPEC.md, as types, with the few facts every module reads from an issue.
 * Each type says where it lives: the tracker owns the work, this tool owns the plan.
 */
import { addDays, type Day, type Span } from './day.ts'

export const STATUSES = ['todo', 'in-progress', 'blocked', 'in-review', 'done'] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_LABELS: Record<Status, string> = {
  todo: 'To do',
  'in-progress': 'In progress',
  blocked: 'Blocked',
  'in-review': 'In review',
  done: 'Done',
}

/**
 * Lives in the tracker. Names can change or repeat, so everything else refers to the `id`. The
 * `handle` tells two people with the same name apart: an email address, or a name to sign in with. That
 * name tags them after an `@` in a text.
 */
export type Person = { id: string; name: string; handle: string | null }

/**
 * A place in the tracker that has projects and issues: a repository, a Jira space, a Linear team.
 * People choose which ones this tool looks at.
 */
export type Source = {
  /** Never changes, not even when someone renames it. */
  id: string
  name: string
  /** Its page in the tracker. */
  url: string | null
  /** Where an admin lets someone else in, when there is a page for it. */
  addPeopleUrl: string | null
  /** It is gone, or closed to the person who looks. Its projects are not here then. */
  isLost: boolean
}

/** Without accents and capitals, so that "tomas" finds Tomás. */
export const plain = (text: string): string =>
  text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()

const withoutOwner = (name: string): string => name.slice(name.lastIndexOf('/') + 1)

/** Without its owner, unless others have the same name: "shop" for "ana/shop". */
export const shortName = (name: string, all: Iterable<string>): string => {
  const short = withoutOwner(name)
  const isAlone = [...all].every((one) => one === name || withoutOwner(one) !== short)
  return isAlone ? short : name
}

/**
 * `author` is a name to show, not a person's id: some comments come from bots. The text is Markdown,
 * as is the description of a project and of an issue. People change only their own, apart from the
 * items of a checklist.
 */
export type Comment = {
  id: string
  author: string
  /** `null` for a bot, or someone who is gone. */
  authorHandle: string | null
  isMine: boolean
  /** Whether the viewer can check the items of its checklists. Often also in what others wrote. */
  canCheck: boolean
  /** A timestamp, because the time of a comment matters too. */
  at: string
  text: string
}

/** Lives in the tracker. Adapters leave out issues that were canceled, or are duplicates. */
export type Issue = {
  /** Never changes, not even when the tracker gives it another key. Changes and links use it. */
  id: string
  /** What people call it, such as "PAY-13". Only for showing. */
  key: string
  /** Its page in the tracker. */
  url: string | null
  /** `null` is a support issue: work that came in and belongs to no project. */
  projectId: string | null
  title: string
  description: string
  /** Whether the viewer can delete it for good. */
  canDelete: boolean
  assigneeId: string | null
  createdOn: Day
  /** The same as a timestamp, only for showing. */
  createdAt: string
  /**
   * Oldest first. An issue with no change yet is "to do". Some tracker cannot give every step: the
   * last one has to be the status of today, and the day an issue became done has to be right.
   */
  statusChanges: { on: Day; to: Status }[]
  /** What has to be done before this one can go on. There can be some that are not here. */
  blockedByIds: string[]
  /** Only a link, for who reads it. Each side has the other one. There can be some that are not here. */
  relatedIds: string[]
}

/** Lives in the tracker. Adapters leave out those that were canceled. */
export type Project = {
  /** Never changes, not even when the tracker gives it another key. Plans and links use it. */
  id: string
  /** What people call it, such as "PAY-12". Only for showing. */
  key: string
  /** Where it lives. Its issues can be in others too. */
  sourceId: string
  /** Its page in the tracker. */
  url: string | null
  title: string
  description: string
  /** Whether the viewer can delete it for good. */
  canDelete: boolean
  /** The one person who answers for the outcome. They may not be on the team. */
  ownerId: string | null
  startOn: Day | null
  dueOn: Day | null
  /** Set by a person. All issues being done does not mean the outcome is delivered. */
  finishedOn: Day | null
  /**
   * What should end before this one starts: mostly projects, and only those count for its dates. There
   * can be some that are not here.
   */
  blockedByIds: string[]
  /** As with an issue. */
  relatedIds: string[]
}

/** A person on a team. They stay on it from one period to the next. */
export type Member = {
  personId: string
  /** How many projects they run at the same time. `null` means the team's number. */
  projectsAtOnce: number | null
  /** Whether the suggested schedule may put them on support. */
  takesTurns: boolean
  timeOff: Span[]
}

export type PeriodLength = { count: number; unit: 'day' | 'month' }

/** Lives in this tool. */
export type Team = {
  id: string
  name: string
  members: Member[]
  /** How long the periods are that nobody has used yet. */
  periodLength: PeriodLength
  /** For each member without a number of their own. */
  projectsAtOnce: number
  /** Added to every duration, from 0 to 1. */
  bufferShare: number
  /** How many people take support at the same time. Zero means there is no rotation. */
  supportPeople: number
  /** How long a turn lasts. */
  supportWeeks: number
}

/** A stretch of days when these people look after support. */
export type Turn = Span & { personIds: string[] }

/** Lives in this tool. A planning window for one team, such as a quarter. */
export type StoredPeriod = {
  id: string
  teamId: string
  name: string
  startOn: Day
  /** The last day, included. */
  endOn: Day
  /** The turns someone has been put on, oldest first. `turnsIn` adds the ones still to fill. */
  turns: Turn[]
}

/** A period, with the team that plans in it. */
export type Period = StoredPeriod & { team: Team }

/**
 * What the tool chose for a project, or `null` where a person chose. A field that still has this value
 * may be moved by the next suggestion. With any other value, a person has changed it.
 */
export type Suggested = { startOn: Day | null; dueOn: Day | null; personId: string | null }

/** Lives in this tool, next to the project it describes. */
export type ProjectPlan = {
  projectId: string
  /** `null` means the backlog. */
  periodId: string | null
  /** The place in the period's priority order: the lowest comes first. */
  rank: number
  /** Without the buffer. */
  durationWeeks: number | null
  /** The end date when someone marked it as firm, or `null` while it is only a target. */
  firmOn: Day | null
  /**
   * The end date before someone moved it for the first time after the work had started, or `null`
   * while nobody has. Until the start, moving dates is planning.
   */
  firstDueOn: Day | null
  /** The periods that were over before it was delivered, and that it was then moved out of. */
  leftPeriodIds: string[]
  /** Who works on it, usually one person. */
  personIds: string[]
  suggested: Suggested | null
}

/** What a project starts with, before anyone has planned it. */
export const defaultPlan = (projectId: string): ProjectPlan => ({
  projectId,
  periodId: null,
  rank: 0,
  durationWeeks: null,
  firmOn: null,
  firstDueOn: null,
  leftPeriodIds: [],
  personIds: [],
  suggested: null,
})

/** A project with everything the rest of the code needs to know about it. */
export type PlannedProject = {
  project: Project
  plan: ProjectPlan
  /** `null` in the backlog. */
  period: Period | null
  issues: Issue[]
}

/** All there is to know about who does what, and when. */
export type WholePlan = {
  projects: readonly PlannedProject[]
  periods: readonly Period[]
  today: Day
}

/** Puts together what the tracker knows about each project and what this tool knows. */
export const planProjects = (
  { projects, issues }: { projects: readonly Project[]; issues: readonly Issue[] },
  { periods, plans }: { periods: readonly Period[]; plans: readonly ProjectPlan[] },
): PlannedProject[] =>
  projects.map((project) => {
    const plan = plans.find((one) => one.projectId === project.id) ?? defaultPlan(project.id)
    // Someone can empty the end in the tracker. Then there is nothing to be firm about.
    const firmOn = project.dueOn === null ? null : plan.firmOn
    return {
      project,
      plan: { ...plan, firmOn },
      period: periods.find((one) => one.id === plan.periodId) ?? null,
      issues: issues.filter((issue) => issue.projectId === project.id),
    }
  })

export const statusOn = (issue: Issue, day: Day): Status =>
  issue.statusChanges.findLast((change) => change.on <= day)?.to ?? 'todo'

export const currentStatus = (issue: Issue): Status => issue.statusChanges.at(-1)?.to ?? 'todo'

/** The last day the issue ended in another status than it began. A move undone the same day does not count. */
export const lastMovedOn = (issue: Issue): Day | null =>
  issue.statusChanges.findLast(({ on }) => statusOn(issue, on) !== statusOn(issue, addDays(on, -1)))
    ?.on ?? null
