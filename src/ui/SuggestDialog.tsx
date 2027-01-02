import { type ReactElement, type ReactNode, useEffect, useMemo, useState } from 'react'
import { type Day, earliest, formatDay } from '../core/day.ts'
import type { Period, PlannedProject, Turn } from '../core/model.ts'
import { projectState } from '../core/planning.ts'
import {
  type Choice,
  choiceOf,
  type Conflict,
  isSameChoice,
  type Placement,
  setByPerson,
  suggestSchedule,
  type Unplaced,
} from '../core/schedule.ts'
import { turnsIn, type TurnSuggestion } from '../core/support.ts'
import { dayAfter } from '../core/waiting.ts'
import { staffText } from './ByPriority.tsx'
import {
  Dialog,
  endDayText,
  hiddenFor,
  hiddenIn,
  hiddenNow,
  HiddenProjects,
  hiddenText,
  listOf,
  overloadText,
  ownerText,
  pauseText,
  planText,
  plural,
  sentence,
  shortText,
  spanText,
  waitText,
} from './parts.tsx'
import { canRelease, isDurationMissing, moveToPeriod, released, saveChoice } from './planChanges.ts'
import { elementWithId, focusNext, leaveSuggestion, projectHref } from './route.ts'
import { awayText, OnlyOne, turnField } from './SupportTurns.tsx'
import type { Outcome, Workspace } from './useWorkspace.ts'

const whoText = (
  { who, personIds, suggested, planned }: Placement,
  workspace: Workspace,
): string => {
  const names = listOf(personIds.map((id) => workspace.nameOf(id)))
  const hidden = Math.max(0, ...personIds.map((id) => hiddenFor(id, workspace)))
  if (who === 'owner') {
    return `${names} owns it${hidden > 0 ? `, but ${hiddenText(hidden)}` : ''}.`
  }
  if (who === 'first') {
    if (hidden > 0) {
      return `${names} may have room, but ${hiddenText(hidden)}.`
    }
    const team = planned.period?.team.members ?? []
    // The others can be free sooner, but nobody can tell.
    if (team.some(({ personId }) => hiddenFor(personId, workspace) > 0)) {
      return `${names} has room, and no hidden projects.`
    }
    return suggested.dueOn === null || team.length === 1
      ? `${names} has room.`
      : `${names} has room, and nobody can finish it sooner.`
  }
  return `${names} ${personIds.length === 1 ? 'is' : 'are'} already on it.`
}

const whenText = (
  { suggested, startOn, isRightAway, after, waits, shortWeeks, missingDays }: Placement,
  isAhead: boolean,
): string => {
  if (suggested.startOn === null) {
    return suggested.dueOn === null
      ? shortWeeks > 0
        ? `They have room, but the dates you set leave ${plural(shortWeeks, 'week')} less than it needs.`
        : 'They have room between the dates you set.'
      : 'The end follows from the start you set.'
  }
  if (suggested.dueOn === null) {
    if (missingDays === 0) {
      return 'It starts in time for the end you set.'
    }
    return shortWeeks > 0
      ? `This is the first day with room, but it leaves ${plural(shortWeeks, 'week')} less than it needs before the end you set.`
      : `This is the first day with room, but the end you set takes ${plural(missingDays, 'day')} off the buffer.`
  }
  if (waits && waits.end !== null && startOn === dayAfter(waits.end)) {
    return `It starts right after “${waits.planned.project.title}”, which blocks it.`
  }
  if (isRightAway) {
    return isAhead ? 'It can start when the period does.' : 'It can start right away.'
  }
  return after
    ? `This is the first day with room, after “${after.project.title}”.`
    : 'This is the first day with room.'
}

/** For a project that starts even later than what it waits for asks for, or whose end is set. */
const waitsText = ({ waits, startOn, suggested }: Placement, today: Day): string => {
  if (!waits || waits.end === null) {
    return ''
  }
  const isObvious = startOn === dayAfter(waits.end) && suggested.dueOn !== null
  return isObvious
    ? ''
    : `“${waits.planned.project.title}” blocks it until ${endDayText(waits.end, waits.isAtBest, today)}.`
}

const firstText = ({ goesFirstFor }: Placement): string =>
  goesFirstFor === null
    ? ''
    : `It goes ahead of its priority, because it blocks “${goesFirstFor.project.title}”.`

