import {
  type DragEvent,
  Fragment,
  type ReactElement,
  type ReactNode,
  useEffect,
  useState,
} from 'react'
import { formatDay } from '../core/day.ts'
import type { Period, PlannedProject, ProjectPlan } from '../core/model.ts'
import { currentPeriod, leftOver } from '../core/periods.ts'
import { byPriority, movedOutOf, projectState } from '../core/planning.ts'
import { progressOn } from '../core/progress.ts'
import { type Health, healthOf, overviewOf, signalsFor } from '../core/signals.ts'
import { runningInto } from '../core/staffing.ts'
import { nextOpenTurn, turnsOff } from '../core/support.ts'
import { ByPerson, gapSummary, overloadedIn, peopleIn } from './ByPerson.tsx'
import { ByPriority, datesText, DRAGGED_PROJECT, remarkOn, staffText } from './ByPriority.tsx'
import {
  Arrow,
  hasLeft,
  hiddenIn,
  hiddenNow,
  HiddenProjects,
  NobodyYet,
  ownerText,
  peopleCount,
  periodLabel,
  plural,
  progressText,
  Signals,
  spanText,
} from './parts.tsx'
import { carryOver, moveToPeriod } from './planChanges.ts'
import { NewProjectDialog, PeriodDialog } from './PlanDialogs.tsx'
import { draftText, placeOf } from './ProjectBar.tsx'
import {
  changesHref,
  elementWithId,
  fieldNamed,
  focusNext,
  focusSoon,
  forgetSuggestion,
  goTo,
  type Grouping,
  leaveSuggestion,
  planHref,
  projectHref,
  wasSuggesting,
} from './route.ts'
import { type Freed, SuggestDialog } from './SuggestDialog.tsx'
import { awayText, SupportTurns, turnField } from './SupportTurns.tsx'
import { Axis, Legend } from './timeline.tsx'
import { useBarDrag } from './useBarDrag.ts'
import { useDialog } from './useDialog.ts'
import type { Selection } from './useSelection.ts'
import type { Workspace } from './useWorkspace.ts'

const LEFT_OVER_ID = 'left-over'

