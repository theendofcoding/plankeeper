/** The two layouts of a board: a row for each project, or a column for each status. */
import {
  type DragEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import { daysWaiting, inLane, isStarted } from '../core/board.ts'
import { type Day, formatDay, isWithin } from '../core/day.ts'
import {
  currentStatus,
  type Issue,
  lastMovedOn,
  type PlannedProject,
  type Project,
  type Status,
  STATUS_LABELS,
  type Team,
} from '../core/model.ts'
import { projectState } from '../core/planning.ts'
import { areAllDone, progressOn } from '../core/progress.ts'
import { signalsFor } from '../core/signals.ts'
import { supportOf } from '../core/team.ts'
import { ALL_DONE } from './ByPriority.tsx'
import { blockersText, hasLeft, listOf, plural, Signals, SUPPORT, waitingText } from './parts.tsx'
import { moveIssue, type Taker } from './planChanges.ts'
import { elementWithId, focusSoon, goTo, issueHref, projectHref, slugFor } from './route.ts'
import { useRemembered } from './useRemembered.ts'
import type { Workspace } from './useWorkspace.ts'

/** After this, a finger that swipes to another column is done. */
const SCROLL_PAUSE_MS = 150
/** Of a project among others. The rest of its issues to do would push the next project off the screen. */
const TODO_SHOWN = 5

/** A project, or support when that is `null`, with those of its issues that are on the board. */
export type Row = { planned: PlannedProject | null; issues: Issue[] }

/** For a project that is on the board before it starts, without its issues to do. */
const startText = (project: Project, today: Day): string => {
  if (projectState(project, today) !== 'not-started') {
    return ''
  }
  return project.startOn === null
    ? ', not started yet'
    : `, starts ${formatDay(project.startOn, today)}`
}

/** In the place of the id of a project. */
export const SUPPORT_ROW = 'support'
export const rowId = (projectId: string | null): string => `row ${projectId ?? SUPPORT_ROW}`
export const cardId = (issueKey: string): string => `card ${issueKey}`

const Card = ({
  issue,
  place,
  workspace,
  onDragStart,
  onDragEnd,
}: {
  issue: Issue
  /** The name of its project, only when the board does not say it another way. */
  place: string | undefined
  workspace: Workspace
  onDragStart: () => void
  onDragEnd: () => void
}): ReactElement => {
  const { nameOf, today } = workspace
  const waiting = daysWaiting(issue, today)
  const movedOn = lastMovedOn(issue)
  const blockers = blockersText(issue, workspace)
  return (
    <li
      className="card"
      draggable
      onClick={({ metaKey, ctrlKey }) => {
        if (metaKey || ctrlKey) {
          window.open(issueHref(issue.id), '_blank')
        } else {
          goTo(issueHref(issue.id))
        }
      }}
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', issue.id)
        event.dataTransfer.effectAllowed = 'move'
        onDragStart()
      }}
      onDragEnd={onDragEnd}
    >
      <button type="button" id={cardId(issue.id)}>
        {issue.title}
      </button>
      {place !== undefined && <small>{place}</small>}
      {issue.assigneeId === null ? (
        <small className="whose">
          <span>{issue.key}</span>{' '}
          <span className={isStarted(issue) ? 'unowned' : undefined}>No assignee</span>
        </small>
      ) : (
        <small className="whose">
          <span>{issue.key}</span> <span>{nameOf(issue.assigneeId)}</span>
        </small>
      )}
      {currentStatus(issue) === 'done' && movedOn !== null && (
        <small>Done {formatDay(movedOn, today)}</small>
      )}
      {waiting !== null && (
        <small className="waiting" data-status={currentStatus(issue)}>
          {waitingText(issue, waiting)}
        </small>
      )}
      {blockers !== '' && <small>{blockers}</small>}
    </li>
  )
}

/** How a project goes, in a line. A row only has the first signal, which says the most. */
export const ProjectState = ({
  planned,
  workspace,
  isShort = false,
  saysBlocked = false,
}: {
  planned: PlannedProject
  workspace: Workspace
  isShort?: boolean
  /** Not on the board of some people, where a blocked issue would look like theirs, and not in a
      folded row, which says it with what it hides. */
  saysBlocked?: boolean
}): ReactElement => {
  const { project, issues } = planned
  const { today } = workspace
  const { done, total } = progressOn(issues, today)
  const signals = signalsFor(planned, workspace).filter(
    ({ kind }) => saysBlocked || kind !== 'blocked',
  )
  return (
    <>
      <small>
        {total === 0 ? 'No issues yet' : `${done} of ${total} done`}
        {startText(project, today)}
        {project.finishedOn !== null && `, delivered ${formatDay(project.finishedOn, today)}`}
      </small>
      {project.finishedOn === null &&
        (areAllDone(issues) ? (
          <small>{ALL_DONE}</small>
        ) : (
          <Signals
            signals={isShort ? signals.slice(0, 1) : signals}
            today={today}
            projectId={project.id}
          />
        ))}
    </>
  )
}

