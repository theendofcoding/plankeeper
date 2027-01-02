/** Small pieces that more than one screen uses. */
import {
  type ComponentProps,
  createContext,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { type Day, formatDay, isWithin, type Span } from '../core/day.ts'
import {
  currentStatus,
  type Issue,
  type Period,
  type PeriodLength,
  type Person,
  type PlannedProject,
  type Project,
  type ProjectPlan,
  shortName,
  type Source,
  STATUS_LABELS,
  type Team,
} from '../core/model.ts'
import type { Progress } from '../core/progress.ts'
import { openBlockers } from '../core/relations.ts'
import type { Signal } from '../core/signals.ts'
import type { Finish, Overload, Shortage } from '../core/staffing.ts'
import { supportOf, timeOffOf } from '../core/team.ts'
import type { Wait } from '../core/waiting.ts'
import { Icon } from './Icon.tsx'
import {
  fieldNamed,
  focusNext,
  focusSoon,
  goBackToSuggestion,
  issuesHref,
  leaveField,
  SOURCES_HREF,
  teamHref,
} from './route.ts'
import type { Workspace } from './useWorkspace.ts'

const round = (value: number): number => Math.round(value * 10) / 10

export const plural = (count: number, one: string): string =>
  `${round(count)} ${round(count) === 1 ? one : `${one}s`}`

/** An input pattern that wants at least one visible character. */
export const NOT_BLANK = '.*\\S.*'

export const lengthText = ({ count, unit }: PeriodLength): string =>
  unit === 'day' && count % 7 === 0 ? plural(count / 7, 'week') : plural(count, unit)

/** A period's name, with its team's name when there are several teams. */
export const periodLabel = (period: Period, teams: readonly Team[]): string => {
  const team = teams.find((one) => one.id === period.teamId)
  return team && teams.length > 1 ? `${team.name}, ${period.name}` : period.name
}

type Keys = { key: string; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }

export const isUndo = ({ key, shiftKey, metaKey, ctrlKey }: Keys): boolean =>
  key.toLowerCase() === 'z' && !shiftKey && (metaKey || ctrlKey)

export const progressText = ({ done, total }: Progress): string =>
  total === 0 ? 'No issues yet' : `${done} of ${plural(total, 'issue')} done`

export const peopleCount = (count: number): string => (count === 1 ? '1 person' : `${count} people`)

export const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1)

/** "Ana", "Ana and Tom", or "Ana, Tom, and Wei". */
export const listOf = (names: readonly string[]): string => new Intl.ListFormat('en').format(names)

export const peopleText = (personIds: readonly string[], nameOf: (id: string) => string): string =>
  personIds.length === 0 ? 'Nobody on it' : listOf(personIds.map((id) => nameOf(id)))

export const spanText = ({ from, to }: Span, today: Day): string =>
  from === to ? formatDay(from, today) : `${formatDay(from, today)} to ${formatDay(to, today)}`

/** Whether someone is off or on support today, and until when. */
export const awayToday = (
  personId: string,
  periods: readonly Period[],
  today: Day,
): string | null => {
  const now = (spans: readonly Span[]): Span | undefined =>
    spans.find((one) => isWithin(today, one))
  const off = now(timeOffOf(personId, periods))
  const span = off ?? now(supportOf(personId, periods))
  return span ? `${off ? 'off' : 'on support'} until ${formatDay(span.to, today)}` : null
}

/** "Mar 2 to Mar 13", or the one of them that is there. */
export const planText = (
  { startOn, dueOn }: { startOn: Day | null; dueOn: Day | null },
  today: Day,
): string => {
  if (startOn !== null && dueOn !== null) {
    return spanText({ from: startOn, to: dueOn }, today)
  }
  if (startOn !== null) {
    return `from ${formatDay(startOn, today)}`
  }
  return dueOn === null ? '' : `until ${formatDay(dueOn, today)}`
}

