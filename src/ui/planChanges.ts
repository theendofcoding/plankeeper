/** Changes to the plan that take more than one save, or that several screens make. */
import { plannedEnd } from '../core/calendar.ts'
import { addDays, type Day, formatDay, type Span } from '../core/day.ts'
import {
  currentStatus,
  type Issue,
  type Period,
  type PeriodLength,
  type PlannedProject,
  type Status,
  STATUS_LABELS,
  type Suggested,
  type Team,
} from '../core/model.ts'
import { allPeriods } from '../core/periods.ts'
import {
  byPriority,
  datesIn,
  endMemory,
  isAbove,
  lastRank,
  projectState,
  rankAt,
} from '../core/planning.ts'
import { areAllDone } from '../core/progress.ts'
import {
  type Choice,
  choiceOf,
  isSameChoice,
  pausesFrom,
  pausesOf,
  setByPerson,
  withChoice,
} from '../core/schedule.ts'
import {
  endToFill,
  expectedFinish,
  finishOf,
  isSameFinish,
  overloadsOf,
  shortageOf,
} from '../core/staffing.ts'
import { turnsToKeep } from '../core/support.ts'
import { heldUpBy, waitProblem } from '../core/waiting.ts'
import { isNormalizedError, noThrow } from '../noThrow.ts'
import { type NewImage, type PeriodFields, Refusal, type TeamFields } from '../ports.ts'
import { descriptionKey, keepDraft } from './drafts.ts'
import {
  finishText,
  lengthText,
  listOf,
  overloadText,
  plural,
  shortText,
  spanText,
  waitText,
} from './parts.tsx'
import {
  boardHref,
  issueHref,
  issuesHref,
  NOBODY,
  projectHref,
  type Screen,
  slugFor,
  slugsIn,
} from './route.ts'
import type { Notice, Outcome, Workspace } from './useWorkspace.ts'

/** What waits for support once a project is like this, and did not before, each in a few words. */
export const pauseTexts = (next: PlannedProject, workspace: Workspace): string[] => {
  const isNext = (one: PlannedProject): boolean => one.project.id === next.project.id
  const after = {
    ...workspace,
    projects: workspace.projects.map((one) => (isNext(one) ? next : one)),
  }
  const textOf = (spans: readonly Span[]): string =>
    `pauses ${listOf(spans.map((span) => spanText(span, workspace.today)))}, for support`
  const before = workspace.projects.find((one) => isNext(one))
  const own = pausesOf(next, after)
  const isSame =
    own.length === 0 ||
    (before !== undefined && textOf(pausesOf(before, workspace)) === textOf(own))
  return [
    ...(isSame ? [] : [`It ${textOf(own)}`]),
    ...pausesFrom(workspace, after)
      .filter(({ planned }) => !isNext(planned))
      .map(({ planned, spans }) => `“${planned.project.title}” ${textOf(spans)}`),
  ]
}

/** "Needs 3 weeks, but its dates leave only 2.2", when that is worse than before, or nothing. */
export const shortTexts = (next: PlannedProject, workspace: Workspace): string[] => {
  const isNext = (one: PlannedProject): boolean => one.project.id === next.project.id
  const before = workspace.projects.find((one) => isNext(one))
  const projects = workspace.projects.map((one) => (isNext(one) ? next : one))
  const shortage = shortageOf(next, { ...workspace, projects })
  const hadBefore = (before && shortageOf(before, workspace)?.has) ?? Infinity
  return shortage && shortage.has < hadBefore ? [shortText(shortage)] : []
}

/**
 * What starts too early for a project it waits for once a project is like this: this one, also when it
 * already did and only moved, or one that waits for it and now has another problem than before.
 */