/** How the period is going, before any detail. */
const Summary = ({
  period,
  unfinished,
  workspace,
  onGoToTurn,
  onGoToPerson,
}: {
  period: Period
  /** From earlier periods. */
  unfinished: readonly PlannedProject[]
  workspace: Workspace
  onGoToTurn: (field: string) => void
  onGoToPerson: (personId: string) => void
}): ReactElement | null => {
  const overview = overviewOf(period, workspace)
  const { delivered, late, attention, unplanned, undated, early } = overview
  const total = Object.values(overview).reduce((sum, count) => sum + count, 0)
  const before = (health: Health): number =>
    unfinished.filter((one) => healthOf(one, workspace) === health).length
  const [lateBefore, attentionBefore] = [before('late'), before('attention')]
  const troubled = [
    lateBefore > 0 && `${lateBefore} late or likely late`,
    attentionBefore > 0 &&
      `${attentionBefore} ${attentionBefore === 1 ? 'needs' : 'need'} attention`,
  ].filter((one) => one !== false)
  const moved = movedOutOf(period, workspace.projects).length
  if (total + moved + unfinished.length === 0) {
    return null
  }
  const open = total - delivered + moved
  // Once a period is over, nothing in it can be on track or start.
  const isOver = period.endOn < workspace.today
  const hasPeople = period.team.members.length > 0
  const openTurn = isOver || !hasPeople ? undefined : nextOpenTurn(period, workspace.today)
  const [overloaded, ...others] = isOver ? [] : overloadedIn(period, workspace)
  const [turnOff] = isOver ? [] : turnsOff(period, workspace.periods, workspace.today)
  const movedOn = moved === open ? ', and moved on' : `, ${moved} of them moved on`
  const facts = (
    isOver
      ? [{ kind: 'moved', count: open, text: `not finished${moved === 0 ? '' : movedOn}` }]
      : [
          { kind: 'late', count: late, text: 'late or likely late' },
          {
            kind: 'attention',
            count: attention,
            text: `${attention === 1 ? 'needs' : 'need'} attention`,
          },
          { kind: 'all-done', count: overview['all-done'], text: 'with every issue done' },
          { kind: 'unplanned', count: unplanned, text: 'not planned yet' },
          { kind: 'undated', count: undated, text: 'without an end date' },
          { kind: 'on-track', count: overview['on-track'], text: 'on track' },
          { kind: 'early', count: early, text: 'too early to tell' },
          { kind: 'not-started', count: overview['not-started'], text: 'not started yet' },
          { kind: 'moved', count: moved, text: 'not finished, and moved on' },
        ]
  ).filter(({ count }) => count > 0)
  return (
    <ul className="summary">
      {total + moved > 0 && (
        <li data-kind="delivered">
          <b>{delivered}</b> of {plural(total + moved, 'project')} delivered
        </li>
      )}
      {facts.map(({ kind, count, text }) => (
        <li key={kind} data-kind={kind}>
          <b>{count}</b> {text}
        </li>
      ))}
      {unfinished.length > 0 && (
        <li data-kind={lateBefore > 0 ? 'late' : 'attention'}>
          <b>{unfinished.length}</b>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              const list = elementWithId(LEFT_OVER_ID)
              list?.focus({ preventScroll: true })
              list?.scrollIntoView({ block: 'start' })
            }}
          >
            not finished from earlier periods
          </button>
          {troubled.length > 0 && `(${troubled.join(', ')})`}
        </li>
      )}
      {overloaded !== undefined && (
        <li data-kind="attention">
          <button
            type="button"
            className="quiet"
            onClick={() => {
              onGoToPerson(overloaded)
            }}
          >
            {others.length === 0
              ? `${workspace.nameOf(overloaded)} has`
              : `${peopleCount(others.length + 1)} have`}{' '}
            too many projects at once
          </button>
        </li>
      )}
      {turnOff && (
        <li data-kind="attention">
          <button
            type="button"
            className="quiet"
            onClick={() => {
              onGoToTurn(turnField(turnOff.turn, turnOff.personId))
            }}
          >
            {workspace.nameOf(turnOff.personId)}{' '}
            {awayText(turnOff.personId, turnOff.turn, workspace)}, during support
          </button>
        </li>
      )}
      {openTurn && (
        <li data-kind="attention">
          <button
            type="button"
            className="quiet"
            onClick={() => {
              onGoToTurn(turnField(openTurn, ''))
            }}
          >
            Nobody on support{' '}
            {openTurn.from <= workspace.today
              ? 'now'
              : `from ${formatDay(openTurn.from, workspace.today)}`}
          </button>
        </li>
      )}
    </ul>
  )
}

/** The projects that a period did not finish, and where they are now. */
const MovedOn = ({
  projects,
  workspace: { teams, today },
}: {
  projects: readonly PlannedProject[]
  workspace: Workspace
}): ReactElement => (
  <section className="page">
    <h2>Not finished in this period, and moved on</h2>
    <ul className="backlog">
      {projects.map(({ project, period }) => {
        const where = period ? `in ${periodLabel(period, teams)}` : 'in the backlog'
        return (
          <li key={project.id}>
            <a href={projectHref(project.id)}>{project.title}</a>
            <span>
              {project.finishedOn === null
                ? `Now ${where}`
                : `Delivered ${where}, ${formatDay(project.finishedOn, today)}`}
            </span>
          </li>
        )
      })}
    </ul>
  </section>
)

const durationText = ({ durationWeeks }: ProjectPlan): string =>
  durationWeeks === null ? 'No duration yet' : `About ${plural(durationWeeks, 'week')}`