/** Moving the start past today says something about today, not only about the plan. */
export const startedText = (before: Day | null, after: Day | null, today: Day): string => {
  const wasStarted = before !== null && before <= today
  const isStarted = after !== null && after <= today
  if (wasStarted === isStarted) {
    return ''
  }
  return isStarted ? 'counts as started' : 'no longer counts as started'
}

/** In weeks, without the buffer. */
export const shortText = ({ needs, has, isOff, isOnSupport }: Shortage): string => {
  const others = listOf([...(isOff ? ['time off'] : []), ...(isOnSupport ? ['support'] : [])])
  const need = `Needs ${plural(needs, 'week')}, but`
  if (others === '') {
    return `${need} its dates leave only ${round(has)}`
  }
  return round(has) === 0
    ? `${need} its dates leave no time because of ${others}`
    : `${need} its dates leave only ${round(has)} because of ${others}`
}

/** "Jan 26", or "Jan 26 at best" for a day that comes from the pace and not from the plan. */
export const endDayText = (day: Day, isAtBest: boolean, today: Day): string =>
  `${formatDay(day, today)}${isAtBest ? ' at best' : ''}`

/** What is wrong with a project that another one blocks, to go after its name. */
export const waitText = (wait: Wait, today: Day, title = `“${wait.on.project.title}”`): string => {
  switch (wait.problem) {
    case 'circle': {
      return `is blocked by ${title}, and blocks it too`
    }
    case 'started': {
      return `started before ${title} was delivered`
    }
    case 'no-end': {
      return `is blocked by ${title}, which has no end date`
    }
    case 'early': {
      return `starts before ${title} ends, ${endDayText(wait.until, wait.isAtBest, today)}`
    }
  }
}

export const signalText = (signal: Signal, today: Day): string => {
  switch (signal.kind) {
    case 'likely-late': {
      return signal.earliest === null
        ? 'Past its end date'
        : `Likely late, ${formatDay(signal.earliest, today)} at best`
    }
    case 'date-at-risk': {
      return signal.latest === null
        ? 'Date at risk, nothing finished lately'
        : `Date at risk, could be ${formatDay(signal.latest, today)}`
    }
    case 'slow-start': {
      return `Slow start, about ${plural(signal.expected, 'issue')} expected by now`
    }
    case 'stalled': {
      return `Nothing moved for ${plural(signal.days, 'day')}`
    }
    case 'scope-grew': {
      return `Grew from ${signal.from} to ${plural(signal.to, 'issue')}`
    }
    case 'blocked': {
      return `${plural(signal.issues, 'issue')} blocked`
    }
    case 'nobody-on-it': {
      return 'Nobody from the team is on it'
    }
    case 'short-of-time': {
      return shortText(signal)
    }
    case 'ends-after-period': {
      return 'Ends after the period'
    }
    case 'waits': {
      return sentence(waitText(signal.wait, today).replace(/^is /u, ''))
    }
  }
}

/** When a project can be finished, from its two paces. */
export const finishText = ({ earliest, latest }: Finish, today: Day): string => {
  const from = formatDay(earliest, today)
  if (latest === null) {
    return `${from} at best`
  }
  return earliest === latest ? `around ${from}` : `${from} to ${formatDay(latest, today)}`
}

/** `projectId` makes the blocked issues a link to where they are. */
export const Signals = ({
  signals,
  today,
  projectId,
}: {
  signals: readonly Signal[]
  today: Day
  projectId: string
}): false | ReactElement =>
  signals.length > 0 && (
    <ul className="signals">
      {signals.map((signal) => (
        <li key={signal.kind} data-kind={signal.kind}>
          {signal.kind === 'blocked' ? (
            <a href={issuesHref(projectId)}>{signalText(signal, today)}</a>
          ) : (
            signalText(signal, today)
          )}
        </li>
      ))}
    </ul>
  )

