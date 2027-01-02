/** What changed in the plan: of one project, day by day, and of a period since an earlier day. */
import { type ReactElement, type ReactNode, useId, useRef, useState } from 'react'
import { addDays, type Day, formatDay, latest } from '../core/day.ts'
import {
  changesByDay,
  type Compared,
  comparePlans,
  dayToExplain,
  type Fate,
  fatesOf,
  firstDayOf,
  type PlanChange,
  type PlanEntry,
} from '../core/history.ts'
import type { Period, PlannedProject } from '../core/model.ts'
import {
  hiddenIn,
  HiddenProjects,
  listOf,
  peopleText,
  periodLabel,
  plural,
  SavedInput,
  sentence,
  spanText,
} from './parts.tsx'
import { changesHref, focusSoon, goTo, planHref, projectHref, reportHref } from './route.ts'
import type { Selection } from './useSelection.ts'
import type { Workspace } from './useWorkspace.ts'

/** How many days show before someone asks for all of them. */
const FIRST_DAYS = 3

/** What it was, and what it is now. */
const FromTo = ({ from, to }: { from: ReactNode; to: ReactNode }): ReactElement => (
  <>
    <del>
      <span className="unseen">was </span>
      {from}
    </del>{' '}
    <ins>
      <span className="unseen">now </span>
      {to}
    </ins>
  </>
)