export const waitTexts = (next: PlannedProject, workspace: Workspace): string[] => {
  const isNext = (one: PlannedProject): boolean => one.project.id === next.project.id
  const projects = workspace.projects.map((one) => (isNext(one) ? next : one))
  const textOf = (planned: PlannedProject | undefined, whole: Workspace): string => {
    const wait = planned && waitProblem(planned, whole)
    return wait ? waitText(wait, workspace.today) : ''
  }
  return [next, ...heldUpBy(next, projects)].flatMap((one) => {
    const before = workspace.projects.find(({ project }) => project.id === one.project.id)
    const text = textOf(one, { ...workspace, projects })
    const isMoved = isNext(one) && before?.project.startOn !== next.project.startOn
    if (text === '' || (!isMoved && text === textOf(before, workspace))) {
      return []
    }
    return `${isNext(one) ? 'It' : `“${one.project.title}”`} ${text}`
  })
}

/** What a message adds about people and their other projects once a project is like this, or nothing. */
export const sideEffects = (next: PlannedProject, workspace: Workspace): string => {
  const { nameOf, today } = workspace
  const projects = workspace.projects.map((one) =>
    one.project.id === next.project.id ? next : one,
  )
  return [
    ...overloadsOf(next, { ...workspace, projects }).map(
      (one) => `${nameOf(one.personId)} has ${overloadText(one, today)}`,
    ),
    ...pauseTexts(next, workspace),
    ...shortTexts(next, workspace),
    ...waitTexts(next, workspace),
  ]
    .map((text) => ` ${text}.`)
    .join('')
}

/** Saves only what differs. */
export const saveChoice = async (
  { tracker, planStore, today }: Pick<Workspace, 'tracker' | 'planStore' | 'today'>,
  /** As it was before anyone changed it, also to undo that. */
  planned: PlannedProject,
  { from, to, suggested }: { from: Choice; to: Choice; suggested: Suggested | null },
): Promise<void> => {
  const key = planned.project.id
  const ends = { from: from.dueOn, to: to.dueOn }
  await planStore.updatePlan(key, { suggested, ...endMemory(planned, ends, today) })
  if (from.startOn !== to.startOn || from.dueOn !== to.dueOn) {
    await tracker.updateProject(key, {
      ...(from.startOn !== to.startOn && { startOn: to.startOn }),
      ...(from.dueOn !== to.dueOn && { dueOn: to.dueOn }),
    })
  }
  for (const personId of from.personIds) {
    if (!to.personIds.includes(personId)) {
      await planStore.setWorksOn(key, personId, false)
    }
  }
  for (const personId of to.personIds) {
    if (!from.personIds.includes(personId)) {
      await planStore.setWorksOn(key, personId, true)
    }
  }
}

/** Whether nothing says when it ends, and someone still has to work on it. */
export const isDurationMissing = ({ project, plan, issues }: PlannedProject): boolean =>
  plan.durationWeeks === null &&
  project.dueOn === null &&
  project.finishedOn === null &&
  !areAllDone(issues)

type Move = { planned: PlannedProject; period: Period | null; rank: number }

/** The project where a move brings it, with everything else as it was. */
const moved = ({ planned, period, rank }: Move): PlannedProject => ({
  ...planned,
  period,
  plan: { ...planned.plan, periodId: period?.id ?? null, rank },
})

/** The plan after all of these moves, because the projects in a period can pause each other. */
const planAfter = (workspace: Workspace, moves: readonly Move[]): Workspace => ({
  ...workspace,
  projects: workspace.projects.map((one) => {
    const move = moves.find(({ planned }) => planned.project.id === one.project.id)
    return move ? moved(move) : one
  }),
})

type EndNeeded = Required<Pick<Notice, 'text' | 'link'>>

type Steps = {
  /** Only for started work. The others get their dates from a schedule. */
  newEnd: Day | null
  /** What it still needs, when it has started, or `null`. */
  needs: EndNeeded | null
  /** What someone has to do again, and why, or `null`. */
  lost: string | null
  save: () => Promise<void>
  undo: () => Promise<void>
}

/**
 * How a project goes to a period, or to the backlog. Before it starts, it loses what the tool suggested,
 * because that was for the other period. What a person has set comes along, except for dates that are
 * not in the new period.
 */
