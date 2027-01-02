/** What changed in the plan: of one project, day by day, and of a period since an earlier day. */
import { type ReactElement, type ReactNode, useRef, useState } from 'react'
import { addDays, type Day, formatDay, latest } from '../core/day.ts'
import {
  changesByDay,
  type Compared,
  comparePlans,
  firstDayOf,
  type PlanChange,
  type PlanEntry,
} from '../core/history.ts'
import type { Period, PlannedProject } from '../core/model.ts'
import { Field, listOf, peopleText, periodLabel, plural, sentence, spanText } from './parts.tsx'
import { changesHref, focusSoon, goTo, planHref, projectHref } from './route.ts'
import type { Selection } from './useSelection.ts'
import type { Workspace } from './useWorkspace.ts'

/** How many days show before someone asks for all of them. */
const FIRST_DAYS = 3

/** What it was, and what it is now. */
const FromTo = ({ from, to }: { from: ReactNode; to: ReactNode }): ReactElement => (
  <>
    <del>{from}</del> <ins>{to}</ins>
  </>
)

const Reason = ({
  projectId,
  on,
  reason,
  name,
  workspace: { planStore, run },
}: Pick<PlanEntry, 'projectId' | 'on' | 'reason'> & {
  /** For who cannot see what it is next to. */
  name: string
  workspace: Workspace
}): ReactElement => {
  const [isEditing, setIsEditing] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const close = (): void => {
    setIsEditing(false)
    focusSoon(() => buttonRef.current)
  }
  if (isEditing) {
    return (
      <form
        className="reason"
        onSubmit={(event) => {
          event.preventDefault()
          const next = inputRef.current?.value.trim() ?? ''
          if (next !== reason) {
            void run(async () => planStore.saveReason(projectId, on, next))
          }
          close()
        }}
      >
        <input
          ref={inputRef}
          aria-label={`Why ${name} changed`}
          placeholder="Why did it change?"
          defaultValue={reason}
          maxLength={200}
          onKeyDown={({ key }) => {
            if (key === 'Escape') {
              close()
            }
          }}
        />
        <button type="submit">Save</button>
        <button type="button" className="quiet" onClick={close}>
          Cancel
        </button>
      </form>
    )
  }
  return (
    <p className="reason">
      {reason !== '' && <span>{reason}</span>}
      <button
        ref={buttonRef}
        type="button"
        className="quiet"
        aria-label={`${reason === '' ? 'Add a reason' : 'Edit the reason'} for ${name}`}
        onClick={() => {
          setIsEditing(true)
          focusSoon(() => inputRef.current)
        }}
      >
        {reason === '' ? 'Add a reason' : 'Edit'}
      </button>
    </p>
  )
}

const issuesText = (added: number, left: number): string =>
  listOf([...(added > 0 ? [`${added} added`] : []), ...(left > 0 ? [`${left} gone`] : [])])

/** One line about a change, with what it is about in front. */
const ChangeLine = ({
  change,
  workspace,
}: {
  change: PlanChange
  workspace: Workspace
}): ReactElement => {
  const { periods, teams, projects, nameOf, today } = workspace
  const dayText = (day: Day | null): string => (day === null ? 'none' : formatDay(day, today))
  const periodText = (id: string | null): string => {
    const period = periods.find((one) => one.id === id)
    return period ? periodLabel(period, teams) : id === null ? 'Backlog' : 'Another period'
  }
  switch (change.kind) {
    case 'added': {
      return <li>Added to the plan</li>
    }
    case 'canceled':
    case 'restored':
    case 'delivered':
    case 'reopened': {
      return <li>{sentence(change.kind)}</li>
    }
    case 'period': {
      return (
        <li>
          Period <FromTo from={periodText(change.from)} to={periodText(change.to)} />
        </li>
      )
    }
    case 'priority': {
      return (
        <li>
          Priority <FromTo from={change.from} to={change.to} />
        </li>
      )
    }
    case 'start':
    case 'end': {
      return (
        <li>
          {sentence(change.kind)} <FromTo from={dayText(change.from)} to={dayText(change.to)} />
        </li>
      )
    }
    case 'people': {
      return (
        <li>
          People{' '}
          <FromTo from={peopleText(change.from, nameOf)} to={peopleText(change.to, nameOf)} />
        </li>
      )
    }
    case 'issues': {
      const { added, left } = change
      const titles = projects
        .flatMap(({ issues }) => issues)
        .filter(({ id }) => added.includes(id))
        .map(({ title }) => `“${title}”`)
      const isNamed = titles.length === added.length && titles.length > 0 && titles.length < 4
      return (
        <li>
          Issues <ins>{issuesText(added.length, left.length)}</ins>
          {isNamed && <small>{listOf(titles)}</small>}
        </li>
      )
    }
  }
}