/** An arrow to the one before or after. Without a link, there is none. */
export const Arrow = ({
  direction,
  href,
  what,
  name,
  onGo,
}: {
  direction: 'Previous' | 'Next'
  href: string | undefined
  what: 'period' | 'project' | 'person'
  name: string | undefined
  /** Right before it opens in this tab. */
  onGo?: () => void
}): ReactElement => {
  const isEnd = href === undefined
  return (
    // At the end it keeps the focus, for the way back.
    <a
      className="arrow"
      href={href}
      tabIndex={isEnd ? -1 : undefined}
      aria-label={isEnd ? undefined : `${direction} ${what}: ${name ?? ''}`}
      title={isEnd ? undefined : name}
      onClick={({ metaKey, ctrlKey, shiftKey }) => {
        if (!isEnd && !metaKey && !ctrlKey && !shiftKey) {
          onGo?.()
        }
      }}
    >
      <span aria-hidden="true">{direction === 'Next' ? '›' : '‹'}</span>
    </a>
  )
}

/** "Blocked for 5 days", or "10 days in progress". */
export const waitingText = (issue: Issue, days: number): string => {
  const status = currentStatus(issue)
  if (status !== 'blocked') {
    return `${plural(days, 'day')} ${STATUS_LABELS[status].toLowerCase()}`
  }
  return days === 0 ? 'Blocked today' : `Blocked for ${plural(days, 'day')}`
}

/** What people call the issues without a project. */
export const SUPPORT = 'Support'

/** What an open issue has to wait for: "Blocked by #12 and #14". Empty when nothing blocks it. */
export const blockersText = (
  issue: Issue,
  workspace: Pick<Workspace, 'projects' | 'support'>,
): string => {
  const keys =
    currentStatus(issue) === 'done' ? [] : openBlockers(issue, workspace).map(({ key }) => key)
  return keys.length === 0 ? '' : `Blocked by ${listOf(keys)}`
}

/** "2 projects at once from Mar 2, and the limit is 1" */
export const overloadText = ({ on, projects, limit }: Overload, today: Day): string =>
  `${projects} projects at once ${on === today ? 'now' : `from ${formatDay(on, today)}`}, and the limit is ${limit}`

/** A page of the tracker opens next to this one. */
export const tabFor = (href: string): Pick<ComponentProps<'a'>, 'target' | 'rel'> =>
  href.startsWith('#') ? {} : { target: '_blank', rel: 'noreferrer' }

/** After the first click of a double-click, the next one in the list is under the pointer. */
export const once =
  (act: (button: HTMLElement) => void) =>
  ({ detail, currentTarget }: MouseEvent<HTMLElement>): void => {
    if (detail < 2) {
      act(currentTarget)
    }
  }

/**
 * Once the one with this button has left its list, the focus goes to the same button of the next,
 * unless the person went on to something else by then. After the `last` one, it goes to this field.
 */
export const goToNeighbor = (button: HTMLElement, last: string): (() => void) => {
  const item = button.closest('li')
  const next = item?.nextElementSibling ?? item?.previousElementSibling
  return () => {
    const { activeElement } = document
    if (activeElement !== button && activeElement !== document.body) {
      return
    }
    // The next one can be gone by then too.
    focusSoon(() =>
      next?.isConnected === true
        ? next.querySelector<HTMLElement>('button:last-of-type')
        : fieldNamed(last),
    )
  }
}

/** Whether what someone drags left a place, and not only for something inside it. */
export const hasLeft = ({
  currentTarget,
  relatedTarget,
}: Pick<MouseEvent, 'currentTarget' | 'relatedTarget'>): boolean =>
  !(relatedTarget instanceof Node && currentTarget.contains(relatedTarget))

/** The plans in these periods of projects whose source was removed, or cannot be read. */
export const hiddenIn = (
  { plans, sources, sourceStore }: Workspace,
  periods: readonly Period[],
): ProjectPlan[] => {
  const open = new Set(sources.filter(({ isLost }) => !isLost).map(({ id }) => id))
  return plans.filter(
    ({ projectId, periodId }) =>
      periods.some(({ id }) => id === periodId) && !open.has(sourceStore.sourceIdOf(projectId)),
  )
}