const Reason = ({
  projectId,
  on,
  reason,
  name,
  hasDay = false,
  workspace: { planStore, run, today },
}: Pick<PlanEntry, 'projectId' | 'on' | 'reason'> & {
  /** For who cannot see what it is next to. */
  name: string
  /** Whether it says for which day it is, next to others. */
  hasDay?: boolean
  workspace: Workspace
}): ReactElement => {
  const hintId = useId()
  const what = hasDay ? `${formatDay(on, today)}, ${name}` : name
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
          if (next === reason) {
            close()
            return
          }
          void run(async () => planStore.saveReason(projectId, on, next)).then((outcome) => {
            // Otherwise, what someone wrote would be gone.
            if (outcome === 'saved') {
              close()
            }
          })
        }}
      >
        <input
          ref={inputRef}
          aria-label={`Reason for ${what}`}
          aria-describedby={hintId}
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
        <small id={hintId}>The report can show this to people outside the team.</small>
      </form>
    )
  }
  return (
    <p className="reason">
      {reason !== '' && (
        <span>
          {hasDay && `${formatDay(on, today)}: `}
          {reason}
        </span>
      )}
      <button
        ref={buttonRef}
        type="button"
        className="quiet"
        aria-label={`${reason === '' ? 'Add a reason' : 'Edit the reason'} for ${what}`}
        onClick={() => {
          setIsEditing(true)
          focusSoon(() => inputRef.current)
        }}
      >
        {reason === '' ? `Add a reason${hasDay ? ` for ${formatDay(on, today)}` : ''}` : 'Edit'}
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

export const datesText = ({ startOn, dueOn }: PlanEntry, today: Day): string => {
  if (startOn !== null && dueOn !== null) {
    return spanText({ from: startOn, to: dueOn }, today)
  }
  if (startOn !== null) {
    return `From ${formatDay(startOn, today)}`
  }
  return dueOn === null ? 'No dates' : `Until ${formatDay(dueOn, today)}`
}

/** What became of a project in this period, when that is more than another date. */
export const fateText = (
  fate: Fate,
  { before, after }: Compared,
  { periods, teams }: Workspace,
): string => {
  const nameOf = (id: string | null): string => {
    const found = periods.find((one) => one.id === id)
    return found ? periodLabel(found, teams) : id === null ? 'the backlog' : 'another period'
  }
  if (fate === 'left') {
    return `Moved to ${nameOf(after.entry.periodId)}`
  }
  return fate === 'came' ? `Came from ${nameOf(before?.entry.periodId ?? null)}` : sentence(fate)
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
          const { projectId, before, after, changes, days } = row
          const { entry } = after
          const priority = changes.find((one) => one.kind === 'priority')
          const people = changes.find((one) => one.kind === 'people')
          const issues = changes.find((one) => one.kind === 'issues')
          const areDatesMoved = changes.some(({ kind }) => kind === 'start' || kind === 'end')
          const open = dayToExplain(row, period.id)
          const whys = days.filter((day) => day.reason !== '' || day === open).toReversed()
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
                {isHere ? (
                  <a href={projectHref(projectId)}>{entry.title}</a>
                ) : (
                  <span>{entry.title}</span>
                )}
                {fatesOf(row, period.id).map((fate) => (
                  <b key={fate}>{fateText(fate, row, workspace)}</b>
                ))}
                {whys.map((day) => (
                  <Reason
                    key={day.on}
                    {...{ projectId, workspace, on: day.on, reason: day.reason }}
                    hasDay={day.reason !== '' || whys.length > 1}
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

/** "3 projects changed: 1 was added and 1 was canceled." */
const summaryOf = (rows: readonly Compared[], period: Period): string => {
  const count = (wanted: readonly Fate[], text: string): string[] => {
    const found = rows.filter((row) => fatesOf(row, period.id).some((one) => wanted.includes(one)))
    return found.length === 0
      ? []
      : [`${found.length} ${found.length === 1 ? 'was' : 'were'} ${text}`]
  }
  const fates = [
    ...count(['delivered'], 'delivered'),
    ...count(['added', 'came', 'restored'], 'added'),
    ...count(['left'], 'moved out'),
    ...count(['canceled'], 'canceled'),
  ]
  return `${plural(rows.length, 'project')} changed${fates.length === 0 ? '' : `: ${listOf(fates)}`}.`
}

/** The history begins with the plan at the end of its first day, so changes come after that. */
const firstChange = (history: readonly PlanEntry[], today: Day): Day =>
  addDays(firstDayOf(history) ?? today, 1)

/** The first day of the changes to show: the one in the link, or else a week ago. */
export const sinceWhen = (
  asked: Day | null,
  { history, today }: Workspace,
): { since: Day; isFirstDay: boolean } => {
  const first = firstChange(history, today)
  const isKnown = asked !== null && asked >= first && asked <= today
  return { since: isKnown ? asked : latest(first, addDays(today, -7)), isFirstDay: first > today }
}

export const NoHistoryYet = (): ReactElement => (
  <p className="empty">
    The history of this plan starts today. From tomorrow on, this page shows what changed.
  </p>
)

export const SincePicker = ({
  period,
  since,
  hrefOf,
  workspace: { history, today },
}: {
  period: Period
  since: Day
  hrefOf: (day: Day) => string
  workspace: Workspace
}): ReactElement => {
  const { hash } = globalThis.location
  const first = firstChange(history, today)
  const choices = [
    { name: '1 week', day: addDays(today, -7) },
    { name: '2 weeks', day: addDays(today, -14) },
    { name: '4 weeks', day: addDays(today, -28) },
    { name: `Start of ${period.name}`, day: period.startOn },
  ].filter(
    ({ day }, index, all) =>
      day >= first && day <= today && all.findIndex((one) => one.day === day) === index,
  )
  return (
    <>
      {choices.length > 1 && (
        <nav className="switch" aria-label="Since">
          {choices.map(({ name, day }) => (
            <a key={name} href={hrefOf(day)} aria-current={day === since ? 'true' : undefined}>
              {name}
            </a>
          ))}
        </nav>
      )}
      <SavedInput
        label="Since"
        type="date"
        value={since}
        required
        min={first}
        max={today}
        onSave={(day) => {
          // Leaving the field can be a click on a link, and that is where they want to go.
          if (globalThis.location.hash === hash) {
            goTo(hrefOf(day))
          }
        }}
      />
    </>
  )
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
  const { since, isFirstDay } = sinceWhen(asked, workspace)
  const compared = comparePlans(history, period.id, addDays(since, -1), today)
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
        {!isFirstDay && (
          <div className="actions since">
            <SincePicker
              {...{ period, since, workspace }}
              hrefOf={(day) => changesHref(period.id, day)}
            />
            <a className="button" href={reportHref(period.id, since)}>
              Report
            </a>
          </div>
        )}
      </div>
      {isFirstDay ? (
        <NoHistoryYet />
      ) : (
        <>
          <p className="none">
            {changed.length === 0
              ? `Nothing changed in ${period.name} since ${formatDay(since, today)}.`
              : `Since ${formatDay(since, today)}, ${summaryOf(changed, period)}`}
          </p>
          <HiddenProjects plans={hiddenIn(workspace, [period])} workspace={workspace} />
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
