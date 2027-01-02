import { type ReactElement, type ReactNode, useRef } from 'react'
import { daysWaiting, inLane } from '../core/board.ts'
import { daysOff, everyoneOff, plannedEnd, workdaysBetween, workdaysIn } from '../core/calendar.ts'
import {
  addDays,
  type Day,
  daysOf,
  earliest,
  formatDay,
  isWorkday,
  latest,
  nextWorkday,
  type Span,
} from '../core/day.ts'
import {
  currentStatus,
  type Period,
  type PlannedProject,
  type Status,
  STATUS_LABELS,
  type Suggested,
  type Team,
} from '../core/model.ts'
import {
  byPriority,
  cameFrom,
  earlierEnd,
  endMemory,
  moveDates,
  projectState,
} from '../core/planning.ts'
import {
  areAllDone,
  type Forecast,
  FORECAST_NEEDS,
  progressHistory,
  progressOn,
} from '../core/progress.ts'
import { datesFor, leftToOthers, setByPerson, withChoice } from '../core/schedule.ts'
import { healthOf, signalsFor } from '../core/signals.ts'
import {
  addedLately,
  busyUntil,
  endToFill,
  endToOffer,
  expectedFinish,
  findOverload,
  finishAsPlanned,
  finishOf,
  fullDuring,
  idleDays,
} from '../core/staffing.ts'
import { isInOneOf, supportOf, timeOffOf } from '../core/team.ts'
import { lastToEnd } from '../core/waiting.ts'
import type { PlanFields, ProjectFields } from '../ports.ts'
import { lateProjects } from './ByPerson.tsx'
import { ALL_DONE, deliveredText, pausedText, quietText } from './ByPriority.tsx'
import { PlanHistory } from './History.tsx'
import { NewIssueDialog } from './IssueDialog.tsx'
import { cardId } from './Lanes.tsx'
import {
  Arrow,
  BackToSuggestion,
  blockersText,
  Checkbox,
  DATE_LIMITS,
  DURATION_HINT,
  Field,
  finishText,
  hiddenFor,
  hiddenIn,
  HiddenProjects,
  hiddenText,
  Key,
  listOf,
  NobodyYet,
  NOT_BLANK,
  overloadText,
  OWNER_HINT,
  pauseText,
  periodLabel,
  PersonSelect,
  plural,
  progressText,
  readForm,
  SavedInput,
  sentence,
  Setting,
  Signals,
  spanText,
  teamFirst,
  waitingText,
} from './parts.tsx'
import {
  changePriority,
  endNeeded,
  isDurationMissing,
  moveToPeriod,
  sideEffects,
} from './planChanges.ts'
import { ProgressChart } from './ProgressChart.tsx'
import { Relations } from './Relations.tsx'
import { Removal } from './Removal.tsx'
import {
  goOnFromSuggestion,
  goTo,
  issueHref,
  issuesHref,
  planHref,
  projectHref,
  useHash,
  useIsFromSuggestion,
} from './route.ts'
import { Texts } from './Texts.tsx'
import { useDialog } from './useDialog.ts'
import type { Selection } from './useSelection.ts'
import type { Notice, Outcome, Workspace } from './useWorkspace.ts'

const WEEKS_LIMITS = { min: '0.5', max: '100', step: '0.5' }

const forecastText = (
  forecast: Forecast,
  /** At the planned pace, for as long as it has no pace of its own. */
  asPlanned: Day | null,
  { project, plan, period }: PlannedProject,
  { total, today }: { total: number; today: Day },
): { title: string; detail: string; next?: string } => {
  const next = `After ${FORECAST_NEEDS.days} days and ${FORECAST_NEEDS.finishedIssues} finished issues, its real pace counts.`
  switch (forecast.kind) {
    case 'too-early': {
      if (asPlanned !== null) {
        return {
          title: `Around ${formatDay(asPlanned, today)}`,
          detail:
            plan.durationWeeks === null
              ? 'At the pace that its dates ask for.'
              : `At the planned pace of ${plural(plan.durationWeeks, 'week')} plus the buffer.`,
        }
      }
      return {
        title: 'No forecast yet',
        detail:
          period === null
            ? 'It needs a period first.'
            : plan.durationWeeks === null && project.dueOn === null
              ? 'It needs a duration or an end date first.'
              : '',
        // It needs that many finished issues, and one that is not.
        ...(total > FORECAST_NEEDS.finishedIssues && { next }),
      }
    }
    case 'no-pace': {
      return { title: 'No finish in sight', detail: 'Nothing was finished since the start.' }
    }
    case 'range': {
      const title = sentence(finishText(forecast, today))
      if (forecast.latest === null) {
        return {
          title,
          detail: 'At the pace since the start. Nothing was finished in the last 14 days.',
        }
      }
      return {
        title,
        detail: 'At the pace since the start, and at the pace of the last 14 days.',
      }
    }
  }
}