/** The same, in every period that is not over. */
export const hiddenNow = (workspace: Workspace): ProjectPlan[] =>
  hiddenIn(
    workspace,
    workspace.periods.filter(({ endOn }) => endOn >= workspace.today),
  )

/** How many projects someone is on that nobody can see now. They could also be finished. */
export const hiddenFor = (personId: string, workspace: Workspace): number =>
  hiddenNow(workspace).filter(({ personIds }) => personIds.includes(personId)).length

export const hiddenText = (count: number): string =>
  `${count} of their projects ${count === 1 ? 'is' : 'are'} hidden`

/**
 * Without this, a plan would look empty, and its people free. Some of them can be finished: only the
 * tracker knows.
 */
export const HiddenProjects = ({
  plans,
  workspace: { sources, removed, sourceStore },
}: {
  plans: readonly ProjectPlan[]
  workspace: Workspace
}): ReactElement | null => {
  if (plans.length === 0) {
    return null
  }
  const ids = new Set(plans.map(({ projectId }) => sourceStore.sourceIdOf(projectId)))
  const namesOf = (from: readonly Source[]): string[] =>
    from.filter(({ id }) => ids.has(id)).map(({ name }) => name)
  const gone = namesOf(removed)
  const lost = namesOf(sources)
  const why = [
    ...(gone.length === 0 ? [] : [`${listOf(gone)} ${gone.length === 1 ? 'was' : 'were'} removed`]),
    ...(lost.length === 0 ? [] : [`${listOf(lost)} cannot be read`]),
  ].join(' and ')
  return (
    <p className="hidden-projects">
      {plural(plans.length, 'project')} on the plan {plans.length === 1 ? 'is' : 'are'} hidden
      {why !== '' && `, because ${why}`}. <a href={SOURCES_HREF}>See the sources</a>
    </p>
  )
}

/** Adds something once, also when someone presses it again while a slow tracker saves. */
export const AddButton = ({
  isSaving,
  children,
}: {
  isSaving: boolean
  children: string
}): ReactElement => (
  <button type="submit" className="primary" disabled={isSaving}>
    {isSaving ? 'Saving…' : children}
  </button>
)

/** The one that someone wants, or the first that can take something new. */
export const openSource = (sources: readonly Source[], wantedId: string): Source | undefined => {
  const open = sources.filter(({ isLost }) => !isLost)
  return open.find(({ id }) => id === wantedId) ?? open[0]
}

/** Where most projects of a team are, until someone chooses a source. */
export const usualSource = ({ sources, projects }: Workspace, teamId: string): string => {
  const countIn = ({ id }: Source): number =>
    projects.filter(({ project, period }) => project.sourceId === id && period?.teamId === teamId)
      .length
  return sources.toSorted((one, other) => countIn(other) - countIn(one))[0]?.id ?? ''
}

/** Where a new project or issue goes. With one source, there is usually nothing to choose. */
export const SourceSelect = ({
  workspace: { sources, sourceStore },
  value,
  isWaiting = false,
  showsOnlyOne = false,
  onChange,
}: {
  workspace: Workspace
  value: string
  /** For someone who could expect another one. */
  showsOnlyOne?: boolean
  /** Nobody can choose yet, because it follows from the project. */
  isWaiting?: boolean
  onChange: (id: string) => void
}): false | ReactElement => {
  const open = sources.filter(({ isLost }) => !isLost)
  return (
    open.length > (showsOnlyOne ? 0 : 1) && (
      <Field label={sentence(sourceStore.one)}>
        <select
          name="source"
          value={isWaiting ? '' : value}
          disabled={isWaiting}
          onChange={(event) => {
            onChange(event.target.value)
          }}
        >
          {isWaiting && <option value="">Follows the project</option>}
          {open.map(({ id, name }) => (
            <option key={id} value={id}>
              {shortName(
                name,
                open.map((one) => one.name),
              )}
            </option>
          ))}
        </select>
      </Field>
    )
  )
}