const overText = ({ suggested, dueOn }: Placement, { name, endOn }: Period): string => {
  if (dueOn === null || dueOn <= endOn) {
    return ''
  }
  return suggested.startOn !== null && suggested.dueOn !== null
    ? `With its buffer, it is longer than a whole period, so it goes on after ${name}.`
    : `It ends after ${name}.`
}

const supportText = (
  support: Unplaced['support'],
  { nameOf, today }: Pick<Workspace, 'nameOf' | 'today'>,
): string =>
  [...new Set(support.map(({ personId }) => personId))]
    .flatMap((personId) =>
      [false, true].map((isNew) => {
        const turns = support.filter((one) => one.personId === personId && one.isNew === isNew)
        if (turns.length === 0) {
          return ''
        }
        const who = isNew
          ? `This schedule puts ${nameOf(personId)} on support`
          : `${nameOf(personId)} is on support`
        return ` ${who} ${listOf(turns.map(({ turn }) => spanText(turn, today)))}, which takes the place of one project.`
      }),
    )
    .join('')

type ProjectLinkProps = {
  planned: PlannedProject
  /** What has to change on its page, so the link goes there. */
  field?: 'end' | 'duration' | 'people' | undefined
}

const ProjectLink = ({ planned, field }: ProjectLinkProps): ReactElement => (
  <a
    href={projectHref(planned.project.id)}
    onClick={({ metaKey, ctrlKey, shiftKey }) => {
      // It opens in another tab or window, so nobody leaves this one.
      if (metaKey || ctrlKey || shiftKey) {
        return
      }
      leaveSuggestion()
      focusNext(field)
    }}
  >
    {planned.project.title}
  </a>
)

const unplacedText = (
  { planned, reason, waits, who, keeps, support, off, besides, causes, hasRoomHigher }: Unplaced,
  { name, startOn, endOn }: Period,
  { nameOf, today }: Workspace,
): ReactNode => {
  const { project, plan } = planned
  if (reason === 'no-duration') {
    return 'Say how many weeks it takes first.'
  }
  if (reason === 'no-team') {
    return 'Nobody is on the team yet.'
  }
  if (reason === 'waits' && waits) {
    const { isCircle, end, isAtBest, planned: first } = waits
    const isEndless = !isCircle && end === null
    const by = earliest(keeps.dueOn ?? endOn, endOn)
    const left =
      end === null || end < by
        ? `After that, it does not fit by ${formatDay(by, today)}. Make it smaller, or leave it for later.`
        : `That leaves no time ${by === keeps.dueOn ? `before ${formatDay(by, today)}, the end you set` : `in ${name}`}.`
    return (
      <>
        “
        <ProjectLink planned={first} field={isEndless ? 'end' : undefined} />”{' '}
        {isCircle && 'blocks it, and it blocks that one too. One of them has to go first.'}
        {isEndless && 'blocks it, and has no end date yet.'}
        {end !== null && `blocks it until ${endDayText(end, isAtBest, today)}. ${left}`}
      </>
    )
  }
  const duration = plan.durationWeeks === null ? 'it' : plural(plan.durationWeeks, 'week')
  if (reason === 'too-long') {
    return `${duration} plus the buffer is longer than ${startOn <= today ? `what is left of ${name} from the next working day` : name}. Make it smaller, or leave it for later.`
  }
  const tried = {
    set: `${listOf(keeps.personIds.map((id) => nameOf(id)))} ${keeps.personIds.length === 1 ? 'has' : 'have'} no room`,
    owner: `${nameOf(project.ownerId ?? '')} owns it and has no room`,
    first: 'Nobody has room',
  }[who]
  const away = [...new Set(off.map(({ personId }) => personId))].map((personId) => {
    const spans = off.filter((one) => one.personId === personId)
    return ` ${nameOf(personId)} is off ${listOf(spans.map(({ span }) => spanText(span, today)))}.`
  })
  // With a whole team, who is away when would be a long list.
  const team = { support: 'the support turns', off: 'the time off' }
  const without =
    who === 'first' && causes.length > 0
      ? ` It would fit without ${listOf(causes.map((cause) => team[cause]))}.`
      : ''
  const people = [...new Set(besides.flatMap((one) => one.plan.personIds))].filter((personId) =>
    who === 'set' ? keeps.personIds.includes(personId) : personId === project.ownerId,
  )
  const filled =
    besides.length === 0
      ? ''
      : ` In that time, ${listOf(people.map((id) => nameOf(id)))} ${people.length === 1 ? 'has' : 'have'} ${listOf(besides.map((one) => `“${one.project.title}”`))}.`
  const held =
    !waits || waits.end === null
      ? ''
      : ` “${waits.planned.project.title}” blocks it until ${endDayText(waits.end, waits.isAtBest, today)}.`
  const why = [held, filled, ...away, supportText(support, { nameOf, today }), without].join('')
  const orTurn = support.length === 0 ? '' : 'give a support turn to someone else, '
  if (keeps.startOn !== null) {
    return `${tried} from ${formatDay(keeps.startOn, today)}, the start you set.${why} ${sentence(`${orTurn}clear that date, ${who === 'first' ? '' : 'put someone else on the project, '}or leave it for later.`)}`
  }
  const change = [
    hasRoomHigher ? 'Put it higher in the list, ' : '',
    keeps.dueOn === null ? '' : 'change that date, ',
    orTurn,
  ].join('')
  return `${tried} for ${duration} plus the buffer by ${formatDay(keeps.dueOn ?? endOn, today)}.${why} ${sentence(`${change}${who === 'first' ? '' : 'put someone else on the project, '}make it smaller, or leave it for later.`)}`
}