/** By when someone could finish a project that has no start yet, or that they cannot. */
const timeText = (
  dates: ReturnType<typeof datesFor>,
  planned: PlannedProject,
  period: Period,
  today: Day,
): string => {
  // One that the tool chose moves along.
  const { dueOn } = setByPerson(planned)
  if (dueOn !== null) {
    const isEnough = dates?.missingDays === 0
    return `${isEnough ? 'Has' : 'No'} time for all of it by ${formatDay(dueOn, today)}`
  }
  if (dates === null) {
    return `No time for it in ${period.name}`
  }
  const end = `Could finish ${formatDay(dates.dueOn, today)}`
  return dates.dueOn > period.endOn ? `${end}, after ${period.name} ends` : end
}

/**
 * What someone who may work on it should know about a person, in the days of this project. First,
 * whether they have room for it.
 */
const roomFor = (
  personId: string,
  planned: PlannedProject,
  workspace: Workspace,
): { text: string; isUrgent: boolean }[] => {
  const { project, plan, period } = planned
  const { periods, today } = workspace
  if (period === null || project.finishedOn !== null) {
    return []
  }
  const from = latest(today, project.startOn ?? period.startOn)
  const to = latest(from, busyUntil(planned, workspace) ?? period.endOn)
  const during = (spans: readonly Span[], what: string): { text: string; isUrgent: boolean }[] =>
    spans
      .filter((span) => span.to >= from && span.from <= to)
      .map((span) => ({ text: `${what} ${spanText(span, today)}`, isUrgent: false }))
  // Without a start, room on some days says little: what counts is whether all of it fits.
  const isOpen =
    projectState(project, today) === 'not-started' &&
    project.startOn === null &&
    plan.durationWeeks !== null &&
    period.endOn > today
  const dates = isOpen ? datesFor(personId, planned, workspace) : null
  // On the days it found, a lower project of theirs waits for this one.
  const full = fullDuring(personId, planned, workspace).filter(
    (span) => dates === null || span.from > dates.dueOn || span.to < dates.startOn,
  )
  // What is left of today does not count.
  const left = { from: latest(from, addDays(today, 1)), to }
  const isOff = (day: Day): boolean => isInOneOf(timeOffOf(personId, periods), day)
  const isGone = workdaysBetween(left, () => false) > 0 && workdaysBetween(left, isOff) === 0
  const hidden = hiddenFor(personId, workspace)
  // What nobody sees can only add to it.
  const unseen = hidden > 0 ? [hiddenText(hidden)] : []
  const room = [
    ...unseen,
    ...(hidden === 0 && full.length === 0 ? ['Has room'] : []),
    ...full.map(({ isWithSupport, ...span }) => {
      const when =
        span.from === today ? `until ${formatDay(span.to, today)}` : spanText(span, today)
      return `Full ${when}${isWithSupport ? ', with support' : ''}`
    }),
  ]
  const isOn = plan.personIds.includes(personId)
  const open = planned.issues.filter(
    (issue) => issue.assigneeId === personId && currentStatus(issue) !== 'done',
  ).length
  const end = latest(from, plannedEnd(planned, workspace) ?? period.endOn)
  const last = lastToEnd(planned, workspace)
  // Then it is not about this person: nobody can start it in time.
  const isHeldUp =
    last !== null && (last.end === null || last.end >= (project.dueOn ?? period.endOn))
  const overload = isOn ? findOverload(personId, period, workspace, { from, to: end }) : null
  return [
    // Only a lack of time is certain with a hidden project.
    ...(isOpen && !isHeldUp && (hidden === 0 || dates?.missingDays !== 0)
      ? [{ text: timeText(dates, planned, period, today), isUrgent: false }]
      : []),
    ...(isOn || (hidden === 0 && full.length === 0 && (isGone || isOpen)) ? unseen : room).map(
      (text) => ({ text, isUrgent: false }),
    ),
    ...(overload ? [{ text: overloadText(overload, today), isUrgent: true }] : []),
    ...lateProjects(personId, period, workspace)
      .filter(({ id }) => id !== project.id)
      .map(({ text }) => ({ text, isUrgent: true })),
    ...during(supportOf(personId, periods), 'On support'),
    ...during(timeOffOf(personId, periods), 'Off'),
    ...(open === 0 ? [] : [{ text: `Has ${plural(open, 'open issue')} here`, isUrgent: false }]),
  ]
}