/** What people call an issue or a project, with the logo of the tracker, as a link to its page there. */
export const Key = ({
  of: { key, url },
  workspace: { tracker },
}: {
  of: { key: string; url: string | null }
  workspace: Workspace
}): ReactElement => {
  const logo = (
    <svg className="logo" viewBox="0 0 16 16" aria-hidden="true">
      <path d={tracker.logo} />
    </svg>
  )
  if (url === null) {
    return (
      <span className="tracker-key">
        {logo} {key}
      </span>
    )
  }
  return (
    <a
      className="tracker-key"
      href={url}
      target="_blank"
      rel="noreferrer"
      title={`Open it in ${tracker.name}`}
      aria-label={`${key}, open it in ${tracker.name}`}
    >
      {logo} {key} <Icon lines="M15 3h6v6M10 14 21 3M18 13v8H3V6h8" />
    </a>
  )
}

export const Field = ({
  label,
  children,
}: {
  label: string
  children: ReactNode
}): ReactElement => (
  <label className="field">
    <span>{label}</span>
    {children}
  </label>
)

/** Limits for date fields. They refuse a mistyped year, such as 0026. */
export const DATE_LIMITS = { min: '2000-01-01', max: '2099-12-31' }

let isPressed = false
const setPressed = (event: Event): void => {
  isPressed = event.type === 'pointerdown' && 'button' in event && event.button === 0
}
/** A menu of the system can hide that the button was let go. A key says so too. */
const RELEASED = ['pointerup', 'pointercancel', 'keydown']
for (const type of ['pointerdown', ...RELEASED]) {
  globalThis.addEventListener(type, setPressed, { capture: true })
}

/**
 * Saving a field can move what is below it. When a click is what leaves the field, the click comes
 * first, so that it lands on what the person saw.
 */
export const afterClick = (action: () => void): void => {
  if (!isPressed) {
    action()
    return
  }
  const release = (): void => {
    for (const type of RELEASED) {
      globalThis.removeEventListener(type, release)
    }
    setTimeout(action)
  }
  for (const type of RELEASED) {
    globalThis.addEventListener(type, release)
  }
}

/** Someone who picks a date from the calendar stays in the field, and should see it count. */
const DATE_PAUSE_MS = 800

/**
 * A text, number, or date input that saves when the person leaves it, or says why it cannot. A date
 * also saves after a short pause.
 */
export const SavedInput = ({
  label,
  value,
  onSave,
  isUnlikely,
  ...input
}: {
  label: string
  value: string
  onSave: (value: string) => void
  /** A date that would cost another one. It can be a slip, so it only saves when they leave. */
  isUnlikely?: (value: string) => boolean
  name?: string
  type?: 'text' | 'number' | 'date'
  min?: string
  max?: string
  step?: string
  required?: boolean
  pattern?: string
  placeholder?: string
  'aria-describedby'?: string
}): ReactElement => {
  const ref = useRef<HTMLInputElement>(null)
  const pauseRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const isTypedRef = useRef(false)
  const [refused, setRefused] = useState({ value, problem: '' })
  const problem = refused.value === value ? refused.problem : ''

  // Another field can change this value. Keeping the same input keeps the focus in it.
  useLayoutEffect(() => {
    if (ref.current && ref.current.value !== value) {
      ref.current.value = value
    }
  }, [value])

  return (
    <Field label={label}>
      <input
        ref={ref}
        defaultValue={value}
        {...input}
        aria-invalid={problem !== ''}
        onChange={({ currentTarget }) => {
          clearTimeout(pauseRef.current)
          // From the calendar, a date is complete. While someone types one, it can be half of it.
          if (input.type !== 'date' || isTypedRef.current) {
            return
          }
          pauseRef.current = setTimeout(() => {
            const day = currentTarget.value
            if (day === '' || day === value || isUnlikely?.(day) === true) {
              return
            }
            if (currentTarget.checkValidity()) {
              onSave(day)
            }
          }, DATE_PAUSE_MS)
        }}
        onBlur={(event) => {
          clearTimeout(pauseRef.current)
          isTypedRef.current = false
          const { currentTarget } = event
          // Writing to a date that is half typed would empty it.
          if (!currentTarget.validity.badInput) {
            currentTarget.value = currentTarget.value.trim()
          }
          setRefused({ value, problem: currentTarget.validationMessage })
          const typed = currentTarget.value
          if (typed !== value && currentTarget.checkValidity()) {
            afterClick(() => {
              onSave(typed)
            })
          }
        }}
        onKeyDown={(event) => {
          isTypedRef.current = true
          if (event.key === 'Enter') {
            event.currentTarget.blur()
          }
        }}
      />
      {problem !== '' && (
        <small className="problem" role="alert">
          {problem}
        </small>
      )}
    </Field>
  )
}