const stepsTo = (workspace: Workspace, move: Move, after: Workspace): Steps => {
  const { planned, period, rank: nextRank } = move
  const { planStore, today } = workspace
  const { project, plan } = planned
  const { periodId, rank, suggested, firmOn, leftPeriodIds } = plan
  const from = choiceOf(planned)
  const isStarted = projectState(project, today) !== 'not-started'
  const there = moved(move)
  const newEnd = isStarted ? endToFill(there, after) : null
  const set = setByPerson(planned)
  const kept = period
    ? { ...set, ...datesIn(set, { from: period.startOn, to: period.endOn }) }
    : set
  const to = isStarted ? { ...from, dueOn: from.dueOn ?? newEnd } : kept
  // A period that is over keeps count of what it did not finish.
  const isLeft =
    planned.period !== null && planned.period.endOn < today && project.finishedOn === null
  const left = [...leftPeriodIds, ...(isLeft && periodId !== null ? [periodId] : [])].filter(
    (id) => id !== period?.id,
  )
  // Everything else that it had is still there.
  const isEndOnly = isSameChoice({ ...from, dueOn: null }, to)
  const why = !isSameChoice(set, kept)
    ? `${isEndOnly ? 'its end was' : 'its dates were'} outside that period${firmOn !== null && to.dueOn === null ? ', and its end is no longer firm' : ''}`
    : `what was suggested was for ${planned.period?.name ?? 'another period'}`
  return {
    newEnd,
    needs: isStarted ? endNeeded(there, after) : null,
    lost:
      period === null || isStarted || isSameChoice(from, to)
        ? null
        : `${isEndOnly ? 'It needs another end date' : 'It has to be planned again'}, because ${why}.`,
    save: async () => {
      const chosen =
        newEnd === null ? suggested : { startOn: null, personId: null, ...suggested, dueOn: newEnd }
      await saveChoice(workspace, planned, { from, to, suggested: isStarted ? chosen : null })
      await planStore.updatePlan(project.id, {
        periodId: period?.id ?? null,
        rank: nextRank,
        leftPeriodIds: left,
      })
    },
    undo: async () => {
      await saveChoice(workspace, planned, { from: to, to: from, suggested })
      await planStore.updatePlan(project.id, { periodId, rank, leftPeriodIds })
    },
  }
}

/** What to say when the planned end of a project without an end date is over, or `null`. */
export const endNeeded = (planned: PlannedProject, workspace: Workspace): EndNeeded | null => {
  const { project } = planned
  if (project.dueOn !== null || project.finishedOn !== null) {
    return null
  }
  const over = plannedEnd(planned, workspace)
  if (over === null || over >= workspace.today) {
    return null
  }
  return {
    text: `Its duration and the buffer were over on ${formatDay(over, workspace.today)}, so it needs an end date from you.`,
    link: { text: 'Set end date', href: projectHref(project.id), field: 'end' },
  }
}

/** Moves a project to the end of a period, or to the backlog. */
export const moveToPeriod = async (
  workspace: Workspace,
  planned: PlannedProject,
  period: Period | null,
): Promise<Outcome> => {
  const { plans, run, today } = workspace
  const { project } = planned
  const move = { planned, period, rank: lastRank(plans, period?.id ?? null) }
  const after = planAfter(workspace, [move])
  const { newEnd, needs, lost, save, undo } = stepsTo(workspace, move, after)
  const again = lost === null ? '' : ` ${lost}`
  const isOpen = period !== null && isDurationMissing(planned)
  return run(save, {
    notice: {
      text: `Moved “${project.title}” to ${period?.name ?? 'the backlog'}.${again}${isOpen ? ' Nobody said how long it takes yet.' : ''}${newEnd === null ? '' : ` It ends on ${formatDay(newEnd, today)}.`}${needs === null ? '' : ` ${needs.text}`}`,
      ...(isOpen && {
        link: { text: 'Set duration', href: projectHref(project.id), field: 'duration' },
      }),
      ...(needs && { link: needs.link }),
      undo: async () => run(undo),
    },
  })
}

