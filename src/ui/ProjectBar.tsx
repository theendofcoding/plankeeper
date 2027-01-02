/** A project on the timeline, in both groupings of the plan. */
import { type CSSProperties, type ReactElement, useEffect, useRef } from 'react'
import { busyDays } from '../core/calendar.ts'
import { addDays, type Day, daysBetween, earliest, type Span } from '../core/day.ts'
import type { Period, PlannedProject } from '../core/model.ts'
import { placeToDragFrom, workdaysMoved } from '../core/moving.ts'
import { progressOn, progressShare } from '../core/progress.ts'
import { healthOf, signalsFor } from '../core/signals.ts'
import { bufferStartsOn, overloadsOf } from '../core/staffing.ts'
import { timeOffOf } from '../core/team.ts'
import { waitsFor } from '../core/waiting.ts'
import {
  listOf,
  peopleText,
  planText,
  plural,
  sentence,
  signalText,
  spanText,
  startedText,
} from './parts.tsx'
import { pauseTexts, shortTexts, waitTexts } from './planChanges.ts'
import { focusNext, projectHref } from './route.ts'
import { positionIn, spanIn } from './timeline.tsx'
import { type BarDrag, barId, type Draft, type Row } from './useBarDrag.ts'
import type { Workspace } from './useWorkspace.ts'

/**
 * `planned` has a start. `loose` has none yet, and waits on the first day for someone to place it.
 * `unknown` cannot even be placed, because nobody said how long it takes.
 */
export type Place = Span & { kind: 'planned' | 'loose' | 'unknown' }

/** Where the bar of a project goes, or `null` when there is nothing to show in this period. */
export const placeOf = (
  planned: PlannedProject,
  period: Period,
  workspace: Workspace,
): Place | null => {
  const { project } = planned
  const busy = busyDays(planned, workspace)
  if (busy) {
    return busy.from <= period.endOn && busy.to >= period.startOn
      ? { ...busy, kind: 'planned' }
      : null
  }
  // Without a start, it keeps nobody busy, so it only shows in its own period.
  if (
    planned.period?.id !== period.id ||
    project.finishedOn !== null ||
    period.endOn < workspace.today
  ) {
    return null
  }
  const loose = placeToDragFrom(planned, workspace)
  if (loose) {
    return { ...loose, kind: 'loose' }
  }
  return planned.plan.durationWeeks === null && project.startOn === null
    ? { from: period.startOn, to: period.endOn, kind: 'unknown' }
    : null
}

/** The finished issues along the bottom of the bar, and the buffer at its end. */
const Filling = ({
  planned,
  span,
  period,
  workspace,
}: {
  planned: PlannedProject
  span: Span
  period: Period
  workspace: Workspace
}): ReactElement => {
  const { project, issues } = planned
  const from = positionIn(period, span.from)
  const to = positionIn(period, addDays(span.to, 1))
  /** Percent of the visible bar, up to the start of a day. */
  const within = (day: Day): number =>
    Math.min(Math.max(((positionIn(period, day) - from) / (to - from)) * 100, 0), 100)
  const length = daysBetween(span.from, span.to) + 1
  const share = progressShare(progressOn(issues, workspace.today))
  const buffer =
    project.finishedOn === null
      ? bufferStartsOn({ ...planned, project: { ...project, startOn: span.from } }, workspace)
      : null
  const bufferFrom = buffer === null ? 100 : within(buffer)
  // An overdue bar goes on up to today, but its buffer is over.
  const bufferTo = within(addDays(earliest(project.dueOn ?? span.to, span.to), 1))
  return (
    <>
      {bufferFrom < bufferTo && (
        <span className="buffer" style={{ left: `${bufferFrom}%`, right: `${100 - bufferTo}%` }} />
      )}
      {/* Measured on the whole project, so that its end compares with today. */}
      {share > 0 && (
        <span
          className="finished"
          style={{ width: `${within(addDays(span.from, Math.round(length * share)))}%` }}
        />
      )}
    </>
  )
}

const isOpen = ({ project }: PlannedProject): boolean =>
  project.dueOn === null && project.finishedOn === null

const classFor = (planned: PlannedProject, { kind, from, to }: Place, period: Period): string => {
  const isCut = kind === 'planned' && (isOpen(planned) || to > period.endOn)
  const isUnderway = kind === 'planned' && from < period.startOn
  return `bar ${kind}${isCut ? ' open' : ''}${isUnderway ? ' underway' : ''}`
}

/** Another period's project can be on someone's row, because it keeps them busy. It is planned there. */
const elsewhereOf = ({ period: own }: PlannedProject, period: Period): string | null =>
  !own || own.id === period.id ? null : own.teamId === period.teamId ? own.name : own.team.name

/** What the bar says about its project, in the row of a person. `null` is the row of nobody. */
export const barText = (
  planned: PlannedProject,
  period: Period,
  row: Row,
  { nameOf }: Workspace,
): string => {
  const { project } = planned
  const elsewhere = elsewhereOf(planned, period)
  return [
    project.title,
    ...(elsewhere === null ? [] : [elsewhere]),
    ...(row === null && project.ownerId !== null ? [`owned by ${nameOf(project.ownerId)}`] : []),
  ].join(' · ')
}