/** Who is on a turn of this period now. */
const personIdsOn = (turn: Turn, period: Period): string[] =>
  turnsIn(period).find(({ from }) => from === turn.from)?.personIds ?? []

/** The field of a turn that the tool fills is empty, or still has someone who left the team. */
const newTurnField = (turn: Turn, period: Period): string =>
  turnField(
    turn,
    personIdsOn(turn, period).find((id) =>
      period.team.members.every(({ personId }) => personId !== id),
    ) ?? '',
  )

/** Who goes on with a project that support takes someone from. */
const othersText = (
  { plan, period }: PlannedProject,
  personId: string,
  nameOf: Workspace['nameOf'],
): string => {
  const others = (period?.team.members ?? []).filter(
    (one) => one.personId !== personId && plan.personIds.includes(one.personId),
  )
  return others.length === 0
    ? 'Nobody else on it is still on the team.'
    : `Only for ${nameOf(personId)}. It goes on with ${listOf(others.map((one) => nameOf(one.personId)))}.`
}

/** One for each turn of this period, to choose someone else for it. */
const TurnButtons = ({
  support,
  period,
  today,
  onGoToTurn,
}: {
  support: Unplaced['support']
  period: Period
  today: Day
  onGoToTurn: (field: string) => void
}): ReactElement[] => {
  /** By the name of the field. Two people can need the same one. */
  const fields = new Map<string, Turn>()
  for (const { personId, turn, isNew } of support) {
    if (!isNew && !personIdsOn(turn, period).includes(personId)) {
      continue
    }
    fields.set(isNew ? newTurnField(turn, period) : turnField(turn, personId), turn)
  }
  return [...fields].map(([field, turn]) => (
    <button
      key={field}
      type="button"
      onClick={() => {
        onGoToTurn(field)
      }}
    >
      Choose who is on support {spanText(turn, today)}
    </button>
  ))
}

/** What the tool chose before, and takes back because the project has no place anymore. */
const goneText = (now: Choice, keeps: Choice): string => {
  const dates = (['startOn', 'dueOn'] as const).filter(
    (field) => now[field] !== keeps[field],
  ).length
  const people = now.personIds.join(',') === keeps.personIds.join(',') ? 0 : 1
  const gone = [
    ...(dates > 0 ? [dates === 1 ? 'date' : 'dates'] : []),
    ...(people > 0 ? ['person'] : []),
  ]
  return `Its suggested ${listOf(gone)} ${dates + people === 1 ? 'goes' : 'go'} away.`
}

