import { type ReactElement, useState, useSyncExternalStore } from 'react'
import {
  hasRow,
  inLane,
  issuesOnBoard,
  isSupportOf,
  RECENTLY_DONE_DAYS,
  supportOnBoard,
} from '../core/board.ts'
import { isWithin } from '../core/day.ts'
import {
  currentStatus,
  type Issue,
  type PlannedProject,
  type Status,
  STATUSES,
} from '../core/model.ts'
import { isAbove, projectState } from '../core/planning.ts'
import { byFirstDifference } from '../core/sorting.ts'
import { Choices } from './Choices.tsx'
import { NewIssueDialog } from './IssueDialog.tsx'
import {
  type Board,
  Columns,
  ProjectRows,
  ProjectState,
  type Row,
  SUPPORT_ROW,
  useFolded,
} from './Lanes.tsx'
import { Arrow, awayToday, hiddenIn, HiddenProjects, sentence } from './parts.tsx'
import type { Taker } from './planChanges.ts'
import {
  boardHref,
  goTo,
  HOME_HREF,
  issuesHref,
  NOBODY,
  projectHref,
  replaceWith,
  type Screen,
  slugFor,
  slugsIn,
  useHash,
} from './route.ts'
import { useDialog } from './useDialog.ts'
import { useRemembered } from './useRemembered.ts'
import type { Selection } from './useSelection.ts'
import type { Workspace } from './useWorkspace.ts'

export const HIDE_DONE = 'hide-done'
const WORK_FIRST: readonly Status[] = ['in-progress', 'blocked', 'in-review', 'todo', 'done']
const BLOCKED_FIRST: readonly Status[] = ['blocked', 'todo', 'in-progress', 'in-review', 'done']

/** Too narrow for five columns next to each other. `style.css` has the same width. */
const NARROW = '(max-width: 760px)'
const onWidth = (onChange: () => void) => {
  const query = globalThis.matchMedia(NARROW)
  query.addEventListener('change', onChange)
  return () => {
    query.removeEventListener('change', onChange)
  }
}
const useIsNarrow = (): boolean =>
  useSyncExternalStore(onWidth, () => globalThis.matchMedia(NARROW).matches)

/** Several choices in a row are one step for Back. */
const showBoard = (href: string, isMore: boolean): void => {
  if (isMore) {
    replaceWith(href)
  } else {
    goTo(href)
  }
}