/** A field with what it means right below it. */
export const Setting = ({
  hint,
  ...field
}: Omit<ComponentProps<typeof SavedInput>, 'aria-describedby'> & {
  hint: ReactNode
}): ReactElement => {
  const id = useId()
  return (
    <div className="setting">
      <SavedInput {...field} {...(hint !== '' && { 'aria-describedby': id })} />
      {hint !== '' && <p id={id}>{hint}</p>}
    </div>
  )
}

/** The places a project can go to from here, in a menu of the browser. */
export const MoveSelect = ({
  planned: { project, plan },
  workspace: { periods, teams, today },
  onMove,
}: {
  planned: PlannedProject
  workspace: Workspace
  onMove: (period: Period | null) => void
}): ReactElement => {
  const label = `Move “${project.title}” to the backlog or another period`
  return (
    <select
      className="more"
      aria-label={label}
      title="Move to the backlog or another period"
      value=""
      onChange={(event) => {
        onMove(periods.find(({ id }) => id === event.target.value) ?? null)
      }}
    >
      <option value="" hidden>
        ⋯
      </option>
      <option value="backlog">Move to the backlog</option>
      {periods
        .filter(({ id, endOn }) => id !== plan.periodId && endOn >= today)
        .map((period) => (
          <option key={period.id} value={period.id}>
            Move to {periodLabel(period, teams)}
          </option>
        ))}
    </select>
  )
}

export const ownerText = ({ ownerId }: Project, nameOf: (personId: string) => string): string =>
  ownerId === null ? 'No owner' : `Owned by ${nameOf(ownerId)}`

export const DURATION_HINT =
  'Calendar weeks, for someone who also works on their other projects. The buffer comes on top.'
export const OWNER_HINT = 'The owner answers for the outcome. Who works on it is a separate choice.'

export const Checkbox = ({
  name,
  label,
  hint,
  checked,
  disabled = false,
  onChange,
}: {
  name?: string
  label: string
  hint?: ReactNode
  checked: boolean
  disabled?: boolean
  onChange: (isChecked: boolean) => void
}): ReactElement => (
  <label className="check">
    <input
      type="checkbox"
      name={name}
      checked={checked}
      disabled={disabled}
      onChange={(event) => {
        onChange(event.target.checked)
      }}
    />
    <span>{label}</span>
    {hint !== undefined && hint !== '' && <small>{hint}</small>}
  </label>
)

/** The people of a team before everyone else who is known. */
export const teamFirst = (people: readonly Person[], { members }: Team): Person[] => {
  const isOnTeam = ({ id }: Person): boolean => members.some(({ personId }) => personId === id)
  return [...people.filter((one) => isOnTeam(one)), ...people.filter((one) => !isOnTeam(one))]
}

export const PersonSelect = ({
  label,
  name,
  value,
  people,
  onChange,
}: {
  label: string
  name?: string
  value: string | null
  people: readonly Person[]
  onChange: (personId: string | null) => void
}): ReactElement => (
  <Field label={label}>
    <select
      name={name}
      value={value ?? ''}
      onChange={(event) => {
        onChange(event.target.value === '' ? null : event.target.value)
      }}
    >
      <option value="">No {label.toLowerCase()}</option>
      {people.map((person) => (
        <option key={person.id} value={person.id}>
          {person.name}
        </option>
      ))}
    </select>
  </Field>
)

