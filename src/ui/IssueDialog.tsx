import { type ReactElement, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { daysWaiting } from '../core/board.ts'
import { formatMoment } from '../core/day.ts'
import {
  currentStatus,
  type Issue,
  type PlannedProject,
  STATUS_LABELS,
  STATUSES,
  type Team,
} from '../core/model.ts'
import { byPriority, projectState } from '../core/planning.ts'
import { draftOf, forgetDraft, keepDraft, newImagesIn } from './drafts.ts'
import { Icon } from './Icon.tsx'
import {
  AddButton,
  Checkbox,
  Dialog,
  Field,
  Key,
  NOT_BLANK,
  openSource,
  PersonSelect,
  readForm,
  SourceSelect,
  teamFirst,
  useFocusAfter,
  usualSource,
  waitingText,
} from './parts.tsx'
import {
  addIssue,
  assignIssue,
  changeProject,
  moveIssue,
  noticeWithout,
  type Taker,
} from './planChanges.ts'
import { Relations } from './Relations.tsx'
import { Removal } from './Removal.tsx'
import { projectHref, showWhole } from './route.ts'
import { TextEditor } from './TextEditor.tsx'
import { Texts } from './Texts.tsx'
import { noChange, type Workspace } from './useWorkspace.ts'

/** Grows with its text, unlike an input. It saves when the person leaves it. */
const TitleField = ({ issue, workspace: { tracker, run } }: Shared): ReactElement => {
  const ref = useRef<HTMLTextAreaElement>(null)
  const { id, title } = issue
  /** The title that the field had last without the person. */
  const shownRef = useRef(title)
  useLayoutEffect(() => {
    // Someone else can change it too, but not what a person is typing.
    if (ref.current?.value !== shownRef.current) {
      return
    }
    ref.current.value = title
    shownRef.current = title
  }, [title])
  return (
    <textarea
      ref={ref}
      className="issue-title"
      aria-label="Title"
      rows={1}
      defaultValue={title}
      onKeyDown={(event) => {
        const field = event.currentTarget
        if (event.key === 'Escape' && field.value !== title) {
          // It takes back what was typed. The next one closes the issue.
          event.preventDefault()
          field.value = title
          shownRef.current = title
        }
        if (event.key !== 'Enter') {
          return
        }
        event.preventDefault()
        // That saves it, and the keyboard goes on from here.
        field.closest<HTMLElement>('.issue')?.focus()
      }}
      onBlur={({ currentTarget }) => {
        const { value } = currentTarget
        // Someone can paste a title of several lines.
        const next = value.replaceAll(/\s+/gu, ' ').trim()
        currentTarget.value = next === '' ? title : next
        shownRef.current = currentTarget.value
        if (next === '' || next === title || value === title) {
          return
        }
        void run(async () => tracker.updateIssue(id, { title: next }), {
          notice: {
            text: `Renamed it to “${next}”.`,
            undo: async () => run(async () => tracker.updateIssue(id, { title })),
          },
        })
      }}
    />
  )
}

type Shared = { issue: Issue; workspace: Workspace }

const NO_PROJECT = 'None (support)'
/** As the value of an option, where an empty one means that nobody has chosen yet. */
const FOR_SUPPORT = 'support'

/** The projects that someone can add work to, with those of this team first. */
const openProjects = (
  { projects }: Workspace,
  team: Team,
  projectId: string | null,
): PlannedProject[] => {
  const isOther = ({ period }: PlannedProject): boolean =>
    period !== null && period.teamId !== team.id
  return byPriority(projects)
    .filter(({ project }) => project.finishedOn === null || project.id === projectId)
    .toSorted((one, other) => Number(isOther(one)) - Number(isOther(other)))
}

const ProjectSelect = ({ issue, team, workspace }: Shared & { team: Team }): ReactElement => {
  const { sources, sourceStore } = workspace
  // Only the sources are searched for support. From another place, it would be out of sight.
  const isInSource = sources.some(
    (one) => !one.isLost && one.id === sourceStore.sourceIdOf(issue.id),
  )
  return (
    <Field label="Project">
      <select
        name="project"
        value={issue.projectId ?? ''}
        onChange={({ target: { value } }) =>
          void changeProject(workspace, issue, value === '' ? null : value)
        }
      >
        {(issue.projectId === null || (team.supportPeople > 0 && isInSource)) && (
          <option value="">{NO_PROJECT}</option>
        )}
        {openProjects(workspace, team, issue.projectId).map(({ project }) => (
          <option key={project.id} value={project.id}>
            {project.title}
          </option>
        ))}
      </select>
    </Field>
  )
}

/** Everything about one issue, for the dialog and the page. */
const IssueView = ({
  issue,
  planned,
  team,
  taker,
  workspace,
}: Shared & {
  /** `null` for a support issue. */
  planned: PlannedProject | null
  team: Team
  taker: Taker | null
}): ReactElement => {
  const { people, today } = workspace
  const waiting = daysWaiting(issue, today)
  return (
    // The content has the focus first, and not the link that leaves this page.
    <div className="issue" tabIndex={-1} data-first>
      <TitleField issue={issue} workspace={workspace} />
      <aside aria-label="Details">
        <Field label="Status">
          <select
            value={currentStatus(issue)}
            onChange={(event) => {
              const to = STATUSES.find((status) => status === event.target.value)
              if (to !== undefined) {
                void moveIssue(workspace, issue, to, taker)
              }
            }}
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
        <PersonSelect
          label="Assignee"
          name="assignee"
          value={issue.assigneeId}
          people={teamFirst(people, team)}
          onChange={(assigneeId) => void assignIssue(workspace, issue, assigneeId)}
        />
        <div className="of-project">
          <ProjectSelect issue={issue} team={team} workspace={workspace} />
          {planned && <a href={projectHref(planned.project.id)}>Open project</a>}
        </div>
        {waiting !== null && (
          <small className="waiting" data-status={currentStatus(issue)}>
            {waitingText(issue, waiting)}
          </small>
        )}
        <small>
          Added <time dateTime={issue.createdAt}>{formatMoment(issue.createdAt, today)}</time>
        </small>
      </aside>
      <div className="issue-texts">
        <Texts kind="issue" of={issue} team={team} workspace={workspace}>
          <Relations of={issue} workspace={workspace} />
        </Texts>
      </div>
    </div>
  )
}

type Props = Parameters<typeof IssueView>[0] & {
  /** Goes to another screen, for one that is canceled or deleted. */
  onGone: () => void
}

const IssueRemoval = ({
  issue,
  planned,
  workspace,
  onGone,
}: Omit<Props, 'team' | 'taker'>): ReactElement => (
  <Removal
    kind="issue"
    of={issue}
    isOver={currentStatus(issue) === 'done'}
    effect={noticeWithout(issue, planned, workspace)}
    workspace={workspace}
    onLeave={onGone}
  />
)

/** Between the whole page, and a window above the screen that it was opened from. */
const SizeButton = ({ isWhole }: { isWhole: boolean }): ReactElement => {
  const label = isWhole ? 'Leave full page' : 'Full page'
  return (
    <button
      type="button"
      className="quiet square"
      aria-label={label}
      title={label}
      onClick={() => {
        showWhole(!isWhole)
      }}
    >
      <Icon
        lines={
          isWhole
            ? 'M4 14h6v6M10 14l-7 7M20 10h-6V4M14 10l7-7'
            : 'M15 3h6v6M21 3l-7 7M3 21l7-7M9 21H3v-6'
        }
      />
    </button>
  )
}

/** Above the screen that it was opened from. */
export const IssueDialog = ({
  onClose,
  onGone,
  ...props
}: Props & { onClose: () => void }): ReactElement => (
  <Dialog
    title={props.issue.title}
    className="wide"
    header={<Key of={props.issue} workspace={props.workspace} />}
    actions={
      <>
        <IssueRemoval {...props} onGone={onGone} />
        <SizeButton isWhole={false} />
      </>
    }
    onClose={onClose}
  >
    <IssueView {...props} />
  </Dialog>
)

/** For someone who follows a link to it, or wants more room. */
export const IssuePage = ({
  onClose,
  onGone,
  ...props
}: Omit<Props, 'taker'> & {
  /** For someone who opened it from another screen. */
  onClose: (() => void) | null
}): ReactElement => {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-first]')?.focus({ preventScroll: true })
  }, [])
  return (
    <main ref={ref} className="page issue-page">
      <h1 className="unseen">{props.issue.title}</h1>
      <header>
        <Key of={props.issue} workspace={props.workspace} />
        <IssueRemoval {...props} onGone={onGone} />
        {onClose && (
          <>
            <SizeButton isWhole />
            <button type="button" className="quiet" onClick={onClose}>
              Close
            </button>
          </>
        )}
      </header>
      <IssueView {...props} taker={null} />
    </main>
  )
}