/** What closes above a button would leave it above the screen, and the reader in another project. */
const keepInSight = (button: HTMLElement): void => {
  setTimeout(() => {
    button.scrollIntoView({ block: 'nearest' })
  })
}

/** "4 issues hidden, 1 blocked": what someone would miss in a folded row. */
const hiddenText = (issues: readonly Issue[]): string => {
  const blocked = inLane(issues, 'blocked').length
  return `${plural(issues.length, 'issue')} hidden${blocked > 0 ? `, ${blocked} blocked` : ''}`
}

type Folding = {
  isFolded: (projectId: string) => boolean
  fold: (projectId: string, isNow: boolean) => void
}

/** Which rows someone folded, in this browser. */
export const useFolded = (): Folding => {
  /** Slugs with a space in between. */
  const [folded, setFolded] = useRemembered('board folded', '')
  const slugs = folded.split(' ').filter((one) => one !== '')
  const isFolded = (projectId: string): boolean => slugs.includes(slugFor(projectId))
  const fold = (projectId: string, isNow: boolean): void => {
    const others = slugs.filter((one) => one !== slugFor(projectId))
    setFolded((isNow ? [...others, slugFor(projectId)] : others).join(' '))
  }
  return { isFolded, fold }
}

export type Board = {
  workspace: Workspace
  team: Team
  /** The columns, from left to right. */
  statuses: readonly Status[]
  issues: readonly Issue[]
  taker: Taker | null
  /** Next to the name of a column. */
  noteOf: (status: Status) => ReactNode
  /** The rows that show every issue to do. */
  long: readonly string[]
  onLong: (long: string[]) => void
}

const rowOf = ({ projectId }: Issue): string => projectId ?? SUPPORT_ROW

type CardDrag = {
  cardProps: (issue: Issue) => { onDragStart: () => void; onDragEnd: () => void }
  /** With a row, for a cell of it. Without one, for the whole column. */
  zoneProps: (
    status: Status,
    row?: string,
  ) => Record<'onDragOver' | 'onDragLeave' | 'onDrop', (event: DragEvent) => void> & {
    'data-target': true | undefined
  }
}

/** Where a card can go. It stays with its project, so only along its own row, or to the name of a column. */
const useCardDrag = ({ workspace, issues, taker }: Board): CardDrag => {
  const [dragged, setDragged] = useState<Issue | null>(null)
  const [target, setTarget] = useState<Status | null>(null)
  const cardProps: CardDrag['cardProps'] = (issue) => ({
    onDragStart: () => {
      setDragged(issue)
    },
    onDragEnd: () => {
      setDragged(null)
      setTarget(null)
    },
  })
  const zoneProps: CardDrag['zoneProps'] = (status, row) => ({
    onDragOver: (event) => {
      const isElsewhere = row !== undefined && dragged !== null && rowOf(dragged) !== row
      // Dropping a card in its own column would do nothing.
      if (isElsewhere || (dragged && currentStatus(dragged) === status)) {
        setTarget(null)
        return
      }
      event.preventDefault()
      setTarget(status)
    },
    onDragLeave: (event) => {
      if (hasLeft(event)) {
        setTarget(null)
      }
    },
    onDrop: (event) => {
      event.preventDefault()
      setTarget(null)
      const id = event.dataTransfer.getData('text/plain')
      const issue = issues.find((one) => one.id === id)
      if (issue) {
        void moveIssue(workspace, issue, status, taker)
      }
    },
    'data-target':
      (target === status && (row === undefined || (dragged !== null && row === rowOf(dragged)))) ||
      undefined,
  })
  return { cardProps, zoneProps }
}

const Cards = ({
  board: { workspace, long, onLong },
  drag,
  issues,
  row,
  placeOf,
}: {
  board: Board
  drag: CardDrag
  /** All with the same status. */
  issues: readonly Issue[]
  /** The one that they are all from, when there are others on the board. */
  row?: string
  /** For a card that has to name its project. */
  placeOf?: (issue: Issue) => string | undefined
}): ReactElement => {
  const isLong = row !== undefined && long.includes(row)
  const [first] = issues
  const isCut =
    row !== undefined &&
    first !== undefined &&
    currentStatus(first) === 'todo' &&
    issues.length > TODO_SHOWN + 1
  const next = issues[TODO_SHOWN]
  return (
    <>
      <ul>
        {(isCut && !isLong ? issues.slice(0, TODO_SHOWN) : issues).map((issue) => (
          <Card
            key={issue.id}
            issue={issue}
            place={placeOf?.(issue)}
            workspace={workspace}
            {...drag.cardProps(issue)}
          />
        ))}
      </ul>
      {isCut && (
        <button
          type="button"
          className="quiet"
          aria-expanded={isLong}
          onClick={({ currentTarget: button }) => {
            if (isLong) {
              keepInSight(button)
            }
            // The next issue comes where the button was.
            else if (next) {
              focusSoon(() => elementWithId(cardId(next.id)))
            }
            onLong(isLong ? long.filter((one) => one !== row) : [...long, row])
          }}
        >
          {isLong ? 'Show fewer' : `Show ${issues.length - TODO_SHOWN} more`}
        </button>
      )}
    </>
  )
}