/** Brings unfinished projects to the top of a period: first the started ones, in the order they had. */
export const carryOver = async (
  workspace: Workspace,
  unfinished: readonly PlannedProject[],
  period: Period,
): Promise<Outcome> => {
  const { projects, plans, run, today } = workspace
  const placeOf = ({ project }: PlannedProject): 0 | 1 =>
    projectState(project, today) === 'active' ? 0 : 1
  const inOrder = unfinished.toSorted((one, other) => {
    const difference = placeOf(one) - placeOf(other)
    if (difference !== 0) {
      return difference
    }
    return isAbove(one, other) ? -1 : 1
  })
  const first = rankAt(
    byPriority(projects).filter(({ plan }) => plan.periodId === period.id),
    0,
    plans.filter(({ periodId }) => periodId === period.id),
  )
  const moves = inOrder.map((planned, index) => ({
    planned,
    period,
    rank: first + 1 - inOrder.length + index,
  }))
  const after = planAfter(workspace, moves)
  const steps = moves.map((move) => stepsTo(workspace, move, after))
  const again = inOrder.filter((_, index) => steps[index]?.lost !== null)
  const ended = steps.filter(({ newEnd }) => newEnd !== null).length
  const endless = steps.filter(({ needs }) => needs !== null).length
  const unknown = inOrder.filter((planned) => isDurationMissing(planned)).length
  const names =
    again.length > 3
      ? `${again.length} of them`
      : listOf(again.map(({ project }) => `“${project.title}”`))
  return run(
    async () => {
      for (const { save } of steps) {
        await save()
      }
    },
    {
      notice: {
        text: `Moved ${plural(steps.length, 'project')} to the top of ${period.name}.${again.length === 0 ? '' : ` ${names} ${again.length === 1 ? 'has' : 'have'} to be planned again.`}${ended === 0 ? '' : ` ${ended} got an end date.`}${endless === 0 ? '' : ` ${endless} ${endless === 1 ? 'needs' : 'need'} an end date from you.`}${unknown === 0 ? '' : ` ${unknown} ${unknown === 1 ? 'needs' : 'need'} a duration.`}`,
        undo: async () =>
          run(async () => {
            for (const { undo } of steps) {
              await undo()
            }
          }),
      },
    },
  )
}

/** The project when the tool may choose again. A firm date is a promise, so that stays. */
export const released = (planned: PlannedProject): PlannedProject => {
  const { project, plan } = planned
  const dueOn = plan.firmOn !== null ? project.dueOn : null
  const free = withChoice(planned, { startOn: null, dueOn, personIds: [] })
  return { ...free, plan: { ...free.plan, suggested: null } }
}

/** Whether a person has set anything that the tool could choose instead. */
export const canRelease = (planned: PlannedProject): boolean =>
  !isSameChoice(setByPerson(planned), choiceOf(released(planned)))

/** Gives a project another place among the projects of its period that are not delivered. */
export const changePriority = async (
  workspace: Workspace,
  open: readonly PlannedProject[],
  planned: PlannedProject,
  place: number,
): Promise<Outcome> => {
  const { plans, planStore, run } = workspace
  const { project, plan } = planned
  const rank = rankAt(
    open.filter((one) => one.project.id !== project.id),
    place,
    plans.filter(({ periodId }) => periodId === plan.periodId),
  )
  const pauses = pauseTexts({ ...planned, plan: { ...plan, rank } }, workspace)
  return run(async () => planStore.updatePlan(project.id, { rank }), {
    notice: {
      text: [
        `“${project.title}” is now number ${place + 1}`,
        ...(project.startOn === null ? [] : ['Its dates stay the same']),
        ...pauses,
      ]
        .join('. ')
        .concat('.'),
      undo: async () => run(async () => planStore.updatePlan(project.id, { rank: plan.rank })),
    },
  })
}