/** The part of the page of a project. */
export const PlanHistory = ({
  planned: { project, period },
  workspace,
}: {
  planned: PlannedProject
  workspace: Workspace
}): ReactElement | null => {
  const [showsAll, setShowsAll] = useState(false)
  const { history, today } = workspace
  const days = changesByDay(project.id, history)
  if (days.length === 0) {
    return null
  }
  const shown = showsAll ? days : days.slice(0, FIRST_DAYS)
  return (
    <section className="plan-history">
      <div className="issue-heading">
        <h2>Plan history</h2>
        {period && <a href={changesHref(period.id)}>What changed in {period.name}</a>}
      </div>
      <ol>
        {shown.map(({ on, changes, reason }) => (
          <li key={on}>
            <time dateTime={on}>{on === today ? 'Today' : formatDay(on, today)}</time>
            <div>
              <ul>
                {changes.map((change) => (
                  <ChangeLine key={change.kind} change={change} workspace={workspace} />
                ))}
              </ul>
              <Reason
                projectId={project.id}
                on={on}
                reason={reason}
                name={`the change of ${formatDay(on, today)}`}
                workspace={workspace}
              />
            </div>
          </li>
        ))}
      </ol>
      {days.length > FIRST_DAYS && (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setShowsAll(!showsAll)
          }}
        >
          {showsAll ? 'Show fewer' : `Show all ${days.length} days`}
        </button>
      )}
    </section>
  )
}

const datesText = ({ startOn, dueOn }: PlanEntry, today: Day): string => {
  if (startOn !== null && dueOn !== null) {
    return spanText({ from: startOn, to: dueOn }, today)
  }
  if (startOn !== null) {
    return `From ${formatDay(startOn, today)}`
  }
  return dueOn === null ? 'No dates' : `Until ${formatDay(dueOn, today)}`
}

/** What became of a project in this period, when that is more than another date. */
const fateText = (
  { before, after, changes }: Compared,
  period: Period,
  workspace: Workspace,
): string | null => {
  const kinds = changes.map(({ kind }) => kind)
  if (kinds.includes('canceled')) {
    return 'Canceled'
  }
  const nameOfPeriod = (id: string | null): string => {
    const found = workspace.periods.find((one) => one.id === id)
    return found ? periodLabel(found, workspace.teams) : id === null ? 'the backlog' : 'elsewhere'
  }
  if (after.entry.periodId !== period.id) {
    return `Moved to ${nameOfPeriod(after.entry.periodId)}`
  }
  if (kinds.includes('period')) {
    return `Came from ${nameOfPeriod(before?.entry.periodId ?? null)}`
  }
  const other = kinds.find((kind) => ['added', 'delivered', 'reopened', 'restored'].includes(kind))
  return other === undefined ? null : sentence(other)
}