type HowToMove = { drag: string; keys: string }
/** How to move a bar. One without a start has no edges yet. */
const howToMove = (isLoose: boolean, isByPerson: boolean): HowToMove => ({
  drag: [
    isLoose ? 'Drag to plan it' : 'Drag to move it',
    isByPerson ? ' or give it to someone' : '',
    isLoose ? '' : ', or pull an edge',
  ].join(''),
  keys: [
    isLoose ? '← → to plan it' : '← → to move it, with Alt only its start, with Shift only its end',
    isByPerson ? ', ↑ ↓ to give it to someone' : '',
  ].join(''),
})

/** What a bar is about, above it, when someone points at it. A screen reader has it from the bar. */
export const BarTip = ({
  title,
  about,
  from,
  period,
  top,
  move,
}: {
  title: string
  about: string
  from: Day
  period: Period
  top: string
  /** How to move it, with a mouse and with the keys, for one that can move. */
  move?: HowToMove | undefined
}): ReactElement => {
  const left = positionIn(period, from)
  return (
    // Moves left as it nears the right edge of the timeline, so that it stays inside.
    <span
      className="draft-label bar-tip"
      aria-hidden="true"
      style={{ left: `${left}%`, translate: `-${left}% 0`, top: `calc(${top} - 4px)` }}
    >
      <b>{title}</b>
      <span>{about}</span>
      {move && <small className="drag">{move.drag}</small>}
      {move && <small className="keys">{move.keys}</small>}
    </span>
  )
}

export const ProjectBar = ({
  planned,
  place,
  period,
  workspace,
  drag,
  row,
  top,
  hasTitle,
}: {
  planned: PlannedProject
  place: Place
  period: Period
  workspace: Workspace
  drag: BarDrag
  row?: Row
  /** From the top of the track. */
  top: string
  hasTitle: boolean
}): ReactElement => {
  const { project } = planned
  const { kind } = place
  const { draft } = drag
  const isMoving = draft?.projectId === project.id && draft.fromRow === row
  const style: CSSProperties = { ...spanIn(period, place.from, place.to), top }
  const dates = kind === 'planned' && !isOpen(planned) ? spanText(place, workspace.today) : null

  if (kind === 'unknown') {
    const name = row === undefined ? project.title : barText(planned, period, row, workspace)
    const ask = 'Say how long it takes'
    return (
      <>
        <a
          className="bar unknown"
          href={projectHref(project.id)}
          style={{ top }}
          draggable={false}
          aria-label={`${name}. ${ask}`}
          onClick={() => {
            focusNext('duration')
          }}
        >
          {hasTitle && <span>{name} · </span>}
          {ask}
        </a>
        <BarTip title={name} about={ask} from={place.from} {...{ period, top }} />
      </>
    )
  }
  const elsewhere = elsewhereOf(planned, period)
  const canMove =
    project.finishedOn === null && elsewhere === null && period.endOn >= workspace.today
  const health = healthOf(planned, workspace)
  const about = [
    ...(elsewhere === null ? [] : [`planned in ${elsewhere}`]),
    kind === 'loose' ? 'not planned yet' : (dates ?? 'no end date'),
  ].join(', ')
  /** Why its place is later than that of the others. */
  const first = kind === 'loose' ? waitsFor(planned, workspace.projects) : []
  const waits =
    first.length === 0 ? '' : `. Blocked by ${listOf(first.map((one) => `“${one.project.title}”`))}`
  /** What the color of its edge is about. */
  const why = signalsFor(planned, workspace)
    .map((one) => `. ${signalText(one, workspace.today)}`)
    .join('')
  return (
    <>
      <a
        id={barId(row, project.id)}
        className={`${classFor(planned, place, period)}${isMoving ? ' ghost' : ''}${canMove ? ' movable' : ''}${elsewhere === null ? '' : ' elsewhere'}`}
        data-health={health}
        href={projectHref(project.id)}
        style={style}
        draggable={false}
        aria-label={`${project.title}, ${about}${waits}${why}`}
        {...(canMove && {
          'aria-describedby': row === undefined ? 'keys-dates' : 'keys-people',
          ...drag.handlersFor(planned, place, row),
        })}
      >
        <Filling planned={planned} span={place} period={period} workspace={workspace} />
        {hasTitle && <b>{barText(planned, period, row, workspace)}</b>}
        {!hasTitle && kind === 'loose' && (
          <b>
            Not planned yet<span className="mouse">, drag to plan</span>
          </b>
        )}
        {canMove && kind === 'planned' && (
          <>
            <span className="pull start" title="Drag to change the start" />
            <span className="pull end" title="Drag to change the end" />
          </>
        )}
      </a>
      <BarTip
        title={row === undefined ? project.title : barText(planned, period, row, workspace)}
        about={`${sentence(about)}${waits}${why}`}
        from={place.from}
        move={canMove ? howToMove(kind === 'loose', row !== undefined) : undefined}
        {...{ period, top }}
      />
    </>
  )
}