/** What other issues do to the expected finish of their project, or nothing when it stays. */
const finishTexts = (
  planned: PlannedProject,
  issues: PlannedProject['issues'],
  workspace: Workspace,
): string[] => {
  const { today } = workspace
  const before = finishOf(planned, workspace)
  const after = finishOf({ ...planned, issues }, workspace)
  if (!after || (before && isSameFinish(before, after))) {
    return []
  }
  const { startOn, dueOn } = planned.project
  /** An estimate from the plan is too early to warn about. */
  const hasPace = startOn !== null && expectedFinish(startOn, planned, workspace).kind === 'range'
  const isLate = hasPace && dueOn !== null && after.earliest > dueOn
  const isAtRisk = hasPace && dueOn !== null && (after.latest === null || after.latest > dueOn)
  const end = dueOn === null ? '' : `its end date, ${formatDay(dueOn, today)}`
  const lateText = isLate ? `, after ${end}` : isAtRisk ? `, maybe after ${end}` : ''
  return [
    `The project is now expected ${finishText(after, today)}${lateText}.`,
    ...(before ? [`It was ${finishText(before, today)}.`] : []),
  ]
}

/** What to say when this issue goes away. */
export const noticeWithout = (
  { id }: Issue,
  planned: PlannedProject | null,
  workspace: Workspace,
): Notice => {
  if (!planned) {
    return { text: '' }
  }
  const { project, issues } = planned
  const others = issues.filter((one) => one.id !== id)
  const isLast = !areAllDone(issues) && areAllDone(others) && project.finishedOn === null
  return isLast
    ? {
        text: `It was the last open issue of “${project.title}”. Do customers have it?`,
        link: { text: 'Open project', href: projectHref(project.id) },
      }
    : { text: finishTexts(planned, others, workspace).join(' ') }
}

const laterTexts = (projectId: string | null, howMany: number, workspace: Workspace): string[] => {
  const { projects, today } = workspace
  const planned = projects.find(({ project }) => project.id === projectId)
  if (!planned) {
    return []
  }
  const added: Issue = {
    id: '',
    key: '',
    url: null,
    projectId,
    title: '',
    description: '',
    canDelete: false,
    assigneeId: null,
    createdOn: today,
    createdAt: '',
    statusChanges: [],
    blockedByIds: [],
    relatedIds: [],
  }
  return finishTexts(
    planned,
    [...planned.issues, ...Array.from({ length: howMany }, () => added)],
    workspace,
  )
}

/** The projects of the issues that were added since these were loaded. That waits for every save. */
const addedSince = new WeakMap<Workspace['projects'], (string | null)[]>()

type NewIssue = {
  title: string
  sourceId: string
  description: string
  images: readonly NewImage[]
  assigneeId: string | null
}

/** `isWhole` is `false` when only its description could not be saved. */
const createIssue = async (
  { tracker }: Workspace,
  projectId: string | null,
  { title, sourceId, description, images, assigneeId }: NewIssue,
): Promise<{ id: string; isWhole: boolean }> => {
  const created = await noThrow(async () =>
    tracker.createIssue(projectId, { title, assigneeId, sourceId }),
  )
  if (isNormalizedError(created)) {
    const { cause } = created
    if (cause instanceof Refusal) {
      throw cause
    }
    console.error(cause)
    // By its name, because someone can be typing the next one by now.
    throw new Refusal(`“${title}” could not be saved. Try again.`)
  }
  const { id } = created
  if (description === '') {
    return { id, isWhole: true }
  }
  // Images need an issue to go to.
  const described = await noThrow(async () => tracker.updateIssue(id, { description }, images))
  if (isNormalizedError(described)) {
    console.error(described.cause)
    keepDraft(descriptionKey(id), description)
    return { id, isWhole: false }
  }
  return { id, isWhole: true }
}

export const addIssue = async (
  workspace: Workspace,
  projectId: string | null,
  { whyNotHere, ...issue }: NewIssue & { whyNotHere: string | null },
): Promise<Outcome> => {
  const { run, nameOf } = workspace
  const { title, assigneeId } = issue
  const added = addedSince.get(workspace.projects) ?? []
  added.push(projectId)
  addedSince.set(workspace.projects, added)
  const later = laterTexts(projectId, added.filter((id) => id === projectId).length, workspace)
  const outcome = await run(async () => createIssue(workspace, projectId, issue), {
    notice: ({ id, isWhole }) => ({
      text: [
        `Added “${title}”${assigneeId === null ? '' : ` for ${nameOf(assigneeId)}`}.`,
        ...(isWhole ? [] : ['Its description could not be saved. Open it to try again.']),
        ...(whyNotHere === null ? [] : [whyNotHere]),
        ...later,
      ].join(' '),
      link: { text: 'Open issue', href: issueHref(id) },
    }),
  })
  if (outcome !== 'saved') {
    added.splice(added.indexOf(projectId), 1)
  }
  return outcome
}