const ComparedTable = ({
  rows,
  period,
  workspace,
}: {
  rows: readonly Compared[]
  period: Period
  workspace: Workspace
}): ReactElement => {
  const { nameOf, today, projects } = workspace
  return (
    <table className="compared">
      <thead>
        <tr>
          <th>Priority</th>
          <th>Project</th>
          <th>Dates</th>
          <th>People</th>
          <th>Issues</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const { projectId, before, after, changes, reasons, lastOn } = row
          const { entry } = after
          const priority = changes.find((one) => one.kind === 'priority')
          const people = changes.find((one) => one.kind === 'people')
          const issues = changes.find((one) => one.kind === 'issues')
          const areDatesMoved = changes.some(({ kind }) => kind === 'start' || kind === 'end')
          const fate = fateText(row, period, workspace)
          const last = lastOn !== null && changes.length > 0 ? [{ on: lastOn, reason: '' }] : []
          const whys = reasons.length > 0 ? reasons : last
          const isHere = projects.some(({ project }) => project.id === projectId)
          const dates = datesText(entry, today)
          const who = peopleText(entry.personIds, nameOf)
          return (
            <tr key={projectId}>
              <td data-label="Priority">
                {priority ? (
                  <FromTo from={priority.from} to={priority.to} />
                ) : entry.periodId === period.id ? (
                  (after.place ?? '–')
                ) : (
                  '–'
                )}
              </td>
              <td>
                {isHere ? <a href={projectHref(projectId)}>{entry.title}</a> : entry.title}
                {fate !== null && <b>{fate}</b>}
                {whys.map(({ on, reason }) => (
                  <Reason
                    key={on}
                    {...{ projectId, on, reason, workspace }}
                    name={`“${entry.title}”`}
                  />
                ))}
              </td>
              <td data-label="Dates">
                {before && areDatesMoved ? (
                  <FromTo from={datesText(before.entry, today)} to={dates} />
                ) : (
                  dates
                )}
              </td>
              <td data-label="People">
                {people ? <FromTo from={peopleText(people.from, nameOf)} to={who} /> : who}
              </td>
              <td data-label="Issues">
                {entry.issueIds.length}
                {issues && <ins>{issuesText(issues.added.length, issues.left.length)}</ins>}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/** "3 projects changed, 1 was added, and 1 was canceled." */
const summaryOf = (rows: readonly Compared[], period: Period): string => {
  const isKind = (row: Compared, kind: PlanChange['kind']): boolean =>
    row.changes.some((one) => one.kind === kind)
  const count = (isIt: (row: Compared) => boolean, text: string): string[] => {
    const found = rows.filter((row) => isIt(row)).length
    return found === 0 ? [] : [`${found} ${found === 1 ? 'was' : 'were'} ${text}`]
  }
  const isOut = ({ after }: Compared): boolean => after.entry.periodId !== period.id
  const fates = [
    ...count((row) => isKind(row, 'delivered'), 'delivered'),
    ...count((row) => isKind(row, 'added') || (isKind(row, 'period') && !isOut(row)), 'added'),
    ...count((row) => isKind(row, 'period') && isOut(row), 'moved out'),
    ...count((row) => isKind(row, 'canceled'), 'canceled'),
  ]
  return `${listOf([`${plural(rows.length, 'project')} changed`, ...fates])}.`
}

/** The plan of a period now, next to what it was on an earlier day. */
export const ChangesView = ({
  workspace,
  selection: { period, by },
  since: asked,
}: {
  workspace: Workspace
  selection: Selection
  since: Day | null
}): ReactElement => {
  const { history, today } = workspace
  const first = firstDayOf(history) ?? today
  const yesterday = addDays(today, -1)
  const weekAgo = addDays(today, -7)
  const since = asked !== null && asked >= first && asked < today ? asked : latest(first, weekAgo)
  const choices = [
    { name: '1 week', day: weekAgo },
    { name: '2 weeks', day: addDays(today, -14) },
    { name: '4 weeks', day: addDays(today, -28) },
    { name: `Start of ${period.name}`, day: period.startOn },
  ].filter(({ day }) => day >= first && day < today)
  const compared = comparePlans(history, period.id, since, today)
  const changed = compared.filter(({ changes }) => changes.length > 0)
  const same = compared.filter(({ changes }) => changes.length === 0)
  return (
    <main className="page">
      <div className="heading">
        <div>
          <nav className="trail" aria-label="Plan">
            <a href={planHref(period.id, by)}>{period.name}</a>
          </nav>
          <h1>What changed</h1>
        </div>
        {first < today && (
          <div className="actions since">
            {choices.length > 1 && (
              <nav className="switch" aria-label="Since">
                {choices.map(({ name, day }) => (
                  <a
                    key={name}
                    href={changesHref(period.id, day)}
                    aria-current={day === since ? 'true' : undefined}
                  >
                    {name}
                  </a>
                ))}
              </nav>
            )}
            <Field label="Since">
              <input
                type="date"
                key={since}
                defaultValue={since}
                min={first}
                max={yesterday}
                onChange={({ target: { value } }) => {
                  if (value >= first && value <= yesterday) {
                    goTo(changesHref(period.id, value))
                  }
                }}
              />
            </Field>
          </div>
        )}
      </div>
      {first === today ? (
        <p className="empty">
          The history of this plan starts today. From tomorrow on, this page shows what changed.
        </p>
      ) : (
        <>
          <p className="none">
            {changed.length === 0
              ? `Nothing changed in ${period.name} since ${formatDay(since, today)}.`
              : `Since ${formatDay(since, today)}: ${summaryOf(changed, period)}`}
          </p>
          {changed.length > 0 && <ComparedTable {...{ period, workspace }} rows={changed} />}
          {same.length > 0 && (
            <details className="same">
              <summary>{plural(same.length, 'project')} did not change</summary>
              <ComparedTable {...{ period, workspace }} rows={same} />
            </details>
          )}
        </>
      )}
    </main>
  )
}