/** When something is over, the keyboard goes on from this part of it, unless it is elsewhere by now. */
export const useFocusAfter = <Whole extends HTMLElement>(
  isOn: boolean,
  selector: string,
): RefObject<Whole | null> => {
  const ref = useRef<Whole>(null)
  const wasOnRef = useRef(isOn)
  useEffect(() => {
    if (!isOn && wasOnRef.current && document.activeElement === document.body) {
      ref.current?.querySelector<HTMLElement>(selector)?.focus()
    }
    wasOnRef.current = isOn
  }, [isOn, selector])
  return ref
}

/** Where messages show. An open dialog blocks the rest of the page, so they have to be inside it. */
export const MessageContext = createContext<(dialog: HTMLElement | null) => void>(() => undefined)

export const Dialog = ({
  title,
  header,
  actions,
  className,
  closeText = 'Close',
  onClose,
  children,
}: {
  title: string
  /** For a dialog that has its title below. */
  header?: ReactNode
  /** Buttons before the one that closes it. */
  actions?: ReactNode
  className?: string
  /**
   * "Cancel" when closing loses what was typed. Then a click outside does not close it. `null` for a
   * question that has its own button for that.
   */
  closeText?: 'Close' | 'Cancel' | null
  onClose: () => void
  children: ReactNode
}): ReactElement => {
  const ref = useRef<HTMLDialogElement>(null)
  const setPlace = use(MessageContext)
  // A layout effect closes the dialog while it is still on the page, so focus goes back.
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    // Someone who adds something can start typing.
    dialog?.querySelector<HTMLElement>('[data-first]')?.focus()
    setPlace(dialog)
    const below = dialog?.parentElement?.closest('dialog')
    return () => {
      setPlace(below?.open === true ? below : null)
      dialog?.close()
    }
  }, [setPlace])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      closedby={closeText === 'Cancel' ? 'closerequest' : 'any'}
      onCancel={(event) => {
        // It can also come from a file chooser in the dialog.
        if (event.target !== event.currentTarget) {
          return
        }
        // Leaving the field first lets it save.
        leaveField()
        onClose()
      }}
    >
      <header>
        {header ?? <h2>{title}</h2>}
        {actions}
        {closeText !== null && (
          <button type="button" className="quiet" onClick={onClose}>
            {closeText}
          </button>
        )}
      </header>
      {children}
    </dialog>
  )
}

/** For a screen that was opened from the suggestion. */
export const BackToSuggestion = ({
  className,
  onBack,
}: {
  className?: string
  /** Without it, the browser's Back goes there. */
  onBack?: (() => void) | undefined
}): ReactElement => (
  <button
    type="button"
    className={className}
    onClick={() => {
      if (onBack) {
        onBack()
      } else {
        goBackToSuggestion()
      }
    }}
  >
    Back to the suggestion
  </button>
)

/** Why a project ends later than its duration says. */
export const pauseText = (days: number, daysOff: number): string => {
  if (days === 0) {
    return ''
  }
  const start = `${plural(days, 'day')} ${days === 1 ? 'is' : 'are'} paused`
  if (daysOff === 0) {
    return `${start} for support.`
  }
  return days === daysOff
    ? `${start} for time off.`
    : `${start}: ${daysOff} for time off, and ${days - daysOff} for support.`
}

/** Reads a form's text fields by name. */
export const readForm = (form: HTMLFormElement) => {
  const data = new FormData(form)
  return (name: string): string => {
    const value = data.get(name)
    return typeof value === 'string' ? value.trim() : ''
  }
}

/** For a team that was only just created. */
export const NobodyYet = ({ team }: { team: Team }): ReactElement => (
  <p>
    Nobody is on {team.name} yet.{' '}
    <a
      href={teamHref(team.id)}
      onClick={() => {
        focusNext('who')
      }}
    >
      Add people
    </a>
  </p>
)