export const assignIssue = async (
  { tracker, run, nameOf }: Workspace,
  { id, title, assigneeId: before }: Issue,
  assigneeId: string | null,
): Promise<Outcome> =>
  run(async () => tracker.updateIssue(id, { assigneeId }), {
    notice: {
      text: `${assigneeId === null ? 'Nobody' : nameOf(assigneeId)} has “${title}” now.`,
      undo: async () =>
        run(async () => tracker.updateIssue(id, { assigneeId: before }), {
          expected: { id, assigneeId: before },
        }),
    },
    expected: { id, assigneeId },
  })

const NOT_STARTED = 'Its project has not started, so the team board leaves it out.'

/** Gives an issue to another project, or to support when that is `null`. */
export const changeProject = async (
  workspace: Workspace,
  issue: Issue,
  projectId: string | null,
): Promise<Outcome> => {
  const { projects, tracker, run, today } = workspace
  const { id, title, projectId: before } = issue
  const planned = (one: string | null): PlannedProject | null =>
    projects.find(({ project }) => project.id === one) ?? null
  const to = planned(projectId)
  const isGone =
    currentStatus(issue) === 'todo' &&
    to !== null &&
    projectState(to.project, today) === 'not-started'
  // What it does to the other expected finish is less important, and two of them are hard to read.
  const { text, link } = noticeWithout(issue, planned(before), workspace)
  return run(async () => tracker.setProject(id, projectId), {
    notice: {
      text: [
        `Moved “${title}” to ${to === null ? 'support' : `“${to.project.title}”`}.`,
        ...(to ? finishTexts(to, [...to.issues, { ...issue, projectId }], workspace) : []),
        ...(isGone ? [NOT_STARTED] : []),
        ...(link ? [text] : []),
      ].join(' '),
      ...(link && { link }),
      undo: async () =>
        run(async () => tracker.setProject(id, before), { expected: { id, projectId: before } }),
    },
    expected: { id, projectId },
  })
}

/** Who gets an issue when it starts and nobody has it, with the link of their board. */
export type Taker = { id: string; name: string; href: string }

/** The person who came to this board to look for an issue. */
export const takerOn = (screen: Screen, { people, nameOf }: Workspace): Taker | null => {
  if (screen.view !== 'board' && screen.view !== 'issues') {
    return null
  }
  const { slug, who, taker } = screen
  const id = people.find((one) => slugFor(one.id) === taker)?.id
  if (slug === null || who !== NOBODY || id === undefined) {
    return null
  }
  const href =
    screen.view === 'board'
      ? boardHref(slug, { who: [id], projectIds: slugsIn(screen.projects) })
      : issuesHref(slug, { who: [id] })
  return { id, name: nameOf(id), href }
}

