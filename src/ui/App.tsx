import { type ReactElement, type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { currentPeriod } from '../core/periods.ts'
import icon from '../icon.svg?inline'
import type { Services } from '../ports.ts'
import { BoardView, HIDE_DONE } from './BoardView.tsx'
import { ChangesView } from './History.tsx'
import { IssueDialog, IssuePage } from './IssueDialog.tsx'
import { cardId, rowId } from './Lanes.tsx'
import { isUndo, MessageContext, tabFor } from './parts.tsx'
import { takerOn } from './planChanges.ts'
import { PlanView } from './PlanView.tsx'
import { ProjectView } from './ProjectView.tsx'
import { ReportView } from './ReportView.tsx'
import {
  boardHref,
  elementWithId,
  fieldNamed,
  focusNext,
  focusSoon,
  goTo,
  isFirstVisit,
  parseRoute,
  planHref,
  projectHref,
  type Screen,
  slugFor,
  slugsIn,
  SOURCES_HREF,
  teamHref,
  useBehind,
  useHasBehind,
  useHash,
  visit,
} from './route.ts'
import { connectText, FirstSource, sourcesText, SourcesView } from './SourcesView.tsx'
import type { Freed } from './SuggestDialog.tsx'
import { firstPeriodName, NewTeamDialog, NewTeamForm } from './TeamDialogs.tsx'
import { TeamView } from './TeamView.tsx'
import { ThemeSwitch } from './ThemeSwitch.tsx'
import { useDialog } from './useDialog.ts'
import { type Selection, useSelection } from './useSelection.ts'
import { type Notice, useWorkspace, type Workspace } from './useWorkspace.ts'

/** Long enough to reach "Undo" with a keyboard or a screen reader. */
const NOTICE_MS = 20_000
/** Long enough to read, for a message with nothing to do. */
const SHORT_NOTICE_MS = 6000

/** Long names in quotes take too much room on a phone. */
const shorten = (text: string): string => text.replaceAll(/“([^”]{48})[^”]{4,}”/gu, '“$1…”')

const Toast = ({
  notice,
  hash,
  dialog,
  onDone,
}: {
  notice: Notice | null
  hash: string
  /** The one that is open. */
  dialog: HTMLElement | null
  onDone: () => void
}): ReactElement => {
  const ref = useRef<HTMLDivElement>(null)
  const href = notice?.link?.href
  const hrefRef = useRef(href)
  useEffect(() => {
    hrefRef.current = href
  }, [href])
  // Someone can also get there without the link of the message.
  useEffect(() => {
    if (hrefRef.current === hash) {
      onDone()
    }
  }, [hash, onDone])
  useEffect(() => {
    if (!notice) {
      return
    }
    // Shown again for each notice, so it is also visible above a dialog that is open.
    const popover = ref.current
    // Its dialog can close in the same moment. Then this runs again for the page itself.
    if (popover?.isConnected !== true) {
      return
    }
    popover.showPopover()
    return () => {
      popover.hidePopover()
    }
  }, [notice, dialog])
  // From when it was said, also when dialogs open and close in the meantime.
  useEffect(() => {
    if (!notice || notice.stays) {
      return
    }
    const timer = setTimeout(onDone, notice.undo || notice.link ? NOTICE_MS : SHORT_NOTICE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [notice, onDone])
  useEffect(() => {
    const undo = notice?.undo
    if (!undo) {
      return
    }
    const onKey = (event: KeyboardEvent): void => {
      const { target } = event
      if (!isUndo(event)) {
        return
      }
      // In a field, the browser undoes the typing.
      const fields = 'textarea, input:not([type="checkbox"]), [contenteditable="true"]'
      if (target instanceof Element && target.matches(fields)) {
        return
      }
      event.preventDefault()
      void undo()
    }
    globalThis.addEventListener('keydown', onKey)
    return () => {
      globalThis.removeEventListener('keydown', onKey)
    }
  }, [notice])
  const message = (
    <div ref={ref} className="toast" role="status" popover="manual">
      {notice && (
        <p>
          <span>{shorten(notice.text)}</span>
          {notice.undo && (
            <button type="button" onClick={() => void notice.undo?.()}>
              Undo
            </button>
          )}
          {notice.link && (notice.link.href !== hash || notice.link.field !== undefined) && (
            <a
              href={notice.link.href}
              {...tabFor(notice.link.href)}
              onClick={(event) => {
                const field = notice.link?.field
                if (href === hash) {
                  // The field is on this screen.
                  event.preventDefault()
                  fieldNamed(field ?? '')?.focus()
                } else {
                  focusNext(field)
                }
                onDone()
              }}
            >
              {notice.link.text}
            </a>
          )}
          <button
            type="button"
            className="dismiss"
            aria-label="Close this message"
            onClick={onDone}
          >
            ×
          </button>
        </p>
      )}
    </div>
  )
  return dialog ? createPortal(message, dialog) : message
}

/** Which team, and the three screens. A project belongs to the plan, so its page keeps "Plan" marked. */
const TopBar = ({
  hash,
  screen: { view },
  workspace,
  selection: { team, period, by, who },
}: {
  hash: string
  screen: Screen
  workspace: Workspace
  selection: Selection
}): ReactElement => {
  const { teams, periods, today } = workspace
  const [dialog, setDialog] = useDialog<'team'>(hash)
  const links: { label: string; href: string; views: Screen['view'][] }[] = [
    {
      label: 'Plan',
      href: planHref(period.id, by),
      views: ['plan', 'changes', 'report', 'project'],
    },
    {
      label: 'Board',
      href: boardHref(team.id, { who: slugsIn(who) }),
      views: ['board', 'issues', 'issue'],
    },
    { label: 'Team', href: teamHref(team.id), views: ['team'] },
  ]
  const showTeam = (teamId: string): void => {
    const current = currentPeriod(
      periods.filter((one) => one.teamId === teamId),
      today,
    )
    if (!current) {
      return
    }
    if (view === 'team') {
      goTo(teamHref(teamId))
    } else if (['board', 'issues', 'issue'].includes(view)) {
      goTo(boardHref(teamId))
    } else {
      goTo(planHref(current.id, by))
    }
  }
  return (
    <>
      <select
        aria-label="Team"
        value={team.id}
        onChange={(event) => {
          if (event.target.value === '') {
            setDialog('team')
          } else {
            showTeam(event.target.value)
          }
        }}
      >
        {teams.map((one) => (
          <option key={one.id} value={one.id}>
            {one.name}
          </option>
        ))}
        <option value="">New team…</option>
      </select>
      <nav aria-label="Main">
        {links.map(({ label, href, views }) => (
          <a key={label} href={href} aria-current={views.includes(view) ? 'page' : undefined}>
            {label}
          </a>
        ))}
      </nav>
      {dialog === 'team' && (
        <NewTeamDialog
          workspace={workspace}
          onClose={() => {
            setDialog(null)
          }}
        />
      )}
    </>
  )
}

const FirstTeam = ({ workspace }: { workspace: Workspace }): ReactElement => {
  useEffect(() => {
    focusSoon('name')
  }, [])
  return (
    <main className="page first">
      <h1>Create your first team</h1>
      <p>
        Then add its people, and put the projects they work on in order. It plans by quarter,
        starting with {firstPeriodName(workspace)}, and you can change those dates on the Plan page.
      </p>
      <NewTeamForm workspace={workspace} />
    </main>
  )
}

const titleFor = (screen: Screen, workspace: Workspace, { team, period }: Selection): string => {
  if (screen.view === 'team') {
    return team.name
  }
  if (screen.view === 'sources') {
    return 'Sources'
  }
  if (screen.view === 'plan') {
    return `${period.name}, ${team.name}`
  }
  if (screen.view === 'changes') {
    return `What changed in ${period.name}, ${team.name}`
  }
  if (screen.view === 'report') {
    return `Report on ${period.name}, ${team.name}`
  }
  const project = workspace.projects.find((one) => slugFor(one.project.id) === screen.slug)?.project
  if (screen.view === 'project') {
    return project?.title ?? 'Unknown project'
  }
  return project && screen.view === 'issues' ? `Board, ${project.title}` : `Board, ${team.name}`
}

const Missing = ({
  what,
  selection,
  one,
}: {
  what: 'project' | 'issue'
  selection: Selection
  /** What people call a source. */
  one: string
}): ReactElement => (
  <main className="page">
    <h1>This {what} is not here</h1>
    <p>It was canceled or deleted, or its {one} is not one of your sources.</p>
    <p>
      <a href={SOURCES_HREF}>See the sources</a> or{' '}
      <a href={planHref(selection.period.id, selection.by)}>go to the plan</a>
    </p>
  </main>
)

const Content = ({
  screen,
  workspace,
  selection,
}: {
  /** An issue has a page of its own. */
  screen: Exclude<Screen, { view: 'issue' }>
  workspace: Workspace
  selection: Selection
}): ReactElement => {
  // It stays while someone goes from the suggestion to a project and back.
  const [freed, setFreed] = useState<readonly Freed[]>([])
  const shared = { workspace, selection }
  if (screen.view === 'team') {
    return <TeamView {...shared} />
  }
  if (screen.view === 'sources') {
    return <SourcesView workspace={workspace} />
  }
  if (screen.view === 'board') {
    return <BoardView {...shared} screen={screen} taker={takerOn(screen, workspace)} />
  }
  if (screen.view === 'plan') {
    return <PlanView {...shared} freed={freed} onFree={setFreed} />
  }
  if (screen.view === 'changes' || screen.view === 'report') {
    const View = screen.view === 'changes' ? ChangesView : ReportView
    return <View {...shared} since={screen.since} />
  }
  const found = workspace.projects.find(({ project }) => slugFor(project.id) === screen.slug)
  if (!found) {
    return <Missing what="project" selection={selection} one={workspace.sourceStore.one} />
  }
  return screen.view === 'project' ? (
    <ProjectView {...shared} planned={found} />
  ) : (
    <BoardView {...shared} screen={screen} taker={takerOn(screen, workspace)} />
  )
}

const Page = ({
  about,
  bar,
  hash,
  workspace,
  children,
}: {
  about: ReactNode
  bar?: ReactNode
  hash?: string
  workspace?: Workspace
  children: ReactNode
}): ReactElement => (
  <>
    <header className="top">
      <strong>
        <img src={icon} alt="" />
        Plankeeper
      </strong>
      {bar}
      {about !== null && <small>{about}</small>}
      <p className="where">
        {workspace && workspace.sources.length > 0 && (
          <a
            href={SOURCES_HREF}
            title="Where the issues come from"
            aria-current={hash === SOURCES_HREF ? 'page' : undefined}
          >
            {sourcesText(workspace)}
          </a>
        )}
        <ThemeSwitch />
      </p>
    </header>
    {children}
  </>
)

/** The browser would leave the tool to open a file that someone drops next to a text. */
const useNoFileDrops = (): void => {
  useEffect(() => {
    const keep = (event: DragEvent): void => {
      if (event.dataTransfer?.types.includes('Files') === true) {
        event.preventDefault()
      }
    }
    globalThis.addEventListener('dragover', keep)
    globalThis.addEventListener('drop', keep)
    return () => {
      globalThis.removeEventListener('dragover', keep)
      globalThis.removeEventListener('drop', keep)
    }
  }, [])
}

const Loaded = ({
  hash,
  workspace,
  about,
  sampleHref,
}: {
  hash: string
  workspace: Workspace
  about: ReactNode
  sampleHref: string | null
}): ReactElement => {
  useNoFileDrops()
  const route = parseRoute(hash)
  // An issue opens above the screen that it was opened from.
  const behind = useBehind()
  const hasBehind = useHasBehind()
  const found =
    route.view === 'issue'
      ? [
          ...workspace.projects.flatMap((planned) =>
            planned.issues.map((issue) => ({ planned, issue })),
          ),
          ...workspace.support.map((issue) => ({ planned: null, issue })),
        ].find(({ issue }) => slugFor(issue.id) === route.slug)
      : undefined
  const screen = parseRoute(behind ?? hash)
  const selection = useSelection(screen, workspace)
  const isEmpty = workspace.sources.length === 0
  const title = isEmpty
    ? connectText(workspace)
    : (found?.issue.title ??
      (selection
        ? titleFor(screen, workspace, selection)
        : screen.view === 'sources'
          ? 'Sources'
          : 'Create your first team'))
  // The other views of the same plan, and of the same board, keep the place on the page.
  const place = screen.view === 'plan' ? screen.view : `${screen.view} ${screen.slug ?? ''}`

  useEffect(() => {
    document.title = `${title} · Plankeeper`
  }, [title])
  useEffect(() => {
    if (isFirstVisit()) {
      window.scrollTo(0, 0)
    }
  }, [place])
  useEffect(visit, [hash])

  /** Once it is canceled or deleted. */
  const leaveIssue = (): void => {
    if (hasBehind) {
      closeIssue(true)
    } else if (found) {
      goTo(
        found.planned ? projectHref(found.planned.project.id) : boardHref(selection?.team.id ?? ''),
      )
    }
  }
  const closeIssue = (isGone = false): void => {
    if (!found) {
      return
    }
    const { issue, planned } = found
    // Its card can be in another lane now, where it is a new element.
    focusNext(() => {
      const card = isGone ? null : elementWithId(cardId(issue.id))
      card?.scrollIntoView({ block: 'nearest', inline: 'center' })
      // It can be out of sight: finished and hidden, in a folded row, or behind "Show more".
      // What is not on screen does not take the focus, and the page stays where it is.
      const places = [
        card,
        elementWithId(rowId(planned?.project.id ?? null)),
        fieldNamed(HIDE_DONE),
        document.querySelector<HTMLElement>('.issues button'),
      ]
      for (const element of places) {
        element?.focus({ preventScroll: true })
        if (element && document.activeElement === element) {
          break
        }
      }
      return null
    })
    globalThis.history.back()
  }
  const frame = { about, hash, workspace }
  if (isEmpty || !selection) {
    return (
      <Page {...frame}>
        {isEmpty ? (
          <FirstSource workspace={workspace} sampleHref={sampleHref} />
        ) : screen.view === 'sources' ? (
          <SourcesView workspace={workspace} />
        ) : (
          <FirstTeam workspace={workspace} />
        )}
      </Page>
    )
  }
  const shared = { screen, workspace, selection }
  return (
    <Page {...frame} bar={<TopBar hash={hash} {...shared} />}>
      {!found && route.view === 'issue' ? (
        <Missing what="issue" selection={selection} one={workspace.sourceStore.one} />
      ) : screen.view !== 'issue' ? (
        <Content {...shared} screen={screen} />
      ) : (
        found && (
          <IssuePage
            key={found.issue.id}
            {...found}
            team={selection.team}
            workspace={workspace}
            onClose={
              hasBehind
                ? () => {
                    closeIssue()
                  }
                : null
            }
            onGone={leaveIssue}
          />
        )
      )}
      {found && behind !== null && (
        <IssueDialog
          key={found.issue.id}
          {...found}
          team={selection.team}
          taker={takerOn(screen, workspace)}
          workspace={workspace}
          onClose={() => {
            closeIssue()
          }}
          onGone={leaveIssue}
        />
      )}
    </Page>
  )
}

export const App = ({
  services,
  notice: about = null,
  sampleHref = null,
}: {
  services: Services
  /** A short text at the top of every page. It can have links. */
  notice?: ReactNode
  /** Where someone can look around without a tracker. */
  sampleHref?: string | null
}): ReactElement => {
  const { workspace, failed, notice, dismiss } = useWorkspace(services)
  const hash = useHash()
  const [dialog, setDialog] = useState<HTMLElement | null>(null)
  return (
    <MessageContext value={setDialog}>
      {workspace ? (
        <Loaded hash={hash} workspace={workspace} about={about} sampleHref={sampleHref} />
      ) : (
        <Page about={about}>
          <main className="page">
            <p>{failed ? 'The plan could not be loaded. Reload the page.' : 'Loading the plan…'}</p>
          </main>
        </Page>
      )}
      <Toast notice={notice} hash={hash} dialog={dialog} onDone={dismiss} />
    </MessageContext>
  )
}