const People = ({
  planned,
  workspace,
}: {
  planned: PlannedProject
  workspace: Workspace
}): ReactElement => {
  const { project, plan, period } = planned
  const { nameOf, planStore, run } = workspace
  if (!period) {
    return (
      <section>
        <h2>Who works on it</h2>
        <p>Move it from the backlog to a period to choose people.</p>
      </section>
    )
  }
  const team = period.team.members.map((member) => member.personId)
  const others = plan.personIds.filter((personId) => !team.includes(personId))
  return (
    <section>
      <h2>Who works on it</h2>
      {team.length === 0 && <NobodyYet team={period.team} />}
      {project.finishedOn === null && (
        <HiddenProjects plans={hiddenIn(workspace, [period])} workspace={workspace} />
      )}
      <div>
        {[...team, ...others].map((personId) => (
          <Checkbox
            key={personId}
            name="people"
            label={nameOf(personId)}
            hint={
              others.includes(personId)
                ? 'Not on the team'
                : roomFor(personId, planned, workspace).map(({ text, isUrgent }) => (
                    <span
                      key={text}
                      className={
                        isUrgent && plan.personIds.includes(personId) ? 'warning' : undefined
                      }
                    >
                      {text}
                    </span>
                  ))
            }
            checked={plan.personIds.includes(personId)}
            onChange={(isOn) => {
              const personIds = [...plan.personIds.filter((id) => id !== personId), personId]
              const next = { ...planned, plan: { ...plan, personIds } }
              void run(async () => planStore.setWorksOn(project.id, personId, isOn), {
                notice: {
                  text: `${nameOf(personId)} is ${isOn ? 'now' : 'no longer'} on “${project.title}”.${isOn ? sideEffects(next, workspace) : ''}`,
                  undo: async () =>
                    run(async () => planStore.setWorksOn(project.id, personId, !isOn)),
                },
              })
            }}
          />
        ))}
      </div>
      {plan.personIds.length > 1 && project.finishedOn === null && (
        <small>
          More people rarely means half the time. Check that the duration is still right.
        </small>
      )}
      {team.length > 0 && <a href={planHref(period.id, 'person')}>See what everyone works on</a>}
    </section>
  )
}

/** What an end date needs first, right where it is missing. */
const AskDuration = ({ onSave }: { onSave: (weeks: number) => void }): ReactElement => (
  <form
    className="ask"
    onSubmit={(event) => {
      event.preventDefault()
      // This is gone once it is saved.
      event.currentTarget.closest('section')?.focus({ preventScroll: true })
      onSave(Number(readForm(event.currentTarget)('duration')))
    }}
  >
    <Field label="How many weeks does it take?">
      <input name="duration" type="number" required {...WEEKS_LIMITS} />
    </Field>
    <button type="submit">Save</button>
  </form>
)