export const moveIssue = async (
  { tracker, run, projects, today }: Workspace,
  issue: Issue,
  to: Status,
  taker: Taker | null,
): Promise<void> => {
  const { id, title, projectId, statusChanges } = issue
  const from = currentStatus(issue)
  if (from === to) {
    return
  }
  const isTaken = taker !== null && issue.assigneeId === null && from === 'todo'
  const own = projects.find(({ project }) => project.id === projectId)
  const isLast =
    to === 'done' &&
    own?.project.finishedOn === null &&
    own.issues.every((one) => one.id === id || currentStatus(one) === 'done')
  /** The team board leaves out what can wait for its project. */
  const isGone =
    to === 'todo' && own !== undefined && projectState(own.project, today) === 'not-started'
  const save = async (status: Status, assigneeId: string | null): Promise<void> => {
    // First, because a tracker can refuse it, and then the issue stays where it is.
    if (isTaken) {
      await tracker.updateIssue(id, { assigneeId })
    }
    await tracker.moveIssue(id, status)
  }
  const link = (() => {
    if (own && (isLast || isGone)) {
      return { text: 'Open project', href: projectHref(own.project.id) }
    }
    if (to === 'blocked') {
      return { text: 'Say why', href: issueHref(id), field: 'comment' }
    }
    if (isTaken) {
      return { text: `Open ${taker.name}’s board`, href: taker.href }
    }
    return issue.assigneeId === null && (to === 'in-progress' || to === 'in-review')
      ? { text: 'Say who', href: issueHref(id), field: 'assignee' }
      : undefined
  })()
  const where = `${STATUS_LABELS[to]}${isTaken ? `, for ${taker.name}` : ''}`
  const expected = (
    ...changes: Status[]
  ): { id: string; statusChanges: { on: Day; to: Status }[] } => ({
    id,
    statusChanges: [...statusChanges, ...changes.map((one) => ({ on: today, to: one }))],
  })
  const notice: Notice = {
    text: isLast
      ? `“${title}” is done, the last issue of “${own.project.title}”. Do customers have it?`
      : `Moved “${title}” to ${where}.${isGone ? ` ${NOT_STARTED}` : ''}`,
    undo: async () =>
      run(async () => save(from, null), {
        expected: { ...expected(to, from), assigneeId: issue.assigneeId },
      }),
    ...(link && { link }),
  }
  await run(async () => save(to, taker?.id ?? null), {
    notice,
    expected: { ...expected(to), ...(isTaken && { assigneeId: taker.id }) },
  })
}

type PeriodChange = { before: Period; after: Period }

const PERIOD_FIELDS = ['name', 'startOn', 'endOn', 'turns'] as const

const savePeriods = async (
  { planStore }: Workspace,
  changes: readonly PeriodChange[],
): Promise<void> => {
  for (const { before, after } of changes) {
    const fields: Partial<PeriodFields> = Object.fromEntries(
      PERIOD_FIELDS.filter(
        (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]),
      ).map((field) => [field, after[field]]),
    )
    if (Object.keys(fields).length > 0) {
      await planStore.updatePeriod(before.id, fields)
    }
  }
}

const turnsWithPeople = ({ turns }: Period): number =>
  turns.filter(({ personIds }) => personIds.length > 0).length

/** Saves periods, and what comes with them. `text` says what changed, if that needs saying. */
const saveWithTurns = async (
  workspace: Workspace,
  periods: readonly PeriodChange[],
  text: string,
  save: (isUndo: boolean) => Promise<void>,
): Promise<Outcome> => {
  const { run, today } = workspace
  const changes = periods.map(({ before, after }) => {
    const turns = turnsToKeep(before, after, today)
    const isLess = turnsWithPeople({ ...after, turns }) < turnsWithPeople(before)
    const isSame = JSON.stringify(turns) === JSON.stringify(before.turns)
    return { before, after: { ...after, turns: isSame ? before.turns : turns }, isLess }
  })
  const fewer = changes.filter(({ isLess }) => isLess)
  /** With the same start and the same rotation, only the turns after the new end go. */
  const cut = fewer.find(
    ({ before, after }) => before.startOn === after.startOn && before.team === after.team,
  )
  const cleared = listOf(fewer.filter((one) => one !== cut).map(({ before }) => before.name))
  const texts = [
    text,
    cut
      ? `Support turns in ${cut.after.name} after ${formatDay(cut.after.endOn, today)} are removed.`
      : '',
    cleared === '' ? '' : `Support turns in ${cleared} that had not started are cleared.`,
  ]
    .filter((one) => one !== '')
    .join(' ')
  return run(
    async () => {
      await save(false)
      await savePeriods(workspace, changes)
    },
    {
      notice:
        texts !== ''
          ? {
              text: texts,
              undo: async () =>
                run(async () => {
                  await save(true)
                  await savePeriods(
                    workspace,
                    changes.map(({ before, after }) => ({ before: after, after: before })),
                  )
                }),
            }
          : undefined,
    },
  )
}