/** What speaks against giving someone a turn. */
const passedOverText = (
  { personId, reason, projects }: TurnSuggestion['passedOver'][number],
  turn: Turn,
  workspace: Workspace,
): string => {
  const name = workspace.nameOf(personId)
  const titles = listOf(projects.map(({ project }) => `“${project.title}”`))
  if (reason === 'full') {
    return projects.length > 0
      ? `With ${name}, ${titles} would pause.`
      : `${name} has no room for it next to their projects.`
  }
  return {
    off: `${name} ${awayText(personId, turn, workspace)}.`,
    'other-team': `${name} is on support for another team then.`,
    project: `With ${name}, ${titles} would not be finished in time.`,
    turns: `${name} has more turns.`,
    'next-to': `${name} would have turns in a row too.`,
  }[reason]
}

const TurnItem = ({
  suggestion: { turn, before, missing },
  workspace,
}: {
  suggestion: TurnSuggestion
  workspace: Workspace
}): ReactElement => {
  const { nameOf, today } = workspace
  return (
    <li>
      <b>
        {turn.personIds.length === 0 ? 'Nobody' : listOf(turn.personIds.map((id) => nameOf(id)))}
      </b>
      <span>{spanText(turn, today)}</span>
      {before.length > 0 && before.join(',') !== turn.personIds.join(',') && (
        <span className="was">Was {listOf(before.map((id) => nameOf(id)))}</span>
      )}
      {turn.personIds
        .map((personId) => ({ personId, text: awayText(personId, turn, workspace) }))
        .filter(({ text }) => text !== '')
        .map(({ personId, text }) => (
          <small key={personId}>
            {nameOf(personId)} {text}.
          </small>
        ))}
      {missing > 0 && (
        <small className="warning">
          {turn.personIds.length === 0
            ? 'Nobody in the rotation is free for it.'
            : `${missing} more needed, and nobody else can.`}
        </small>
      )}
    </li>
  )
}

const ProjectItem = ({
  children,
  ...link
}: ProjectLinkProps & { children: ReactNode }): ReactElement => (
  <li>
    <ProjectLink {...link} />
    {children}
  </li>
)

/** "Ana Souza, Mar 2 to Mar 13", or the part of it that is there. */
const choiceText = (choice: Choice, { nameOf, today }: Workspace): string => {
  return [listOf(choice.personIds.map((id) => nameOf(id))), planText(choice, today)]
    .filter((one) => one !== '')
    .join(', ')
}

/** The button of a project that says who chooses for it: the tool or a person. */
const choiceId = (projectId: string): string => `choice ${projectId}`

const isIn = (list: readonly { planned: PlannedProject }[], { project }: PlannedProject): boolean =>
  list.some(({ planned }) => planned.project.id === project.id)

/** A project that the tool may choose for, although someone set `choice` by hand. */
export type Freed = { projectId: string; choice: Choice }