/** Where it is in the plan, how long it takes, from when to when, and whether the end can still move. */
const Timing = ({
  planned,
  forecast,
  workspace,
  onSavePlan,
  onSaveDuration,
  onSaveStart,
  onSaveEnd,
  onTakeEnd,
  onSaveDelivered,
  children,
}: {
  planned: PlannedProject
  forecast: Forecast | null
  workspace: Workspace
  onSavePlan: (fields: Partial<PlanFields>, notice?: Notice) => Promise<Outcome>
  onSaveDuration: (weeks: number | null) => void
  onSaveStart: (day: Day | null) => void
  onSaveEnd: (day: Day | null) => void
  onTakeEnd: (end: Day) => void
  onSaveDelivered: (finishedOn: Day) => void
  /** Its place in the plan. */
  children: ReactNode
}): ReactElement => {
  const { project, plan, period } = planned
  const { today } = workspace
  const sectionRef = useRef<HTMLElement>(null)
  const isFromSuggestion = useIsFromSuggestion()
  const end = endToOffer(planned, workspace)
  // Who comes here to give it a better end should not have to look for the date.
  const isLater = (day: Day | null): boolean =>
    project.dueOn === null || day === null || day > project.dueOn
  const expected =
    forecast?.kind === 'range' && isLater(forecast.latest) && !areAllDone(planned.issues)
      ? `At its pace, the project finishes ${finishText(forecast, today)}.`
      : ''
  /** One offer is enough, and a firm date is a promise. */
  const atItsPace = forecast?.kind === 'range' ? forecast.latest : null
  const later =
    expected !== '' && atItsPace !== null && end === null && plan.firmOn === null
      ? nextWorkday(atItsPace)
      : null
  const pausedDays =
    end === null || period === null || project.startOn === null || plan.durationWeeks === null
      ? 0
      : workdaysBetween({ from: project.startOn, to: end }, () => false) -
        workdaysIn(plan.durationWeeks, period.team.bufferShare)
  return (
    <section ref={sectionRef}>
      <h2>Plan</h2>
      {children}
      <Setting
        label="Duration in weeks"
        hint={DURATION_HINT}
        name="duration"
        type="number"
        {...WEEKS_LIMITS}
        value={plan.durationWeeks === null ? '' : String(plan.durationWeeks)}
        onSave={(weeks) => {
          onSaveDuration(weeks === '' ? null : Number(weeks))
        }}
      />
      <SavedInput
        label="Starts"
        name="start"
        type="date"
        {...DATE_LIMITS}
        value={project.startOn ?? ''}
        isUnlikely={(day) => project.dueOn !== null && day > project.dueOn}
        onSave={(day) => {
          onSaveStart(day === '' ? null : day)
        }}
      />
      <Setting
        label="Ends"
        hint={expected}
        name="end"
        type="date"
        {...DATE_LIMITS}
        value={project.dueOn ?? ''}
        isUnlikely={(day) => project.startOn !== null && day < project.startOn}
        onSave={(day) => {
          onSaveEnd(day === '' ? null : day)
        }}
      />
      {project.finishedOn !== null && (
        <SavedInput
          label="Delivered"
          type="date"
          min={project.startOn ?? DATE_LIMITS.min}
          max={today}
          required
          value={project.finishedOn}
          onSave={onSaveDelivered}
        />
      )}
      {later !== null && (
        <button
          type="button"
          onClick={() => {
            onTakeEnd(later)
          }}
        >
          Use {formatDay(later, today)}
        </button>
      )}
      {end !== null && (
        <div className="offer">
          <small>
            With its duration and the buffer, it would end on {formatDay(end, today)}.{' '}
            {pauseText(
              pausedDays,
              daysOff({ from: project.startOn ?? end, to: end }, plan.personIds, workspace.periods),
            )}
            {period !== null && end > period.endOn && ` That is after ${period.name}.`}
          </small>
          <button
            type="button"
            onClick={() => {
              onTakeEnd(end)
            }}
          >
            Use {formatDay(end, today)}
          </button>
        </div>
      )}
      {/* Its field is far below the top of the page. */}
      {isFromSuggestion && <BackToSuggestion />}
      <Checkbox
        label="The end date is firm"
        hint={project.dueOn === null ? 'It needs an end date first.' : ''}
        checked={plan.firmOn !== null}
        disabled={project.dueOn === null}
        onChange={(isFirm) => {
          // A date that someone typed right before this click is only saved after it.
          const field = sectionRef.current?.querySelector<HTMLInputElement>('[name="end"]')
          const promised =
            field && field.value !== '' && field.checkValidity() ? field.value : project.dueOn
          void onSavePlan(
            { firmOn: isFirm ? promised : null },
            {
              text: isFirm
                ? `The end of “${project.title}” is firm now, ${formatDay(promised ?? '', today)}.`
                : `The end of “${project.title}” is no longer firm.`,
              undo: async () => onSavePlan({ firmOn: plan.firmOn }),
            },
          )
        }}
      />
      <small>
        A suggested schedule places a firm project first and never moves its end, and you get a
        warning when issues are added.
        {plan.firmOn !== null &&
          ' List every issue before you commit to it. If the risk is high too, plan it in more detail than this tool can.'}
      </small>
    </section>
  )
}

/** What needs someone first, and what is done last. */
const ISSUE_ORDER: Status[] = ['blocked', 'in-review', 'in-progress', 'todo', 'done']

const Issues = ({
  planned,
  team,
  workspace,
}: {
  planned: PlannedProject
  team: Team
  workspace: Workspace
}): ReactElement => {
  const { issues } = planned
  const { nameOf, today } = workspace
  const [dialog, setDialog] = useDialog<'issue'>(useHash())
  return (
    <>
      <section className="issues">
        <div className="issue-heading">
          <h2>Issues</h2>
          <button
            type="button"
            onClick={() => {
              setDialog('issue')
            }}
          >
            Add issue
          </button>
        </div>
        {issues.length === 0 && <p>No issues yet.</p>}
        <ul>
          {ISSUE_ORDER.flatMap((status) => inLane(issues, status)).map((issue) => {
            const waiting = daysWaiting(issue, today)
            return (
              <li key={issue.id}>
                <a id={cardId(issue.id)} href={issueHref(issue.id)}>
                  {issue.title}
                </a>
                <span className="status" data-status={currentStatus(issue)}>
                  {waiting === null
                    ? STATUS_LABELS[currentStatus(issue)]
                    : waitingText(issue, waiting)}
                </span>
                <small>
                  {[
                    issue.key,
                    issue.assigneeId === null ? 'No assignee' : nameOf(issue.assigneeId),
                    blockersText(issue, workspace),
                  ]
                    .filter((text) => text !== '')
                    .join(' · ')}
                </small>
              </li>
            )
          })}
        </ul>
      </section>
      {dialog === 'issue' && (
        <NewIssueDialog
          projects={[planned]}
          team={team}
          workspace={workspace}
          onClose={() => {
            setDialog(null)
          }}
        />
      )}
    </>
  )
}