const ColumnName = ({
  status,
  issues,
}: {
  status: Status
  issues: readonly Issue[]
}): ReactElement => (
  <>
    {STATUS_LABELS[status]} <span>{inLane(issues, status).length}</span>
  </>
)

/** Who is on support in a team, which a support row says next to its name. */
const SupportState = ({
  workspace: { periods, nameOf, today },
  team,
}: {
  workspace: Workspace
  team: Team
}): ReactElement | null => {
  if (team.supportPeople === 0) {
    return null
  }
  const own = periods.filter(({ teamId }) => teamId === team.id)
  const now = own
    .flatMap(({ turns }) => turns)
    .filter((turn) => turn.personIds.length > 0 && isWithin(today, turn))
  const people = now.flatMap(({ personIds, to }) =>
    personIds.map((id) => {
      // Someone can have the next turn too.
      const whole = supportOf(id, own).find((span) => isWithin(today, span))
      return { name: nameOf(id), until: formatDay(whole?.to ?? to, today) }
    }),
  )
  const [first] = people
  if (!first) {
    return <small>Nobody is on support today</small>
  }
  const names = listOf(people.map(({ name }) => name))
  return (
    <small>
      {people.every(({ until }) => until === first.until)
        ? `${names} ${people.length === 1 ? 'is' : 'are'} on support until ${first.until}`
        : `On support: ${listOf(people.map(({ name, until }) => `${name} until ${until}`))}`}
    </small>
  )
}