/** Projects that are not in the period on screen, each with a button to bring it in. */
const ProjectsToAdd = ({
  id,
  title,
  hint,
  projects,
  period,
  workspace,
  onDropProject,
  children,
}: {
  id?: string
  /** Someone dragged one of the projects of the period here. */
  onDropProject?: (projectId: string) => void
  title: string
  hint: string
  projects: readonly PlannedProject[]
  period: Period
  workspace: Workspace
  children?: ReactNode
}): ReactElement => {
  const [isTarget, setIsTarget] = useState(false)
  return (
    <section
      className="page"
      data-target={isTarget ? '' : undefined}
      {...(onDropProject && {
        onDragOver: (event: DragEvent) => {
          if (!event.dataTransfer.types.includes(DRAGGED_PROJECT)) {
            return
          }
          event.preventDefault()
          setIsTarget(true)
        },
        onDragLeave: (event: DragEvent) => {
          if (hasLeft(event)) {
            setIsTarget(false)
          }
        },
        onDrop: (event: DragEvent) => {
          event.preventDefault()
          setIsTarget(false)
          onDropProject(event.dataTransfer.getData(DRAGGED_PROJECT))
        },
      })}
    >
      <h2 id={id} tabIndex={id === undefined ? undefined : -1}>
        {title}
      </h2>
      {hint !== '' && <p>{hint}</p>}
      {children}
      <ul className="backlog">
        {projects.map((planned) => {
          const { project, plan } = planned
          return (
            <li key={project.id}>
              <div className="what">
                <a href={projectHref(project.id)}>{project.title}</a>
                <small>
                  {plan.periodId === null
                    ? ownerText(planned.project, workspace.nameOf)
                    : `${staffText(planned, workspace.nameOf)} · ${datesText(planned, workspace.today)}`}
                </small>
              </div>
              {projectState(project, workspace.today) === 'active' ? (
                <div className="how">
                  <span>{progressText(progressOn(planned.issues, workspace.today))}</span>
                  <small>
                    {plan.periodId === null ? durationText(plan) : remarkOn(planned, workspace)}
                  </small>
                  <Signals
                    signals={signalsFor(planned, workspace)}
                    today={workspace.today}
                    projectId={project.id}
                  />
                </div>
              ) : (
                <span>{durationText(plan)}</span>
              )}
              <button
                type="button"
                aria-label={`Add to ${period.name}: ${project.title}`}
                onClick={() => void moveToPeriod(workspace, planned, period)}
              >
                Add to {period.name}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

const GROUPINGS: { by: Grouping; label: string }[] = [
  { by: 'priority', label: 'By priority' },
  { by: 'person', label: 'By person' },
]

const Timeline = ({
  projects,
  period,
  by,
  workspace,
}: {
  projects: readonly PlannedProject[]
  period: Period
  by: Grouping
  workspace: Workspace
}): ReactElement => {
  const { team, others } = peopleIn(period, workspace.projects)
  const drag = useBarDrag(workspace, period, by === 'person' ? [null, ...team, ...others] : [])
  const { draft } = drag
  const gaps = by === 'person' && team.length > 0 ? gapSummary(workspace, period) : ''
  const before = workspace.projects.find(({ project }) => project.id === draft?.projectId)
  const place = before && placeOf(before, period, workspace)
  const said =
    place && draft?.isKeyboard === true ? draftText(before, place, draft, workspace) : null
  const shared = { period, workspace, drag }
  const running = runningInto(period, workspace)
  const isEmpty = projects.length === 0 && by === 'priority'
  const hidden = hiddenIn(workspace, [period])
  const isOver = period.endOn < workspace.today
  return (
    <section
      className={`page timeline by-${by}`}
      data-dragging={draft && !draft.isKeyboard ? '' : undefined}
      data-moving={draft ? '' : undefined}
    >
      <div className="over-timeline">
        <nav className="switch" aria-label="Group the plan">
          {GROUPINGS.map((one) => (
            <a
              key={one.by}
              href={planHref(period.id, one.by)}
              aria-current={one.by === by ? 'true' : undefined}
            >
              {one.label}
            </a>
          ))}
        </nav>
        {gaps !== '' && <p>{gaps}</p>}
      </div>
      <HiddenProjects plans={hidden} workspace={workspace} />
      {!isOver && team.length === 0 && <NobodyYet team={period.team} />}
      {!isEmpty && <Axis period={period} today={workspace.today} />}
      {by === 'person' ? (
        <ByPerson {...shared} />
      ) : (
        <>
          {isEmpty && hidden.length === 0 && (
            <p>
              {isOver
                ? 'No projects in this period.'
                : 'No projects yet. Add one, or bring one in from the backlog.'}
            </p>
          )}
          <ByPriority {...shared} projects={projects} />
          {running.length > 0 && (
            <p className="running">
              Still going on from other periods:{' '}
              {running.map(({ project, period: own }, index) => (
                <Fragment key={project.id}>
                  {index > 0 && ', '}
                  <a href={projectHref(project.id)}>{project.title}</a> ({own?.name}
                  {project.dueOn !== null && `, until ${formatDay(project.dueOn, workspace.today)}`}
                  )
                </Fragment>
              ))}
            </p>
          )}
        </>
      )}
      {!isEmpty && (
        <>
          <Legend />
          {!isOver && (
            <p className="hint touch">Open a project to change its dates, people, or priority.</p>
          )}
        </>
      )}
      <p id="keys-dates" hidden>
        Use the left and right arrow keys to move it, with Alt to change only its start, and with
        Shift only its end.
      </p>
      <p id="keys-people" hidden>
        Use the left and right arrow keys to move it, with Alt to change only its start, and with
        Shift only its end. Use up and down to give it to someone else.
      </p>
      <p className="unseen" role="status">
        {said &&
          [said.text, said.warning, 'Enter to keep it, Escape to cancel.']
            .filter((one) => one !== '')
            .join('. ')}
      </p>
    </section>
  )
}

export const PlanView = ({
  workspace,
  selection: { period, periods, by },
  freed,
  onFree,
}: {
  workspace: Workspace
  selection: Selection
  freed: readonly Freed[]
  onFree: (freed: readonly Freed[]) => void
}): ReactElement => {
  const { projects, today } = workspace
  const place = `${by} ${period.id}`
  const [dialog, setDialog] = useDialog<'project' | 'period' | 'suggest' | 'turns'>(
    place,
    wasSuggesting() ? 'suggest' : null,
  )
  const close = (): void => {
    setDialog(null)
    if (dialog !== 'suggest') {
      return
    }
    onFree([])
    // After coming back to the suggestion, there is no button that opened it.
    focusSoon(() => (document.activeElement === document.body ? fieldNamed('suggest') : null))
  }
  useEffect(forgetSuggestion, [place])
  const goByPerson = (target: Parameters<typeof focusSoon>[0]): void => {
    if (by === 'person') {
      focusSoon(target)
      return
    }
    focusNext(target)
    goTo(planHref(period.id, 'person'))
  }
  /** To a field of the support turns, which are below the rows of people. */
  const goToTurn = (field: string): void => {
    goByPerson(field)
  }
  const goToPerson = (personId: string): void => {
    goByPerson(() =>
      document.querySelector<HTMLElement>(`[data-row="${CSS.escape(personId)}"] button`),
    )
  }
  const leaveForTurn = (field: string): void => {
    if (by === 'priority') {
      leaveSuggestion()
    }
    // The suggestion waits, without another dialog.
    else {
      setDialog('turns')
    }
    goToTurn(field)
  }
  const index = periods.indexOf(period)
  const [previous, next] = [periods[index - 1], periods[index + 1]]
  const inPeriod = byPriority(projects).filter(({ plan }) => plan.periodId === period.id)
  const isOver = period.endOn < today
  const canSuggest = !isOver && inPeriod.length > 0 && period.team.members.length > 0
  /** Where the unfinished projects of a period that is over wait. */
  const goOn =
    isOver && inPeriod.some(({ project }) => project.finishedOn === null)
      ? currentPeriod(periods, today)
      : undefined
  const backlog = projects.filter(
    ({ project, plan }) => plan.periodId === null && project.finishedOn === null,
  )
  const movedOn = movedOutOf(period, projects)
  const unfinished = isOver ? [] : leftOver(projects, period.teamId, today)
  return (
    <main>
      <section className="band">
        <div className="page">
          <div className="heading">
            <div>
              <div className="period">
                <Arrow
                  direction="Previous"
                  what="period"
                  href={previous && planHref(previous.id, by)}
                  name={previous?.name}
                />
                <h1>{period.name}</h1>
                <Arrow
                  direction="Next"
                  what="period"
                  href={next && planHref(next.id, by)}
                  name={next?.name}
                />
              </div>
              <p>
                {spanText({ from: period.startOn, to: period.endOn }, today)}
                {isOver && ', over'}
                <button
                  type="button"
                  className="quiet"
                  aria-label="Edit period"
                  onClick={() => {
                    setDialog('period')
                  }}
                >
                  Edit
                </button>
              </p>
            </div>
            <div className="actions">
              <a className="button" href={changesHref(period.id)}>
                What changed
              </a>
              {!isOver && (
                <button
                  type="button"
                  className={canSuggest ? undefined : 'primary'}
                  onClick={() => {
                    setDialog('project')
                  }}
                >
                  Add project
                </button>
              )}
              {goOn && (
                <a className="button primary" href={planHref(goOn.id, by)}>
                  See the rest in {goOn.name}
                </a>
              )}
              {canSuggest && (
                <button
                  type="button"
                  name="suggest"
                  className="primary"
                  onClick={() => {
                    onFree([])
                    setDialog('suggest')
                  }}
                >
                  Suggest a schedule
                </button>
              )}
            </div>
          </div>
          <Summary
            period={period}
            unfinished={unfinished}
            workspace={workspace}
            onGoToTurn={goToTurn}
            onGoToPerson={goToPerson}
          />
        </div>
      </section>

      <Timeline
        key={`${by} ${period.id}`}
        projects={inPeriod}
        period={period}
        by={by}
        workspace={workspace}
      />
      {by === 'person' && !isOver && period.team.supportPeople > 0 && (
        <SupportTurns
          period={period}
          workspace={workspace}
          onBack={
            dialog === 'turns'
              ? () => {
                  setDialog('suggest')
                }
              : undefined
          }
        />
      )}

      {movedOn.length > 0 && <MovedOn projects={movedOn} workspace={workspace} />}
      {unfinished.length > 0 && (
        <ProjectsToAdd
          id={LEFT_OVER_ID}
          title="Not finished in earlier periods"
          hint="Bring them into this period, or open one to mark it as delivered."
          projects={unfinished}
          period={period}
          workspace={workspace}
        >
          {unfinished.length > 1 && (
            <button
              type="button"
              className={period.startOn <= workspace.today ? 'primary' : undefined}
              onClick={() => void carryOver(workspace, unfinished, period)}
            >
              Add all to {period.name}
            </button>
          )}
        </ProjectsToAdd>
      )}
      {!isOver && (backlog.length > 0 || hiddenNow(workspace).length === 0) && (
        <ProjectsToAdd
          title="Backlog"
          hint={backlog.length === 0 ? 'The backlog is empty.' : ''}
          projects={backlog}
          period={period}
          workspace={workspace}
          onDropProject={(projectId) => {
            const dropped = inPeriod.find(({ project }) => project.id === projectId)
            if (dropped) {
              void moveToPeriod(workspace, dropped, null)
            }
          }}
        />
      )}

      {dialog === 'suggest' && (
        <SuggestDialog
          workspace={workspace}
          period={period}
          next={next}
          freed={freed}
          onFree={onFree}
          onGoToTurn={leaveForTurn}
          onClose={close}
        />
      )}
      {dialog === 'project' && (
        <NewProjectDialog workspace={workspace} period={period} onClose={close} />
      )}
      {dialog === 'period' && (
        <PeriodDialog
          workspace={workspace}
          period={period}
          previous={previous}
          next={next}
          onClose={close}
        />
      )}
    </main>
  )
}