/** The first period that nobody has used yet, with these settings of the team and this last change. */
const firstUnused = (
  { periods, isUsed, today }: Workspace,
  team: Team,
  changed?: Period,
): PeriodFields | undefined => {
  const used = periods.filter(
    (one) => one.teamId === team.id && one.id !== changed?.id && isUsed(one),
  )
  return allPeriods([team], changed ? [...used, changed] : used, today).unused[0]
}

type PeriodDates = Partial<Omit<PeriodFields, 'turns'>>
type NewDates = {
  fields: PeriodDates
  /** The period right after it. */
  next: Period | undefined
}

/** Whether the next period follows this one from day to day, or would overlap with it. */
const isNextMoved = ({ isUsed }: Workspace, before: Period, after: Period, next: Period): boolean =>
  isUsed(next) &&
  after.endOn !== before.endOn &&
  (next.startOn === addDays(before.endOn, 1) || next.startOn <= after.endOn)

/**
 * The period after this one, once this one has changed. `length` is for the ones that nobody has used
 * yet. `undefined` when it stays as it is.
 */
export const followingPeriod = (
  workspace: Workspace,
  period: Period,
  { fields, next }: NewDates,
  length: PeriodLength,
): PeriodFields | undefined => {
  const after = { ...period, ...fields }
  if (!next || !workspace.isUsed(next)) {
    return firstUnused(workspace, { ...period.team, periodLength: length }, after)
  }
  return isNextMoved(workspace, period, after, next)
    ? { ...next, startOn: addDays(after.endOn, 1) }
    : undefined
}

/**
 * Changes a period. The one right after it starts later or earlier, so that no day is in both. With
 * a `length`, the periods that nobody has used yet get that one.
 */
export const changePeriod = async (
  workspace: Workspace,
  period: Period,
  { fields, next }: NewDates,
  length: PeriodLength | null = null,
): Promise<Outcome> => {
  const { planStore, today } = workspace
  const { id: teamId, periodLength } = period.team
  const after = { ...period, ...fields }
  const isMoved = next !== undefined && isNextMoved(workspace, period, after, next)
  const following = followingPeriod(workspace, period, { fields, next }, length ?? periodLength)
  const { name, startOn, endOn } = after
  const day = (date: string): string => formatDay(date, today)
  const text = [
    startOn !== period.startOn && endOn !== period.endOn
      ? `${name} is now ${spanText({ from: startOn, to: endOn }, today)}.`
      : startOn !== period.startOn
        ? `${name} now starts ${day(startOn)}.`
        : endOn !== period.endOn && `${name} now ends ${day(endOn)}.`,
    (endOn !== period.endOn || length !== null) &&
      following &&
      `${following.name} is now ${spanText({ from: following.startOn, to: following.endOn }, today)}.`,
    length !== null && `New periods are ${lengthText(length)} long.`,
  ]
    .filter((one) => typeof one === 'string')
    .join(' ')
  return saveWithTurns(
    workspace,
    [
      { before: period, after },
      ...(isMoved ? [{ before: next, after: { ...next, startOn: addDays(endOn, 1) } }] : []),
    ],
    text,
    async (isUndo) => {
      if (length === null) {
        return
      }
      await planStore.updateTeam(teamId, { periodLength: isUndo ? periodLength : length })
    },
  )
}

/** Changes how the support rotation works. */
export const changeRotation = async (
  workspace: Workspace,
  team: Team,
  fields: Partial<Pick<TeamFields, 'supportPeople' | 'supportWeeks'>>,
): Promise<Outcome> => {
  const { periods, planStore, today } = workspace
  const { supportPeople, supportWeeks } = team
  return saveWithTurns(
    workspace,
    periods
      .filter(({ teamId, endOn }) => teamId === team.id && endOn >= today)
      .map((before) => ({ before, after: { ...before, team: { ...team, ...fields } } })),
    '',
    async (isUndo) =>
      planStore.updateTeam(team.id, isUndo ? { supportPeople, supportWeeks } : fields),
  )
}