/** What the tool would change, and why. Nothing is saved until the person accepts it. */
export const SuggestDialog = ({
  workspace,
  period,
  next,
  freed,
  onFree,
  onGoToTurn,
  onClose,
}: {
  workspace: Workspace
  period: Period
  /** Where a project that does not fit can go. */
  next: Period | undefined
  /** Kept outside, for the way back from a project or a support turn. */
  freed: readonly Freed[]
  onFree: (freed: readonly Freed[]) => void
  onGoToTurn: (field: string) => void
  onClose: () => void
}): ReactElement => {
  const { nameOf, planStore, run, today } = workspace
  /** Set by hand, but the tool may choose for them. Not once someone sets something else. */
  const freedIds = useMemo(
    () =>
      workspace.projects
        .filter((one) =>
          freed.some(
            ({ projectId, choice }) =>
              projectId === one.project.id && isSameChoice(choice, choiceOf(one)),
          ),
        )
        .map(({ project }) => project.id),
    [freed, workspace.projects],
  )
  // The project moves to another section, so this goes there with the person who asked for it.
  const [lastId, setLastId] = useState<string | null>(null)
  useEffect(() => {
    if (lastId === null) {
      return
    }
    const button = elementWithId(choiceId(lastId))
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'center' })
    // Only after that click, not after every change that is saved.
  }, [freed, lastId])
  const setFreed = ({ project: { id } }: PlannedProject, isFree: boolean): void => {
    setLastId(id)
    const others = freed.filter(({ projectId }) => projectId !== id)
    const now = workspace.projects.find(({ project }) => project.id === id)
    onFree(isFree && now ? [...others, { projectId: id, choice: choiceOf(now) }] : others)
  }
  /** Not when it waits for one of this period that only needs an end date. */
  const canGoNext = ({ reason, waits }: Unplaced): boolean => {
    if (reason !== 'waits') {
      return ['too-long', 'no-room'].includes(reason)
    }
    if (!waits || waits.isCircle) {
      return false
    }
    const { project, period: other } = waits.planned
    const isLater = other !== null && other.startOn > period.endOn
    return (
      waits.end !== null || isLater || unplaced.some((one) => one.planned.project.id === project.id)
    )
  }
  const isFreed = ({ project }: PlannedProject): boolean => freedIds.includes(project.id)
  /** As it is now, before anyone accepts this schedule. */
  const nowOf = (planned: PlannedProject): PlannedProject =>
    workspace.projects.find(({ project }) => project.id === planned.project.id) ?? planned
  // This takes a while for a large team.
  const schedule = useMemo(
    () =>
      suggestSchedule(
        period,
        {
          ...workspace,
          projects: workspace.projects.map((one) =>
            freedIds.includes(one.project.id) ? released(one) : one,
          ),
        },
        hiddenNow(workspace).flatMap(({ personIds }) => personIds),
      ),
    [period, workspace, freedIds],
  )
  const { turns, turnsOff, placed, unplaced, ending, late, pausing, leaving, left, ...rest } =
    schedule
  const { conflicts } = rest
  /** The others are placed by this schedule, or have an end date to check first. */
  const undecided = conflicts.filter(
    ({ planned }) => !isIn(placed, planned) && !isIn(unplaced, planned) && !isIn(late, planned),
  )
  /** Started work, but the plan does not know whose. */
  const unowned = workspace.projects.filter(
    ({ project, plan }) =>
      plan.periodId === period.id &&
      plan.personIds.length === 0 &&
      projectState(project, today) === 'active',
  )
  /** Started work without anything that says when it ends. It keeps its people busy for the whole period. */
  const endless = workspace.projects.filter(
    (one) =>
      one.plan.periodId === period.id &&
      isDurationMissing(one) &&
      projectState(one.project, today) === 'active',
  )
  /** Support takes the room of a project, so what can be done about that comes with it. */
  const isSupportInTheWay = unplaced.some(({ causes }) => causes.includes('support'))
  const onlyOne = <OnlyOne period={period} nameOf={nameOf} onLeave={leaveSuggestion} />
  const kept = rest.kept.filter((one) => !isIn(undecided, one))
  const conflictText = ({
    shortage,
    overloads,
    wait,
  }: Pick<Conflict, 'shortage' | 'overloads' | 'wait'>): string => {
    return [
      ...(shortage ? [shortText(shortage)] : []),
      ...overloads.map((one) => `${nameOf(one.personId)} has ${overloadText(one, today)}`),
      ...(wait ? [sentence(waitText(wait, today))] : []),
    ]
      .map((text) => `${text}.`)
      .join(' ')
  }
  /** For a project that is listed for another reason. */
  const conflictNote = (planned: PlannedProject): false | ReactElement => {
    const conflict = conflicts.find((one) => one.planned.project.id === planned.project.id)
    return (
      conflict !== undefined &&
      (conflict.overloads.length > 0 || conflict.wait !== null) && (
        <small className="warning">{conflictText({ ...conflict, shortage: null })}</small>
      )
    )
  }
  const onTurns = [...new Set(turns.flatMap(({ turn }) => turn.personIds))].map((id) => nameOf(id))
  const awayDuring = (personId: string, turn: Turn): string => {
    const text = awayText(personId, turn, workspace)
    return text === '' ? '' : `, who ${text}`
  }
  const inARow = turns.flatMap((suggestion) =>
    suggestion.again.map((one) => ({ ...one, count: one.inARow, suggestion })),
  )
  const newTurns = turns.filter(({ turn, before }) => turn.personIds.join(',') !== before.join(','))
  const projectChanges = [
    ...placed.map((one) => ({ now: nowOf(one.planned), to: one, suggested: one.suggested })),
    ...unplaced
      .filter(({ planned, isChanged }) => isChanged || isFreed(planned))
      .map(({ planned, keeps }) => ({ now: nowOf(planned), to: keeps, suggested: null })),
    ...ending.map(({ planned, dueOn }) => ({
      now: planned,
      to: { ...choiceOf(planned), dueOn },
      suggested: { startOn: null, personId: null, ...planned.plan.suggested, dueOn },
    })),
  ]
  const hasChanges = newTurns.length + projectChanges.length > 0
  /** Everything it lists without a change of its own. What does not fit has its own reasons. */
  const hasQuestions =
    [unowned, endless, late, undecided, turnsOff, left, unplaced].some((list) => list.length > 0) ||
    turns.some(({ missing }) => missing > 0)

  const accept = async (): Promise<Outcome> =>
    run(
      async () => {
        for (const { turn } of newTurns) {
          await planStore.saveTurn(period.id, turn)
        }
        for (const { now, to, suggested } of projectChanges) {
          await saveChoice(workspace, now, {
            from: choiceOf(now),
            to,
            suggested,
          })
        }
      },
      {
        notice: {
          text: `The schedule for ${period.name} is in place.`,
          stays: true,
          undo: async () =>
            run(async () => {
              for (const { turn, before } of newTurns) {
                await planStore.saveTurn(period.id, { ...turn, personIds: before })
              }
              for (const { now, to } of projectChanges) {
                await saveChoice(workspace, now, {
                  from: to,
                  to: choiceOf(now),
                  suggested: now.plan.suggested,
                })
              }
            }),
        },
      },
    )

  const keepButton = (planned: PlannedProject): false | ReactElement =>
    isFreed(planned) && (
      <button
        type="button"
        id={choiceId(planned.project.id)}
        aria-label={`Keep what you set: ${planned.project.title}`}
        onClick={() => {
          setFreed(planned, false)
        }}
      >
        Keep what you set
      </button>
    )

  const freeButton = (planned: PlannedProject): false | ReactElement =>
    !isFreed(planned) &&
    isIn([...rest.kept.map((one) => ({ planned: one })), ...placed, ...unplaced], planned) &&
    canRelease(planned) && (
      <button
        type="button"
        id={choiceId(planned.project.id)}
        aria-label={`Let the tool plan this project: ${planned.project.title}`}
        onClick={() => {
          setFreed(planned, true)
        }}
      >
        Let the tool plan this project
      </button>
    )

  return (
    <Dialog title="Suggested schedule" onClose={onClose}>
      <p>
        {hasChanges
          ? 'Nothing changes until you use this schedule.'
          : hasQuestions
            ? 'The tool has nothing to change by itself, but this needs a decision from you.'
            : 'There is nothing to change.'}{' '}
        Started work keeps the dates and people it has, and so does everything you set yourself
        {freedIds.length > 0 && ', except where you let the tool plan'}.
      </p>
      <HiddenProjects plans={hiddenIn(workspace, [period])} workspace={workspace} />
      {unowned.length > 0 && (
        <section>
          <h3>First, say who works on these</h3>
          <p>
            They have started, but nobody is on them. Their people look free, so this schedule can
            give them other work.
          </p>
          <ul className="changes">
            {unowned.map((planned) => (
              <ProjectItem key={planned.project.id} planned={planned} field="people">
                <span>{ownerText(planned.project, nameOf)}</span>
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {endless.length > 0 && (
        <section>
          <h3>{unowned.length > 0 ? 'Then' : 'First'}, say how long these take</h3>
          <p>
            They have started, but have no duration, so this schedule cannot give them an end date.
            {endless.some(({ plan }) => plan.personIds.length > 0) &&
              ` It keeps their people busy with them until ${formatDay(period.endOn, today)}.`}
          </p>
          <ul className="changes">
            {endless.map((planned) => (
              <ProjectItem key={planned.project.id} planned={planned} field="duration">
                <span>{staffText(planned, nameOf)}</span>
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {late.length > 0 && (
        <section>
          <h3>{unowned.length + endless.length > 0 ? 'Then' : 'First'}, check these end dates</h3>
          <p>
            Their people look free too early, so new work can start before they have time for it.
          </p>
          <ul className="changes">
            {late.map(({ planned, end, expected }) => (
              <ProjectItem key={planned.project.id} planned={planned} field="end">
                <small>
                  {expected === null && planned.project.dueOn === null
                    ? `It has no end date, and its duration and the buffer were over on ${formatDay(end, today)}.`
                    : expected === null
                      ? `It should have been finished by ${formatDay(end, today)}.`
                      : planned.project.dueOn === null
                        ? `It has no end date. Its duration and the buffer are over on ${formatDay(end, today)}, but it needs until ${formatDay(expected, today)} at best.`
                        : `It ends on ${formatDay(end, today)}, but it needs until ${formatDay(expected, today)} at best.`}
                </small>
                {conflictNote(planned)}
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {undecided.length > 0 && (
        <section>
          <h3>These do not work out</h3>
          <p>What they have stays, because the work has started or someone set it by hand.</p>
          <ul className="changes">
            {undecided.map((one) => (
              <ProjectItem key={one.planned.project.id} planned={one.planned}>
                <span>{choiceText(choiceOf(one.planned), workspace)}</span>
                <small className="warning">
                  {conflictText(one)}
                  {supportText(one.support, workspace)}
                </small>
                <TurnButtons {...{ support: one.support, period, today, onGoToTurn }} />
                {freeButton(one.planned)}
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {turnsOff.length + inARow.length > 0 && (
        <section>
          <h3>Support turns to check</h3>
          <p>Open one to choose someone else.</p>
          <ul className="changes">
            {turnsOff.map(({ personId, turn }) => (
              <li key={`${personId} ${turn.from}`}>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    onGoToTurn(turnField(turn, personId))
                  }}
                >
                  {nameOf(personId)}, {spanText(turn, today)}
                </button>
                <small>
                  {nameOf(personId)} {awayText(personId, turn, workspace)}.
                </small>
              </li>
            ))}
            {inARow.map(({ personId, count, suggestion }) => (
              <li key={`again ${personId} ${suggestion.turn.from}`}>
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    onGoToTurn(newTurnField(suggestion.turn, period))
                  }}
                >
                  {nameOf(personId)}, {spanText(suggestion.turn, today)}
                </button>
                <small>
                  This makes {count} turns in a row for {nameOf(personId)}
                  {awayDuring(personId, suggestion.turn)}. Why nobody else:
                </small>
                <ul className="reasons">
                  {suggestion.passedOver.map((one) => (
                    <li key={one.personId}>{passedOverText(one, suggestion.turn, workspace)}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>
      )}
      {pausing.length + leaving.length > 0 && (
        <section>
          <h3>Started work that pauses</h3>
          <p>Someone on support has room for one fewer project, so their lowest one waits.</p>
          <ul className="changes">
            {pausing.map(({ planned, spans, late: delay, support }) => (
              <ProjectItem key={planned.project.id} planned={planned}>
                <span>
                  {listOf(planned.plan.personIds.map((id) => nameOf(id)))},{' '}
                  {listOf(spans.map((span) => spanText(span, today)))}
                </span>
                {delay && (
                  <small className="warning">
                    This makes it late: it ends on {formatDay(delay.end, today)}, but would need
                    until {formatDay(delay.expected, today)} at best.
                  </small>
                )}
                <TurnButtons {...{ support, period, today, onGoToTurn }} />
              </ProjectItem>
            ))}
            {leaving.map(({ planned, personId, spans, support }) => (
              <ProjectItem key={`${planned.project.id} ${personId}`} planned={planned}>
                <span>
                  {nameOf(personId)}, {listOf(spans.map((span) => spanText(span, today)))}
                </span>
                <small>{othersText(planned, personId, nameOf)}</small>
                <TurnButtons {...{ support, period, today, onGoToTurn }} />
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {left.length > 0 && (
        <section>
          <h3>Choose someone else for these</h3>
          <p>The people on them are no longer on the team.</p>
          <ul className="changes">
            {left.map((planned) => (
              <ProjectItem key={planned.project.id} planned={planned}>
                <span>{listOf(planned.plan.personIds.map((id) => nameOf(id)))}</span>
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {ending.length > 0 && (
        <section>
          <h3>End dates for started work</h3>
          <p>They have none yet. These follow from the start, the duration, and the buffer.</p>
          <ul className="changes">
            {ending.map(({ planned, dueOn }) => (
              <ProjectItem key={planned.project.id} planned={planned}>
                <span>Ends {formatDay(dueOn, today)}</span>
                {dueOn > period.endOn && <small>It ends after {period.name}.</small>}
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {placed.length > 0 && (
        <section>
          <h3>Projects to plan</h3>
          <ul className="changes">
            {placed.map((one) => (
              <ProjectItem key={one.planned.project.id} planned={one.planned}>
                <span>{choiceText(one, workspace)}</span>
                {(one.planned.plan.suggested !== null || isFreed(one.planned)) &&
                  choiceText(choiceOf(nowOf(one.planned)), workspace) !== '' && (
                    <span className="was">
                      Was {choiceText(choiceOf(nowOf(one.planned)), workspace)}
                    </span>
                  )}
                <small>
                  {[
                    whoText(one, workspace),
                    whenText(one, period.startOn > today),
                    waitsText(one, today),
                    firstText(one),
                    pauseText(one.pausedDays, one.offDays),
                    sentence(supportText(one.support, workspace).trim()),
                    overText(one, period),
                  ]
                    .filter((text) => text !== '')
                    .join(' ')}
                </small>
                <TurnButtons {...{ support: one.support, period, today, onGoToTurn }} />
                {conflictNote(one.planned)}
                {keepButton(one.planned)}
                {freeButton(one.planned)}
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {unplaced.length > 0 && (
        <section>
          <h3>Not placed</h3>
          {isSupportInTheWay && onlyOne}
          <ul className="changes">
            {unplaced.map((one) => (
              <ProjectItem
                key={one.planned.project.id}
                planned={one.planned}
                field={one.reason === 'no-duration' ? 'duration' : undefined}
              >
                <small>
                  {unplacedText(one, period, workspace)}
                  {one.isChanged && ` ${goneText(choiceOf(one.planned), one.keeps)}`}
                  {isFreed(one.planned) &&
                    ` What you set for it goes away${one.planned.plan.firmOn === null ? '' : ', except the firm end'}.`}
                </small>
                <TurnButtons {...{ support: one.support, period, today, onGoToTurn }} />
                {keepButton(one.planned)}
                {(one.reason === 'no-room' ||
                  (one.waits !== null && one.waits.end !== null && one.keeps.dueOn !== null)) &&
                  freeButton(one.planned)}
                {next && canGoNext(one) && (
                  <button
                    type="button"
                    aria-label={`Move to ${next.name}: ${one.planned.project.title}`}
                    onClick={() => void moveToPeriod(workspace, nowOf(one.planned), next)}
                  >
                    Move to {next.name} now
                  </button>
                )}
              </ProjectItem>
            ))}
          </ul>
        </section>
      )}
      {turns.length > 0 && (
        <section>
          <h3>Support</h3>
          {!isSupportInTheWay && onlyOne}
          <details open={placed.length === 0 || turns.some(({ missing }) => missing > 0)}>
            <summary>
              {plural(turns.length, 'support turn')} to fill
              {onTurns.length > 0 && ` with ${listOf(onTurns)}`}
              {turns.length > 1 ? ', the first' : ''} from{' '}
              {formatDay(turns[0]?.turn.from ?? '', today)}
            </summary>
            <p>
              Of the people who are free for a turn, the one with the fewest turns goes first,
              unless a project would not fit then.
            </p>
            <ul className="changes">
              {turns.map((suggestion) => (
                <TurnItem
                  key={suggestion.turn.from}
                  suggestion={suggestion}
                  workspace={workspace}
                />
              ))}
            </ul>
          </details>
        </section>
      )}
      {kept.length > 0 && (
        <section>
          <h3>Set by hand</h3>
          <details open={kept.some(({ project }) => project.id === lastId)}>
            <summary>
              {plural(kept.length, 'project')}{' '}
              {kept.length === 1 ? 'stays the way it was set' : 'stay the way they were set'}
            </summary>
            <ul className="changes">
              {kept.map((planned) => (
                <ProjectItem key={planned.project.id} planned={planned}>
                  <span>{choiceText(setByPerson(planned), workspace)}</span>
                  {freeButton(planned)}
                </ProjectItem>
              ))}
            </ul>
          </details>
        </section>
      )}
      {hasChanges && (
        <div className="sticky">
          <button
            type="button"
            className="primary"
            onClick={() => {
              void accept().then((outcome) => {
                if (outcome === 'saved') {
                  onClose()
                }
              })
            }}
          >
            Use this schedule
          </button>
        </div>
      )}
    </Dialog>
  )
}