const workdaysText = (days: number): string =>
  `${plural(Math.abs(days), 'working day')} ${days > 0 ? 'later' : 'earlier'}`

const movedText = (before: Draft['planned'], place: Place, draft: Draft): string => {
  if (place.kind === 'loose') {
    return ''
  }
  const start = workdaysMoved(place.from, draft.shown.from)
  const { dueOn } = before.project
  const isEndSame = dueOn !== null && dueOn === draft.to.dueOn
  const end = isEndSame ? 0 : workdaysMoved(dueOn ?? place.to, draft.shown.to)
  const isFirm = before.plan.firmOn !== null && draft.to.dueOn !== before.project.dueOn
  return [
    ...(start === end
      ? [start !== 0 && workdaysText(start)]
      : [start !== 0 && `starts ${workdaysText(start)}`, end !== 0 && `ends ${workdaysText(end)}`]),
    isFirm && 'and its end is firm',
  ]
    .filter((one) => one !== false)
    .join(', ')
}

/** What a move would do, in words. */
export const draftText = (
  before: PlannedProject,
  place: Place,
  draft: Draft,
  workspace: Workspace,
): { text: string; warning: string } => {
  const { nameOf, today, projects, periods } = workspace
  const { personIds, startOn, dueOn } = draft.to
  const isPeopleSame = personIds.join(',') === before.plan.personIds.join(',')
  const { period, project } = draft.planned
  const isOwnerLeftOut = project.ownerId !== null && !personIds.includes(project.ownerId)
  const owner = isOwnerLeftOut ? `, owned by ${nameOf(project.ownerId ?? '')}` : ''
  const whole = {
    ...workspace,
    projects: projects.map((one) => (one.project.id === draft.projectId ? draft.planned : one)),
  }
  const already = overloadsOf(before, workspace)
  const overloaded = overloadsOf(draft.planned, whole)
    .filter((one) =>
      already.every(
        ({ personId, projects: count }) => personId !== one.personId || count < one.projects,
      ),
    )
    .map((one) => `${nameOf(one.personId)} would have ${one.projects} projects at once`)
  const away = personIds.flatMap((personId) =>
    timeOffOf(personId, periods)
      .filter((off) => off.from <= draft.shown.to && off.to >= draft.shown.from)
      .map((off) => `${nameOf(personId)} is off ${spanText(off, today)}`),
  )
  return {
    text: [
      planText(draft.to, today),
      movedText(before, place, draft),
      startedText(before.project.startOn, startOn, today),
      isPeopleSame ? '' : `${peopleText(personIds, nameOf)}${owner}`,
    ]
      .filter((one) => one !== '')
      .join(' · '),
    warning: [
      ...overloaded,
      ...pauseTexts(draft.planned, workspace),
      ...away,
      ...shortTexts(draft.planned, workspace),
      ...waitTexts(draft.planned, workspace),
      ...(period && dueOn !== null && dueOn !== before.project.dueOn && dueOn > period.endOn
        ? [`Ends after ${period.name}`]
        : []),
    ].join('. '),
  }
}

/** The bar where it would go, with its new dates above it. */
export const DraftBar = ({
  before,
  place,
  draft,
  period,
  workspace,
  top,
  hasTitle,
}: {
  before: PlannedProject
  place: Place
  draft: Draft
  period: Period
  workspace: Workspace
  top: string
  hasTitle: boolean
}): ReactElement => {
  const { shown, planned } = draft
  const { text, warning } = draftText(before, place, draft, workspace)
  const left = positionIn(period, shown.from)
  const labelRef = useRef<HTMLSpanElement>(null)
  // With the keys, it can go to a row that is not on screen.
  useEffect(() => {
    if (!draft.isKeyboard) {
      return
    }
    labelRef.current?.closest('.time-row')?.scrollIntoView({ block: 'nearest' })
    labelRef.current?.scrollIntoView({ block: 'nearest' })
  }, [draft])
  return (
    <>
      <span
        className={`${classFor(planned, { ...shown, kind: 'planned' }, period)} draft`}
        style={{ ...spanIn(period, shown.from, shown.to), top }}
        aria-hidden="true"
      >
        <Filling planned={planned} span={shown} period={period} workspace={workspace} />
        {hasTitle && <b>{planned.project.title}</b>}
      </span>
      {/* Moves left as it nears the right edge, so that it always stays on screen. */}
      <span
        ref={labelRef}
        className="draft-label"
        aria-hidden="true"
        style={{ left: `${left}%`, translate: `-${left}% 0`, top: `calc(${top} - 8px)` }}
      >
        {text}
        {warning !== '' && <strong>{warning}</strong>}
        {draft.isKeyboard && <small>Enter to keep it, Escape to cancel</small>}
      </span>
    </>
  )
}
