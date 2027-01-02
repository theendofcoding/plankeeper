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
import { type Day, formatDay } from '../core/day.ts'
import {
  currentStatus,
  type Issue,
  lastMovedOn,
  type PlannedProject,
  type Project,
  type Status,
  STATUS_LABELS,
} from '../core/model.ts'
import { projectState } from '../core/planning.ts'
import { areAllDone, progressOn } from '../core/progress.ts'
import { signalsFor } from '../core/signals.ts'
import { ALL_DONE } from './ByPriority.tsx'
import { blockersText, hasLeft, plural, Signals, waitingText } from './parts.tsx'
import { moveIssue, type Taker } from './planChanges.ts'
import { elementWithId, focusSoon, goTo, issueHref, projectHref, slugFor } from './route.ts'
import { useRemembered } from './useRemembered.ts'
import type { Workspace } from './useWorkspace.ts'

/** After this, a finger that swipes to another column is done. */
const SCROLL_PAUSE_MS = 150
/** Of a project among others. The rest of its issues to do would push the next project off the screen. */
const TODO_SHOWN = 5

/** A project, with those of its issues that are on the board. */
export type Row = { planned: PlannedProject; issues: Issue[] }

/** For a project that is on the board before it starts, without its issues to do. */
const startText = (project: Project, today: Day): string => {
  if (projectState(project, today) !== 'not-started') {
    return ''
  }
  return project.startOn === null
    ? ', not started yet'
    : `, starts ${formatDay(project.startOn, today)}`
}

export const rowId = (projectId: string): string => `row ${projectId}`
export const cardId = (issueKey: string): string => `card ${issueKey}`

const Card = ({
  issue,
  project,
  workspace: { nameOf, projects, today },
  onDragStart,
  onDragEnd,
}: {
  issue: Issue
  /** Only when the board does not say it another way. */
  project: Project | undefined
  workspace: Workspace
  onDragStart: () => void
  onDragEnd: () => void
}): ReactElement => {
  const waiting = daysWaiting(issue, today)
  const movedOn = lastMovedOn(issue)
  const blockers = blockersText(issue, projects)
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
      {project && (
        <small>
          {project.title}
          {startText(project, today)}
        </small>
      )}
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
  /** The columns, from left to right. */
  statuses: readonly Status[]
  issues: readonly Issue[]
  taker: Taker | null
  /** Next to the name of a column. */
  noteOf: (status: Status) => ReactNode
  /** The projects that show every issue to do. */
  long: readonly string[]
  onLong: (long: string[]) => void
}

type CardDrag = {
  cardProps: (issue: Issue) => { onDragStart: () => void; onDragEnd: () => void }
  /** With a project, for the cell of its row. Without one, for the whole column. */
  zoneProps: (
    status: Status,
    projectId?: string,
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
  const zoneProps: CardDrag['zoneProps'] = (status, projectId) => ({
    onDragOver: (event) => {
      const isElsewhere =
        projectId !== undefined && dragged !== null && dragged.projectId !== projectId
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
      (target === status && (projectId === undefined || projectId === dragged?.projectId)) ||
      undefined,
  })
  return { cardProps, zoneProps }
}

const Cards = ({
  board: { workspace, long, onLong },
  drag,
  issues,
  projectId,
  projectOf,
}: {
  board: Board
  drag: CardDrag
  /** All with the same status. */
  issues: readonly Issue[]
  /** The one that they are all from, when there are others on the board. */
  projectId?: string
  /** For a card that has to name its project. */
  projectOf?: (issue: Issue) => Project | undefined
}): ReactElement => {
  const isLong = projectId !== undefined && long.includes(projectId)
  const [first] = issues
  const isCut =
    projectId !== undefined &&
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
            project={projectOf?.(issue)}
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
            onLong(isLong ? long.filter((one) => one !== projectId) : [...long, projectId])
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
  const { workspace, statuses, issues, noteOf } = board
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
        const { id, title } = planned.project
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
                  <a id={rowId(id)} href={projectHref(id)}>
                    {title}
                  </a>
                </h3>
                <ProjectState
                  {...{ planned, workspace }}
                  isShort
                  saysBlocked={folding !== null && !isClosed}
                />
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
                    <Cards board={board} drag={drag} issues={inLane(own, status)} projectId={id} />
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

  const projectOf = ({ projectId }: Issue): Project | undefined =>
    workspace.projects.find(({ project }) => project.id === projectId)?.project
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
                {...(!isOneProject && { projectOf })}
              />
            ) : (
              rows.map(({ planned: { project }, issues: own }) => {
                const cards = inLane(own, status)
                return (
                  cards.length > 0 && (
                    <div key={project.id} className="group">
                      <h3>
                        {project.title}
                        {startText(project, workspace.today)}
                      </h3>
                      <Cards board={board} drag={drag} issues={cards} projectId={project.id} />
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