export const BoardView = ({
  workspace,
  selection: { team },
  screen,
  taker,
}: {
  workspace: Workspace
  selection: Selection
  screen: Extract<Screen, { view: 'board' | 'issues' }>
  taker: Taker | null
}): ReactElement => {
  const { projects, people, periods, teams, today, nameOf } = workspace
  const [dialog, setDialog] = useDialog<'issue'>(`${team.id} ${useHash()}`)
  const [grouping, setGrouping] = useRemembered('board groups', 'project')
  const [finished, setFinished] = useRemembered('board finished', 'shown')
  const isDoneHidden = finished === 'hidden'
  const folding = useFolded()
  const isNarrow = useIsNarrow()
  const [long, setLong] = useState<readonly string[]>([])

  const askedPeople = slugsIn(screen.who)
  const personIds = people.map(({ id }) => id).filter((id) => askedPeople.includes(slugFor(id)))
  const isActive = ({ project }: PlannedProject): boolean =>
    projectState(project, today) === 'active'
  const askedProjects = screen.view === 'issues' ? [screen.slug] : slugsIn(screen.projects)
  const chosen = projects.filter(({ project }) => askedProjects.includes(slugFor(project.id)))
  /** The board of one project also has what was finished long ago. */
  const selected = chosen.length === 1 ? chosen[0] : undefined
  const onBoard = (planned: PlannedProject): Issue[] =>
    planned === selected
      ? planned.issues
      : issuesOnBoard(planned, today, { personIds, isChosen: chosen.includes(planned) })
  const options = projects
    .filter(
      (planned) =>
        chosen.includes(planned) ||
        ((planned.period === null || planned.period.teamId === team.id) &&
          (isActive(planned) || onBoard(planned).length > 0)),
    )
    // What can wait for its project comes last. So does the backlog, which has no place in the plan.
    .toSorted(
      byFirstDifference(
        (one, other) => Number(isActive(other)) - Number(isActive(one)),
        (one, other) => Number(one.period === null) - Number(other.period === null),
        (one, other) => (isAbove(one, other) ? -1 : 1),
      ),
    )
  const shown = chosen.length > 0 ? options.filter((one) => chosen.includes(one)) : options
  /** Where a new issue would show on this board. */
  const projectsToAddTo = shown.filter((one) => chosen.includes(one) || isActive(one))
  /** Someone who chose projects looks at those. */
  const support = chosen.length > 0 ? [] : supportOnBoard(workspace.support, team, teams, today)
  const canBeSupport = chosen.length === 0 && team.supportPeople > 0
  const all = [...support, ...shown.flatMap((one) => onBoard(one))]

  // What the plan of this period says too.
  const hidden = hiddenIn(
    workspace,
    periods.filter(
      (one) => one.teamId === team.id && isWithin(today, { from: one.startOn, to: one.endOn }),
    ),
  )

  /** Each person, then what nobody has: the order of the list, and of a stand-up. */
  const names = [
    ...new Set([
      ...team.members.map(({ personId }) => personId),
      ...all.flatMap(({ assigneeId }) => assigneeId ?? []),
      ...personIds,
    ]),
    NOBODY,
  ]
  // A link to someone who is gone shows everyone.
  const who = names.filter((id) => askedPeople.includes(slugFor(id)))
  const isForEveryone = who.length === 0
  /** The only one on the board. */
  const person = who.length === 1 ? personIds[0] : undefined
  const issues = all.filter(
    ({ assigneeId }: Issue) => isForEveryone || who.includes(assigneeId ?? NOBODY),
  )
  const isGrouped = grouping === 'project' && !selected
  const incoming = issues.filter(({ projectId }) => projectId === null)
  const projectRows = shown
    .map((planned) => ({
      planned,
      issues: issues.filter(({ projectId }) => projectId === planned.project.id),
    }))
    .filter(
      (row) =>
        (isForEveryone && chosen.includes(row.planned)) ||
        hasRow(row.planned, row.issues, today, { isForEveryone, isDoneHidden }),
    )
  // It interrupts everything else, so it comes first.
  const rows: Row[] = [
    ...(incoming.some((one) => !isDoneHidden || currentStatus(one) !== 'done')
      ? [{ planned: null, issues: incoming }]
      : []),
    ...projectRows,
  ]

  const nameFor = (id: string): string => (id === NOBODY ? 'No assignee' : nameOf(id))
  const chosenIds = chosen.map(({ project }) => project.id)
  const hrefFor = (
    whose: readonly string[],
    projectIds = chosenIds,
    forWhom: string | null = null,
  ): string =>
    projectIds.length === 1
      ? issuesHref(projectIds[0] ?? '', { who: whose, taker: forWhom })
      : boardHref(team.id, { who: whose, projectIds, taker: forWhom })
  const place = isForEveryone ? -1 : names.indexOf(who[0] ?? '')
  const arrow = (direction: 'Previous' | 'Next'): ReactElement => {
    // Between several people, there is no next one.
    const isStep = who.length < 2
    // Someone who looks for an issue goes back to their own board.
    const back = taker?.id ?? names[place - 1]
    const to = direction === 'Next' ? names[place + 1] : back
    const isBackToAll = direction === 'Previous' && place === 0
    const href = isBackToAll ? hrefFor([]) : to === undefined ? undefined : hrefFor([to])
    return (
      <Arrow
        direction={direction}
        what="person"
        href={isStep ? href : undefined}
        name={isBackToAll || to === undefined ? 'Everyone' : nameFor(to)}
      />
    )
  }

  /** Why someone may have no issues in progress. */
  const away = personIds.flatMap((id) => {
    const text = awayToday(id, periods, today)
    if (text === null) {
      return []
    }
    return person === undefined ? `${nameOf(id)} is ${text}.` : `${sentence(text)}.`
  })
  /** For someone who has nothing to start. */
  const unassigned = person !== undefined && (
    <a href={hrefFor([NOBODY], chosenIds, person)}>See issues without an assignee</a>
  )
  const nothing = (): string => {
    const where = selected ? ' in this project' : chosen.length > 0 ? ' in these projects' : ''
    if (who.join('') === NOBODY) {
      return `Every issue${where} has an assignee.`
    }
    const what = `${selected ? 'issues' : 'open or recently finished issues'}${where}`
    return person === undefined ? `They have no ${what}.` : `${nameOf(person)} has no ${what}.`
  }

  const board: Board = {
    workspace,
    team,
    statuses: isDoneHidden ? STATUSES.filter((one) => one !== 'done') : STATUSES,
    issues,
    taker,
    long,
    onLong: setLong,
    noteOf: (status) => {
      if (status === 'done') {
        return !selected && <small>Last {RECENTLY_DONE_DAYS} days</small>
      }
      if (status !== 'todo') {
        return null
      }
      const count = inLane(issues, 'todo').length
      return (
        <>
          {!selected && !isGrouped && count > 1 && <small>Most important project first</small>}
          {(projectsToAddTo.length > 0 || canBeSupport) && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setDialog('issue')
              }}
            >
              Add issue
            </button>
          )}
          {count === 0 && issues.length > 0 && unassigned}
        </>
      )
    },
  }
  return (
    <main className="board">
      <div className="heading">
        <h1 data-project={selected ? '' : undefined}>
          {selected ? selected.project.title : `${team.name} board`}
        </h1>
        <div className="actions">
          <div className="whose">
            {arrow('Previous')}
            <Choices
              label="Person"
              all="Everyone"
              choices={names.map((id) => ({ id, name: nameFor(id) }))}
              chosen={who}
              onChoose={(ids, isMore) => {
                showBoard(hrefFor(names.filter((id) => ids.includes(id))), isMore)
              }}
            />
            {arrow('Next')}
          </div>
          <Choices
            label="Project"
            all={personIds.length > 0 ? 'Any project' : 'All started projects'}
            choices={options.map(({ project: { id, title } }) => ({ id, name: title }))}
            chosen={chosenIds}
            onChoose={(ids, isMore) => {
              showBoard(hrefFor(who, ids, taker?.id ?? null), isMore)
            }}
          />
          {selected && (
            <a className="button" href={projectHref(selected.project.id)}>
              Open project
            </a>
          )}
          <div className="ways">
            {!selected && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={isGrouped}
                  onChange={(event) => {
                    setGrouping(event.target.checked ? 'project' : 'none')
                  }}
                />
                Group by project
              </label>
            )}
            <label className="check">
              <input
                type="checkbox"
                name={HIDE_DONE}
                checked={isDoneHidden}
                onChange={(event) => {
                  setFinished(event.target.checked ? 'hidden' : 'shown')
                }}
              />
              Hide done
            </label>
          </div>
        </div>
        {/* Below the lists, so that they stay where they are while someone chooses. */}
        {selected && (
          <div className="state">
            <ProjectState planned={selected} workspace={workspace} />
          </div>
        )}
      </div>
      {!selected && <HiddenProjects plans={hidden} workspace={workspace} />}
      {options.length === 0 && hidden.length === 0 && (
        <p className="none">
          No project is in progress. <a href={HOME_HREF}>Go to the plan</a>
        </p>
      )}
      {away.map((text) => (
        <p key={text} className="none">
          {text}
        </p>
      ))}
      {/* Without the hidden ones, nobody can say that someone has none. */}
      {!isForEveryone && issues.length === 0 && (selected !== undefined || hidden.length === 0) && (
        <p className="none">
          {nothing()} {unassigned}
        </p>
      )}
      {taker && issues.length > 0 && (
        <p className="none">
          An issue you move out of To do here goes to <a href={taker.href}>{taker.name}</a>.
        </p>
      )}
      {isGrouped && !isNarrow ? (
        <ProjectRows board={board} rows={rows} folding={isForEveryone ? folding : null} />
      ) : (
        <Columns
          board={board}
          rows={isGrouped ? rows : null}
          isOneProject={selected !== undefined}
          about={[...who, ...chosenIds].join(' ')}
          // Someone's board opens on what they are doing. The signal of a blocked issue leads to the
          // board of its project.
          first={!isForEveryone ? WORK_FIRST : selected ? BLOCKED_FIRST : STATUSES}
        />
      )}
      {dialog === 'issue' && (
        <NewIssueDialog
          projects={projectsToAddTo}
          canBeSupport={canBeSupport}
          assigneeId={person ?? null}
          whyNotHere={(id, projectId) => {
            if (projectId === null && !isSupportOf(id, team, teams)) {
              return 'It is on the board of their team.'
            }
            return isForEveryone || who.includes(id ?? NOBODY)
              ? null
              : 'This board does not show it, because of the choice of people.'
          }}
          onAdded={(projectId) => {
            // At the end of a row that shows everything, so that it is in sight.
            const row = projectId ?? SUPPORT_ROW
            setLong((now) => [...now, row])
            folding.fold(row, false)
          }}
          team={team}
          workspace={workspace}
          onClose={() => {
            setDialog(null)
          }}
        />
      )}
    </main>
  )
}