/** For a wide screen. */
export const ProjectRows = ({
  board,
  rows,
  folding,
}: {
  board: Board
  rows: readonly Row[]
  /** Not on the board of some people, so that they miss nothing. */
  folding: Folding | null
}): ReactElement => {
  const { workspace, team, statuses, issues, noteOf } = board
  const drag = useCardDrag(board)
  return (
    <div className="rows" data-columns={statuses.length}>
      <div className="names">
        {statuses.map((status) => (
          <h2 key={status} {...drag.zoneProps(status)}>
            <ColumnName status={status} issues={issues} />
          </h2>
        ))}
      </div>
      <div className="notes">
        {statuses.map((status) => (
          <div key={status} className="note" {...drag.zoneProps(status)}>
            {noteOf(status)}
          </div>
        ))}
      </div>
      {rows.map(({ planned, issues: own }) => {
        const id = planned?.project.id ?? SUPPORT_ROW
        const title = planned?.project.title ?? SUPPORT
        const isClosed = folding?.isFolded(id) ?? false
        const hidden = own.filter((one) => statuses.includes(currentStatus(one)))
        return (
          <section key={id} aria-label={title}>
            <div className="row-name">
              {folding && (
                <button
                  type="button"
                  className="fold"
                  aria-expanded={!isClosed}
                  aria-label={`Issues of ${title}`}
                  title={isClosed ? 'Unfold' : 'Fold'}
                  onClick={({ currentTarget: button }) => {
                    folding.fold(id, !isClosed)
                    keepInSight(button)
                  }}
                />
              )}
              <div>
                <h3>
                  {planned ? (
                    <a id={rowId(id)} href={projectHref(id)}>
                      {title}
                    </a>
                  ) : (
                    <span id={rowId(null)} tabIndex={-1}>
                      {title}
                    </span>
                  )}
                </h3>
                {planned ? (
                  <ProjectState
                    {...{ planned, workspace }}
                    isShort
                    saysBlocked={folding !== null && !isClosed}
                  />
                ) : (
                  <SupportState {...{ workspace, team }} />
                )}
                {isClosed && hidden.length > 0 && <small>{hiddenText(hidden)}</small>}
              </div>
            </div>
            {!isClosed && (
              <div className="cells">
                {statuses.map((status) => (
                  <div
                    key={status}
                    className="cell"
                    role="group"
                    aria-label={STATUS_LABELS[status]}
                    {...drag.zoneProps(status, id)}
                  >
                    <Cards board={board} drag={drag} issues={inLane(own, status)} row={id} />
                  </div>
                ))}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

/** On a narrow screen, one column shows at a time, and the buttons above lead to the others. */
export const Columns = ({
  board,
  rows,
  isOneProject,
  about,
  first,
}: {
  board: Board
  /** For a column that names the projects inside it. Otherwise each card does, or the page. */
  rows: readonly Row[] | null
  isOneProject: boolean
  /** Another text means other issues, so it opens again. */
  about: string
  /** The order in which to look for a column to open on, so that it is not an empty one. */
  first: readonly Status[]
}): ReactElement => {
  const { workspace, statuses, issues, noteOf } = board
  const drag = useCardDrag(board)
  const lanesRef = useRef<HTMLDivElement>(null)
  const linksRef = useRef<HTMLElement>(null)
  /** The one that a narrow screen shows. */
  const [column, setColumn] = useState<Status>('todo')
  const settledRef = useRef<Status>('todo')
  const pauseRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const showLane = (selector: string): void => {
    const lane = lanesRef.current?.querySelector<HTMLElement>(selector)
    lane?.parentElement?.scrollTo({ left: lane.offsetLeft - 16 })
  }
  /** A long column scrolls the page. The next one starts at its top, not in the empty space below. */
  const showTop = (): void => {
    const [links, lanes] = [linksRef.current, lanesRef.current]
    // On a wide screen, there are no buttons, and nothing to go back to.
    if (!lanes || !links || links.offsetHeight === 0) {
      return
    }
    const distance = lanes.getBoundingClientRect().top - links.getBoundingClientRect().bottom
    if (distance < 0) {
      window.scrollBy({ top: distance })
    }
  }
  const onLanesScroll = (): void => {
    const lanes = lanesRef.current
    if (!lanes) {
      return
    }
    const middle = lanes.offsetLeft + lanes.scrollLeft + lanes.clientWidth / 2
    const distanceOf = (lane: HTMLElement): number =>
      Math.abs(lane.offsetLeft + lane.offsetWidth / 2 - middle)
    const [nearest] = statuses
      .flatMap((status) => {
        const lane = lanes.querySelector<HTMLElement>(
          `section[data-status='${CSS.escape(status)}']`,
        )
        return lane ? { status, distance: distanceOf(lane) } : []
      })
      .toSorted((one, other) => one.distance - other.distance)
    if (!nearest) {
      return
    }
    setColumn(nearest.status)
    clearTimeout(pauseRef.current)
    pauseRef.current = setTimeout(() => {
      if (settledRef.current !== nearest.status) {
        showTop()
      }
      settledRef.current = nearest.status
    }, SCROLL_PAUSE_MS)
  }
  useEffect(() => {
    const links = linksRef.current
    const link = links?.querySelector<HTMLElement>('[aria-current]')
    if (link) {
      links?.scrollTo({ left: link.offsetLeft - 16 })
    }
  }, [column])
  const showFirst = useEffectEvent(() => {
    const status = first.find((one) => inLane(issues, one).length > 0)
    if (status !== undefined) {
      showLane(`section[data-status='${status}']`)
    }
  })
  useEffect(() => {
    showFirst()
  }, [about])

  const nameOfRow = (project: Project | undefined): string =>
    project ? `${project.title}${startText(project, workspace.today)}` : SUPPORT
  const placeOf = ({ projectId }: Issue): string =>
    nameOfRow(workspace.projects.find(({ project }) => project.id === projectId)?.project)
  return (
    <>
      <nav className="lane-links" aria-label="Columns" ref={linksRef}>
        {statuses.map((status) => (
          <button
            key={status}
            type="button"
            aria-current={status === column || undefined}
            onClick={() => {
              showLane(`section[data-status='${status}']`)
              showTop()
            }}
          >
            {STATUS_LABELS[status]} {inLane(issues, status).length}
          </button>
        ))}
      </nav>
      <div className="lanes" data-columns={statuses.length} ref={lanesRef} onScroll={onLanesScroll}>
        {statuses.map((status) => (
          <section
            key={status}
            aria-label={STATUS_LABELS[status]}
            data-status={status}
            {...drag.zoneProps(status)}
          >
            <h2>
              <ColumnName status={status} issues={issues} />
            </h2>
            <div className="note">{noteOf(status)}</div>
            {rows === null ? (
              <Cards
                board={board}
                drag={drag}
                issues={inLane(issues, status)}
                {...(!isOneProject && { placeOf })}
              />
            ) : (
              rows.map(({ planned, issues: own }) => {
                const cards = inLane(own, status)
                const id = planned?.project.id ?? SUPPORT_ROW
                return (
                  cards.length > 0 && (
                    <div key={id} className="group">
                      <h3>{nameOfRow(planned?.project)}</h3>
                      {!planned && <SupportState workspace={workspace} team={board.team} />}
                      <Cards board={board} drag={drag} issues={cards} row={id} />
                    </div>
                  )
                )
              })
            )}
          </section>
        ))}
      </div>
    </>
  )
}