/** A new issue that was not added is still there the next time, for the same project or, from a board with several, for any of them. */
const newIssueKeys = (page: string): { title: string; description: string } => ({
  title: `${page} new issue title`,
  description: `${page} new issue description`,
})

/** A new issue, in one of these projects, or for support. */
export const NewIssueDialog = ({
  projects,
  canBeSupport = false,
  assigneeId = null,
  whyNotHere,
  team,
  workspace,
  onAdded,
  onClose,
}: {
  projects: readonly PlannedProject[]
  /** Whether it can also be a support issue, without a project. */
  canBeSupport?: boolean
  /** Whose board it is, if it is someone's. */
  assigneeId?: string | null
  /** Why the board does not show an issue for this person, or for nobody. Otherwise `null`. */
  whyNotHere?: (assigneeId: string | null, projectId: string | null) => string | null
  team: Team
  workspace: Workspace
  onAdded?: (projectId: string | null) => void
  onClose: () => void
}): ReactElement => {
  const only = !canBeSupport && projects.length === 1 ? projects[0]?.project : undefined
  const [keys] = useState(() => newIssueKeys(only?.id ?? 'board'))
  const [who, setWho] = useState(assigneeId)
  const [isSaving, setIsSaving] = useState(false)
  /** Whether it stays open for the next one, and how many times it has started again. */
  const [isMore, setIsMore] = useState(false)
  const [round, setRound] = useState(0)
  const startNext = (): void => {
    setRound((before) => before + 1)
  }
  const formRef = useFocusAfter<HTMLFormElement>(
    isSaving,
    draftOf(keys.title) === undefined ? '[name=title]' : '.primary',
  )
  // The next one starts with its title, also when the button for the one before has the focus.
  useEffect(() => {
    if (round > 0) {
      formRef.current?.querySelector<HTMLElement>('[name=title]')?.focus()
    }
  }, [round, formRef])
  /** `null` for support, and `undefined` until someone chooses. */
  const [chosenId, setChosenId] = useState<string | null | undefined>(
    projects.length === 0 ? null : projects.length === 1 ? projects[0]?.project.id : undefined,
  )
  const chosen = projects.find(({ project }) => project.id === chosenId)?.project
  const isChosen = chosenId === null || chosen !== undefined
  /** Until someone chooses one, an issue goes where its project is, or most of those of the team. */
  const [asked, setAsked] = useState<string | null>(null)
  const sourceId =
    openSource(workspace.sources, asked ?? chosen?.sourceId ?? usualSource(workspace, team.id))
      ?.id ?? ''
  const remind = (): void => {
    if (Object.values(keys).every((key) => draftOf(key) === undefined)) {
      return
    }
    void workspace.run(noChange, {
      notice: {
        text: `Your new issue${only ? ` for “${only.title}”` : ''} is not added yet. Its text is still there when you add one.`,
      },
    })
  }
  const remindRef = useRef(remind)
  useEffect(() => {
    remindRef.current = remind
  })
  // Going to another place, with the link of a message for example, closes it too.
  const [place] = useState(globalThis.location.hash)
  useEffect(
    () => () => {
      if (globalThis.location.hash !== place) {
        remindRef.current()
      }
    },
    [place],
  )
  return (
    <Dialog
      title="Add an issue"
      className="grows"
      onClose={() => {
        onClose()
        remind()
      }}
    >
      <form
        // What someone types now would not be in what is saved.
        inert={isSaving}
        ref={formRef}
        onSubmit={(event) => {
          event.preventDefault()
          // The keys can ask for it twice.
          if (!isChosen || isSaving) {
            return
          }
          const form = event.currentTarget
          const title = readForm(form)('title')
          const description = draftOf(keys.description) ?? ''
          // From here, someone can close this and start another one.
          forgetDraft(keys.title)
          forgetDraft(keys.description)
          const projectId = chosen?.id ?? null
          void addIssue(workspace, projectId, {
            title,
            description,
            images: newImagesIn(description),
            sourceId,
            assigneeId: who,
            whyNotHere: whyNotHere?.(who, projectId) ?? null,
          }).then((outcome) => {
            if (outcome === 'saved') {
              onAdded?.(projectId)
              // Someone can have closed it, and opened a new one.
              if (!isMore && form.isConnected) {
                onClose()
              }
              return
            }
            // Someone can be writing another one by now.
            const isFree = Object.values(keys).every((key) => draftOf(key) === undefined)
            if (isFree) {
              keepDraft(keys.title, title)
              keepDraft(keys.description, description)
            }
            if (!isMore) {
              setIsSaving(false)
            } else if (isFree) {
              startNext()
            }
          })
          // The next one does not wait for this one.
          if (isMore) {
            startNext()
          } else {
            setIsSaving(true)
          }
        }}
      >
        <Field label="Title">
          <input
            key={round}
            name="title"
            required
            pattern={NOT_BLANK}
            maxLength={256}
            defaultValue={draftOf(keys.title)}
            onChange={(event) => {
              keepDraft(keys.title, event.target.value)
            }}
            data-first
          />
        </Field>
        <div className="field">
          <span aria-hidden="true">Description (optional)</span>
          <TextEditor
            key={round}
            label="Description"
            draftKey={keys.description}
            team={team}
            workspace={workspace}
          />
        </div>
        {!only && (
          <Field
            label={
              projects.length > 0 &&
              projects.every(({ project }) => projectState(project, workspace.today) === 'active')
                ? 'Started project'
                : 'Project'
            }
          >
            <select
              name="project"
              required
              value={chosenId === null ? FOR_SUPPORT : (chosenId ?? '')}
              onChange={({ target: { value } }) => {
                setChosenId(value === FOR_SUPPORT ? null : value)
              }}
            >
              <option value="" disabled>
                Choose a project
              </option>
              {canBeSupport && <option value={FOR_SUPPORT}>{NO_PROJECT}</option>}
              {projects.map(({ project }) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="pair">
          <PersonSelect
            label="Assignee"
            value={who}
            people={teamFirst(workspace.people, team)}
            onChange={setWho}
          />
          <SourceSelect
            workspace={workspace}
            value={sourceId}
            isWaiting={!isChosen}
            onChange={setAsked}
          />
        </div>
        <div className="sticky with-choice">
          <AddButton isSaving={isSaving}>Add issue</AddButton>
          <Checkbox label="Add another" checked={isMore} onChange={setIsMore} />
        </div>
      </form>
    </Dialog>
  )
}