export const ProjectView = ({
  workspace,
  selection,
  planned,
}: {
  workspace: Workspace
  selection: Selection
  planned: PlannedProject
}): ReactElement => {
  const { project, plan, issues } = planned
  const { projects, periods, teams, people, nameOf, today, tracker, planStore, run } = workspace
  const settingsRef = useRef<HTMLElement>(null)
  const isFromSuggestion = useIsFromSuggestion()
  const progress = progressOn(issues, today)
  const state = projectState(project, today)
  const history = progressHistory(project, issues, today)
  const forecast =
    state === 'active' && project.startOn !== null && issues.length > 0
      ? expectedFinish(project.startOn, planned, workspace)
      : null
  const asPlanned = forecast?.kind === 'too-early' ? finishAsPlanned(planned, workspace) : null
  const expected =
    forecast && forecastText(forecast, asPlanned, planned, { total: progress.total, today })
  const shown = finishOf(planned, workspace)
  const added = addedLately(planned, workspace)
  const lastDay = shown?.latest ?? shown?.earliest ?? today
  const idle = idleDays(planned, lastDay, workspace)
  // The pace so far does not know that only some of its people will be there.
  const isEveryoneOff = everyoneOff(plan.personIds, periods)
  const away = plan.personIds.filter((personId) =>
    timeOffOf(personId, periods).some((off) =>
      daysOf({ from: latest(off.from, addDays(today, 1)), to: earliest(off.to, lastDay) }).some(
        (day) => isWorkday(day) && !isEveryoneOff(day),
      ),
    ),
  )
  const leaving = plan.personIds.filter(
    (personId) =>
      leftToOthers(personId, planned, workspace, { from: addDays(today, 1), to: lastDay }).length >
      0,
  )
  /** What the pace does not know. */
  const ignored =
    away.length > 0 && away.join(',') === leaving.join(',')
      ? [`the time off and the support turns of ${listOf(away.map((id) => nameOf(id)))}`]
      : [
          ...(away.length > 0 ? [`the time off of ${listOf(away.map((id) => nameOf(id)))}`] : []),
          ...(leaving.length > 0
            ? [`the support turns of ${listOf(leaving.map((id) => nameOf(id)))}`]
            : []),
        ]
  const paused = pausedText(planned, workspace)
  const left = progress.total - progress.done
  const signals = signalsFor(planned, workspace)
  const health = healthOf(planned, workspace)
  const delivered = deliveredText(planned, today)
  const endBefore = earlierEnd(planned)
  const earlierPeriod = cameFrom(planned, periods)
  const quiet = signals.length === 0 ? quietText(planned, workspace) : undefined
  const areIssuesDone = areAllDone(issues)
  // One that was just delivered keeps its place, so that a review can go on with the next one.
  const inOrder = byPriority(projects).filter(
    (one) =>
      one.period !== null &&
      one.period.id === planned.period?.id &&
      (one.project.finishedOn === null || one.project.id === project.id),
  )
  const place = inOrder.findIndex((one) => one.project.id === project.id)
  const [previousProject, nextProject] = [inOrder[place - 1]?.project, inOrder[place + 1]?.project]

  const saveProject = (fields: Partial<ProjectFields>, notice?: Notice): void => {
    void run(async () => tracker.updateProject(project.id, fields), { notice })
  }
  const movedText = (what: string, from: Day | null, to: Day | null): string => {
    const was = from === null ? '' : ` It was ${formatDay(from, today)}.`
    return `The ${what} of “${project.title}” is ${to === null ? 'empty' : formatDay(to, today)} now.${was}`
  }
  const saveDates = (change: Parameters<typeof moveDates>[1]): void => {
    const { startOn, dueOn } = project
    const next = moveDates(project, change)
    const before = 'startOn' in change ? { startOn } : { dueOn }
    const isOtherEmptied = next.startOn !== startOn && next.dueOn !== dueOn
    const isFirmLost = plan.firmOn !== null && next.dueOn === null
    const save = async (dates: Partial<ProjectFields>): Promise<void> => {
      await tracker.updateProject(project.id, dates)
      if (dates.dueOn === undefined) {
        return
      }
      const ends = { from: next.dueOn, to: dates.dueOn }
      const memory = endMemory(planned, ends, today)
      if (Object.keys(memory).length > 0) {
        await planStore.updatePlan(project.id, memory)
      }
    }
    const needs =
      'startOn' in change
        ? endNeeded({ ...planned, project: { ...project, ...next } }, workspace)
        : null
    const effects = sideEffects(withChoice(planned, { ...plan, ...next }), workspace)
    void run(
      // Only what moved, so that the other date keeps a change someone else made meanwhile.
      async () => save(isOtherEmptied ? next : change),
      {
        notice: {
          text: [
            'startOn' in change
              ? movedText('start', startOn, next.startOn)
              : movedText(plan.firmOn === null ? 'end' : 'firm end', dueOn, next.dueOn),
            ...(isOtherEmptied
              ? [
                  'startOn' in change
                    ? `The end was before that, so it is empty now${isFirmLost ? ', and no longer firm' : ''}.`
                    : 'The start was after that, so it is empty now.',
                ]
              : []),
            ...(needs ? [needs.text] : []),
          ]
            .join(' ')
            .concat(effects),
          ...(needs && { link: needs.link }),
          undo: async () => run(async () => save(isOtherEmptied ? { startOn, dueOn } : before)),
        },
      },
    )
  }
  /** Takes the end that follows from the duration, and the start or the duration that led to it. */
  const takeEnd = (
    dueOn: Day,
    { startOn, durationWeeks }: { startOn?: Day; durationWeeks?: number } = {},
  ): void => {
    const { suggested } = plan
    const start = startOn === undefined ? {} : { startOn }
    const duration = durationWeeks === undefined ? {} : { durationWeeks }
    const before = {
      dueOn: project.dueOn,
      ...(startOn !== undefined && { startOn: project.startOn }),
    }
    const durationBefore = durationWeeks === undefined ? {} : { durationWeeks: plan.durationWeeks }
    const save = async (
      dates: typeof before,
      chosen: Suggested | null,
      weeks: Partial<PlanFields>,
    ): Promise<void> => {
      const memory = endMemory(planned, { from: dueOn, to: dates.dueOn }, today)
      await planStore.updatePlan(project.id, { ...weeks, suggested: chosen, ...memory })
      await tracker.updateProject(project.id, dates)
    }
    const starts =
      startOn === undefined
        ? ''
        : `starts ${startOn === today ? 'today' : `on ${formatDay(startOn, today)}`}, and `
    const takes =
      durationWeeks === undefined
        ? ''
        : `takes ${plural(durationWeeks, 'week')} plus the buffer, and `
    const was = [
      ...(startOn === undefined || project.startOn === null
        ? []
        : [` The start was ${formatDay(project.startOn, today)}.`]),
      ...(project.dueOn === null ? [] : [` The end was ${formatDay(project.dueOn, today)}.`]),
    ].join('')
    const next = { ...planned, plan: { ...plan, ...duration } }
    void run(
      async () =>
        save({ ...start, dueOn }, { startOn: null, personId: null, ...suggested, dueOn }, duration),
      {
        notice: {
          text: `“${project.title}” ${starts}${takes}ends on ${formatDay(dueOn, today)}.${was}${sideEffects(withChoice(next, { ...project, ...plan, ...start, dueOn }), workspace)}`,
          undo: async () => run(async () => save(before, suggested, durationBefore)),
        },
      },
    )
  }
  const savePlan = async (fields: Partial<PlanFields>, notice?: Notice): Promise<Outcome> =>
    run(async () => planStore.updatePlan(project.id, fields), { notice })
  // An empty end follows from the start and the duration. One that is there never moves on its own.
  const saveStart = (startOn: Day | null): void => {
    // This empties an end that is before it. A firm one was a promise, so only a person replaces that.
    const dates = moveDates(project, { startOn })
    const isFirmLost = plan.firmOn !== null && dates.dueOn === null
    const end = endToFill({ ...planned, project: { ...project, ...dates } }, workspace)
    if (startOn === null || end === null || isFirmLost) {
      saveDates({ startOn })
    } else {
      takeEnd(end, { startOn })
    }
  }
  const saveDuration = (durationWeeks: number | null): void => {
    const next = { ...planned, plan: { ...plan, durationWeeks } }
    const end = endToFill(next, workspace)
    if (durationWeeks !== null && end !== null) {
      takeEnd(end, { durationWeeks })
      return
    }
    const isStillOpen = project.dueOn === null && project.finishedOn === null
    if (durationWeeks === null || !isStillOpen || planned.period === null) {
      void savePlan({ durationWeeks })
      return
    }
    // Someone who says how long it takes expects an end date.
    const needs = endNeeded(next, workspace) ?? {
      text: 'Its end date follows once it has a start.',
      link: { text: 'Set start date', href: projectHref(project.id), field: 'start' },
    }
    void savePlan(
      { durationWeeks },
      {
        text: `“${project.title}” takes ${plural(durationWeeks, 'week')} plus the buffer. ${needs.text}`,
        link: needs.link,
        undo: async () => savePlan({ durationWeeks: plan.durationWeeks }),
      },
    )
  }
  const isDurationAsked = planned.period !== null && isDurationMissing(planned)

  return (
    <main className="page">
      <div className="heading">
        <div>
          <nav className="trail" aria-label="Projects of the period">
            {isFromSuggestion ? (
              <BackToSuggestion className="quiet" />
            ) : (
              <a href={planHref(selection.period.id, selection.by)}>
                {planned.period === null ? 'Backlog' : selection.period.name}
              </a>
            )}
            {place !== -1 && (
              <>
                <Arrow
                  direction="Previous"
                  what="project"
                  href={previousProject && projectHref(previousProject.id)}
                  name={previousProject?.title}
                  onGo={goOnFromSuggestion}
                />
                <span>
                  {project.finishedOn === null ? `${place + 1} of ${inOrder.length}` : 'Delivered'}
                </span>
                <Arrow
                  direction="Next"
                  what="project"
                  href={nextProject && projectHref(nextProject.id)}
                  name={nextProject?.title}
                  onGo={goOnFromSuggestion}
                />
              </>
            )}
          </nav>
          <h1>{project.title}</h1>
          <p>
            <Key of={project} workspace={workspace} /> ·{' '}
            {project.ownerId === null ? 'No owner' : `Owned by ${nameOf(project.ownerId)}`}
            {earlierPeriod && ` · From ${earlierPeriod.name}`}
          </p>
        </div>
        <div className="actions">
          <a className="button" href={issuesHref(project.id)}>
            Open board
          </a>
          {state === 'finished' ? (
            <button
              type="button"
              onClick={() => {
                const { finishedOn } = project
                saveProject(
                  { finishedOn: null },
                  {
                    text: `Reopened “${project.title}”.`,
                    undo: async () =>
                      run(async () => tracker.updateProject(project.id, { finishedOn })),
                  },
                )
              }}
            >
              Reopen
            </button>
          ) : (
            <>
              {state === 'not-started' && (
                <button
                  type="button"
                  className={
                    areIssuesDone || (planned.period?.startOn ?? '') > today ? undefined : 'primary'
                  }
                  onClick={() => {
                    saveStart(today)
                  }}
                >
                  Start today
                </button>
              )}
              <button
                type="button"
                className={areIssuesDone ? 'primary' : undefined}
                onClick={() => {
                  const { startOn, finishedOn } = project
                  saveProject(
                    { finishedOn: today, ...(state === 'not-started' && { startOn: today }) },
                    {
                      text: `Marked “${project.title}” as delivered.${left === 0 ? '' : ` ${plural(left, 'issue')} ${left === 1 ? 'is' : 'are'} still open.`}`,
                      undo: async () =>
                        run(async () =>
                          tracker.updateProject(project.id, {
                            finishedOn,
                            ...(state === 'not-started' && { startOn }),
                          }),
                        ),
                    },
                  )
                }}
              >
                Mark as delivered
              </button>
            </>
          )}
          <Removal
            kind="project"
            of={project}
            isOver={state === 'finished'}
            issues={issues.length}
            workspace={workspace}
            onLeave={() => {
              goTo(planHref(selection.period.id, selection.by))
            }}
          />
        </div>
      </div>

      <div className="columns" key={project.id}>
        <div>
          <section className="facts" tabIndex={-1}>
            <dl>
              <div>
                <dt>Progress</dt>
                <dd>{progressText(progress)}</dd>
                {areIssuesDone && state !== 'finished' && <small>{ALL_DONE}</small>}
              </div>
              {state === 'not-started' && project.startOn !== null && (
                <div>
                  <dt>Starts</dt>
                  <dd>{formatDay(project.startOn, today)}</dd>
                </div>
              )}
              {(project.dueOn !== null || project.finishedOn === null) && (
                <div>
                  <dt>{plan.firmOn === null ? 'End date' : 'Firm end date'}</dt>
                  <dd>{project.dueOn === null ? 'Not set' : formatDay(project.dueOn, today)}</dd>
                  {endBefore !== null && (
                    <small>
                      It was {formatDay(endBefore, today)}{' '}
                      {plan.firmOn === null ? 'before it was moved' : 'when it became firm'}.
                    </small>
                  )}
                  {isDurationAsked && <AskDuration onSave={saveDuration} />}
                </div>
              )}
              {project.finishedOn !== null && (
                <div>
                  <dt>Delivered</dt>
                  <dd>{formatDay(project.finishedOn, today)}</dd>
                  {delivered !== null && <small>{delivered}</small>}
                </div>
              )}
              {expected && !areIssuesDone && (
                <div>
                  <dt>Expected finish</dt>
                  <dd>{expected.title}</dd>
                  <small>
                    {expected.detail}
                    {idle > 0 &&
                      ` That includes ${plural(idle, 'working day')} when nobody assigned to it can work on it.`}
                    {ignored.length > 0 && ` It does not allow for ${listOf(ignored)}.`}
                    {expected.next !== undefined && ` ${expected.next}`}
                  </small>
                  {added && (
                    <small>
                      Without the{' '}
                      {added.issues === 1 ? 'open issue' : `${added.issues} open issues`} added in
                      the last {FORECAST_NEEDS.days} days, it would be{' '}
                      {finishText(added.without, today)}.
                    </small>
                  )}
                </div>
              )}
            </dl>
            {quiet === undefined || health === 'early' || areIssuesDone ? (
              <Signals signals={signals} today={today} projectId={project.id} />
            ) : (
              <p className="verdict" data-kind={health}>
                {quiet}
              </p>
            )}
            {paused !== undefined && <p className="none">{paused}.</p>}
            <button
              type="button"
              className="to-plan"
              onClick={() => {
                settingsRef.current?.focus({ preventScroll: true })
                settingsRef.current?.scrollIntoView({ block: 'start' })
              }}
            >
              Change people, dates, or priority
            </button>
          </section>
          {history.length > 0 && progress.total > 0 ? (
            <ProgressChart
              history={history}
              issues={issues}
              today={today}
              dueOn={project.dueOn}
              finish={shown}
            />
          ) : (
            <p className="empty">
              {progress.total === 0
                ? 'The progress chart appears once there are issues.'
                : 'The progress chart appears once the project has started.'}
            </p>
          )}
          <Texts
            key={project.id}
            kind="project"
            of={project}
            team={planned.period?.team ?? selection.team}
            workspace={workspace}
          >
            <Issues
              planned={planned}
              team={planned.period?.team ?? selection.team}
              workspace={workspace}
            />
            <Relations of={project} workspace={workspace} />
            <PlanHistory planned={planned} workspace={workspace} />
          </Texts>
        </div>

        <aside ref={settingsRef} tabIndex={-1} aria-label="Plan and details">
          {/* First, because choosing someone can add the offer of a new end below. */}
          <People planned={planned} workspace={workspace} />
          <Timing
            planned={planned}
            workspace={workspace}
            onSavePlan={savePlan}
            onSaveDuration={saveDuration}
            onSaveStart={saveStart}
            onSaveEnd={(dueOn) => {
              saveDates({ dueOn })
            }}
            forecast={forecast}
            onTakeEnd={takeEnd}
            onSaveDelivered={(finishedOn) => {
              const before = project.finishedOn
              saveProject(
                { finishedOn },
                {
                  text: movedText('delivery', before, finishedOn),
                  undo: async () =>
                    run(async () => tracker.updateProject(project.id, { finishedOn: before })),
                },
              )
            }}
          >
            <Field label="Period">
              <select
                value={plan.periodId ?? ''}
                onChange={(event) => {
                  const period = periods.find(({ id }) => id === event.target.value) ?? null
                  void moveToPeriod(workspace, planned, period)
                }}
              >
                <option value="">Backlog</option>
                {periods.map((period) => (
                  <option key={period.id} value={period.id}>
                    {periodLabel(period, teams)}
                  </option>
                ))}
              </select>
            </Field>
            {place !== -1 && state !== 'finished' && (
              <Field label="Priority">
                <select
                  value={place}
                  onChange={(event) =>
                    void changePriority(workspace, inOrder, planned, Number(event.target.value))
                  }
                >
                  {inOrder.map((one, index) => (
                    <option key={one.project.id} value={index}>
                      {index + 1} of {inOrder.length}
                      {index !== place && ` · ${one.project.title}`}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </Timing>
          <section>
            <h2>Details</h2>
            <SavedInput
              label="Name"
              value={project.title}
              required
              pattern={NOT_BLANK}
              onSave={(title) => {
                saveProject({ title })
              }}
            />
            <PersonSelect
              label="Owner"
              value={project.ownerId}
              people={teamFirst(people, planned.period?.team ?? selection.team)}
              onChange={(ownerId) => {
                saveProject({ ownerId })
              }}
            />
            <small>{OWNER_HINT}</small>
          </section>
        </aside>
      </div>
    </main>
  )
}
