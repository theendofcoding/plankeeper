/** What changed in a period as a text, for someone outside the team, to copy into an email. */
import { type ReactElement, useRef } from 'react'
import { type Day, daysBetween, formatDay } from '../core/day.ts'
import type { PlanChange } from '../core/history.ts'
import type { Period } from '../core/model.ts'
import { movedOutOf } from '../core/planning.ts'
import { type Report, reportOn, type Told } from '../core/report.ts'
import { overviewOf } from '../core/signals.ts'
import { isNormalizedError, noThrow } from '../noThrow.ts'
import { datesText, fateText, NoHistoryYet, SincePicker, sinceWhen } from './History.tsx'
import {
  hiddenIn,
  HiddenProjects,
  listOf,
  periodLabel,
  plural,
  signalText,
  spanText,
} from './parts.tsx'
import { changesHref, planHref, projectHref, reportHref } from './route.ts'
import type { Selection } from './useSelection.ts'
import { noChange, type Workspace } from './useWorkspace.ts'

type Line = { id: string; title: string; href: string; text: string }
type Section = { title: string; hint?: string; lines: Line[] }

const asSentence = (text: string): string => (/[.!?]$/u.test(text) ? text : `${text}.`)

/** "Ends Feb 1 instead of Jan 25." */
const dateText = (change: PlanChange, today: Day): string[] => {
  if (change.kind !== 'start' && change.kind !== 'end') {
    return []
  }
  const { kind, from, to } = change
  if (to === null) {
    return [`Has no ${kind} date anymore.`]
  }
  const verb =
    kind === 'start' ? (to < today ? 'Started' : 'Starts') : to < today ? 'Planned to end' : 'Ends'
  return [
    `${verb} ${formatDay(to, today)}${from === null ? '' : ` instead of ${formatDay(from, today)}`}.`,
  ]
}

/** What is different about the dates, or what they are when nothing is. */
const movesText = ({ changes, after: { entry } }: Told, today: Day): string[] => {
  const moves = changes.flatMap((change) => dateText(change, today))
  return moves.length === 0 || (entry.startOn === null && entry.dueOn === null)
    ? [`${datesText(entry, today)}.`]
    : moves
}

const moveText = (told: Told, today: Day): string[] =>
  told.changes.flatMap((change) => {
    if (change.kind === 'reopened') {
      return 'Was delivered, and is open again.'
    }
    if (change.kind === 'priority') {
      const { from, to } = change
      return `Has priority ${to} instead of ${from}.`
    }
    return dateText(change, today)
  })

/** Next to the end date that people counted on, not to one that came later. */
const deliveredText = ({ after, firstEnd }: Told, today: Day): string => {
  const { finishedOn, dueOn } = after.entry
  if (finishedOn === null) {
    return ''
  }
  const on = `Delivered on ${formatDay(finishedOn, today)}`
  const end = firstEnd ?? dueOn
  if (end === null) {
    return `${on}.`
  }
  const days = daysBetween(end, finishedOn)
  const planned = firstEnd === null ? 'planned' : `first planned, ${formatDay(firstEnd, today)}`
  return days === 0
    ? `${on}, as ${firstEnd === null ? 'planned' : 'first planned'}.`
    : `${on}, ${plural(Math.abs(days), 'day')} ${days > 0 ? 'later' : 'earlier'} than ${planned}.`
}

const changesOf = (report: Report, period: Period, since: Day, workspace: Workspace): Section[] => {
  const { today, projects } = workspace
  const lineOf = (told: Told, texts: readonly string[]): Line => {
    const { projectId, after, leftFrom, reasons } = told
    const isHere = projects.some(({ project }) => project.id === projectId)
    return {
      id: projectId,
      title: after.entry.title,
      // Both have the change behind it, by day.
      href: isHere ? projectHref(projectId) : changesHref(leftFrom?.id ?? period.id, since),
      text: [
        ...(leftFrom ? [`Left over from ${leftFrom.name}.`] : []),
        ...texts,
        ...reasons.map((reason) => asSentence(reason)),
      ]
        .filter((text) => text !== '')
        .join(' '),
    }
  }
  /** The section already says it was delivered or added, and a move says it was reopened. */
  const fateOf = (one: Told): string =>
    one.fates
      .filter((fate) => !['added', 'delivered', 'reopened'].includes(fate))
      .map((fate) => `${fateText(fate, one, workspace)}.`)
      .join(' ')
  return [
    {
      title: 'Delivered',
      lines: report.delivered.map((one) => lineOf(one, [deliveredText(one, today), fateOf(one)])),
    },
    {
      title: 'Planned',
      lines: report.planned.map((one) => lineOf(one, movesText(one, today))),
    },
    {
      title: 'Moved',
      lines: report.moved.map((one) => lineOf(one, [...moveText(one, today), fateOf(one)])),
    },
    {
      title: 'Added',
      lines: report.added.map((one) => lineOf(one, [fateOf(one), ...movesText(one, today)])),
    },
    {
      title: 'Stopped or moved out',
      lines: report.stopped.map((one) => lineOf(one, [fateOf(one)])),
    },
  ].filter(({ lines }) => lines.length > 0)
}

const decisionsOf = ({ before, toDecide }: Report, today: Day): Section[] =>
  toDecide.length === 0
    ? []
    : [
        {
          title: 'Needs a decision',
          hint: 'Move an end, take something out, add people, or change the order.',
          lines: toDecide.map(({ planned, planned: { project, period }, signals }) => ({
            id: project.id,
            title: project.title,
            href: projectHref(project.id),
            text: [
              ...(period && before.includes(planned) ? [`Left over from ${period.name}.`] : []),
              ...(project.dueOn === null
                ? []
                : [`Planned to end ${formatDay(project.dueOn, today)}.`]),
              ...signals.map((signal) => asSentence(signalText(signal, today))),
            ].join(' '),
          })),
        },
      ]

const countText = (number: number, one: string, more: string): string[] =>
  number === 0 ? [] : [`${number} ${number === 1 ? one : more}`]

/** How the whole period is going today, or nothing without any project. */
const stateText = (period: Period, { toDecide }: Report, workspace: Workspace): string => {
  const overview = overviewOf(period, workspace)
  const own = Object.values(overview).reduce((sum, count) => sum + count, 0)
  const moved = movedOutOf(period, workspace.projects).length
  const { delivered, late, attention, unplanned, undated, early } = overview
  const done = countText(delivered, 'is delivered', 'are delivered')
  // Nothing in it can be on track or start anymore.
  if (period.endOn < workspace.today && own + moved > 0) {
    return `${plural(own + moved, 'project')}: ${listOf([
      ...done,
      ...countText(own - delivered, 'is not finished', 'are not finished'),
      ...countText(moved, 'moved on unfinished', 'moved on unfinished'),
    ])}.`
  }
  if (own === 0) {
    return ''
  }
  const decisions = toDecide.filter(({ planned: { plan } }) => plan.periodId === period.id).length
  const toSolve = countText(late + attention - decisions, 'has a problem', 'have a problem')
  return `${plural(own, 'project')}: ${listOf([
    ...done,
    ...countText(decisions, 'needs a decision', 'need a decision'),
    ...toSolve.map((text) => `${text} that the team can solve`),
    ...countText(overview['on-track'], 'is on track', 'are on track'),
    ...countText(overview['all-done'], 'has every issue done', 'have every issue done'),
    ...countText(early, 'is too early to tell', 'are too early to tell'),
    ...countText(overview['not-started'], 'has not started yet', 'have not started yet'),
    ...countText(undated, 'has no end date', 'have no end date'),
    ...countText(unplanned, 'is not planned yet', 'are not planned yet'),
  ])}.`
}

/** What is left of earlier periods. It would be easy to miss, because it is not in this one yet. */
const beforeText = ({ before, toDecide }: Report): string[] => {
  const decisions = toDecide.filter(({ planned }) => before.includes(planned)).length
  const more = countText(decisions, 'needs a decision', 'need a decision').map(
    (text) => `, and ${text}`,
  )
  return countText(before.length, 'project', 'projects').map(
    (text) =>
      `${text} from earlier periods ${before.length === 1 ? 'is' : 'are'} not finished${more.join('')}.`,
  )
}

/** Someone who only gets the text cannot see what the tool says around it. */
const hiddenTexts = (hidden: number, name: string, isEmpty: boolean): string[] =>
  hidden > 0
    ? [
        `${plural(hidden, 'project')} ${hidden === 1 ? 'is' : 'are'} not counted, because Plankeeper cannot read ${hidden === 1 ? 'it' : 'them'}.`,
      ]
    : isEmpty
      ? [`${name} has no projects.`]
      : []

/** The same as on the page, with a space between the parts. */
const textOf = (report: HTMLElement): string =>
  [...report.querySelectorAll('h2, h3, p, li')]
    .map((line) => {
      const text = line.textContent
      if (line.tagName === 'LI') {
        return `\n- ${text}`
      }
      return line.tagName === 'H3' || line.parentElement === report ? `\n\n${text}` : `\n${text}`
    })
    .join('')
    .trim()

/** A day that someone typed right before a click is only saved after it, and changes the page. */
const pageIsReady = async (): Promise<void> => {
  const { hash } = globalThis.location
  const changed = new Promise((resolve) => {
    globalThis.addEventListener('hashchange', () => setTimeout(resolve), { once: true })
  })
  await new Promise((resolve) => {
    setTimeout(resolve)
  })
  if (globalThis.location.hash !== hash) {
    await changed
  }
}

/** Without the links: they only work for who can open this tool. */
const pageOf = (report: HTMLElement): string => {
  const copy = document.createElement('div')
  copy.innerHTML = report.getHTML()
  for (const link of copy.querySelectorAll('a')) {
    const title = document.createElement('b')
    title.textContent = link.textContent
    link.replaceWith(title)
  }
  return copy.getHTML()
}

export const ReportView = ({
  workspace,
  selection: { period, by },
  since: asked,
}: {
  workspace: Workspace
  selection: Selection
  since: Day | null
}): ReactElement => {
  const ref = useRef<HTMLElement>(null)
  const { today, teams, run } = workspace
  const { since, isFirstDay } = sinceWhen(asked, workspace)
  const report = reportOn(period, since, workspace.history, workspace)
  const changes = changesOf(report, period, since, workspace)
  const sections = [...decisionsOf(report, today), ...changes]
  const title = periodLabel(period, teams)
  const state = stateText(period, report, workspace)
  const hidden = hiddenIn(workspace, [period])
  const intro = [
    `${period.name} ${period.endOn < today ? 'was' : 'is'} from ${spanText({ from: period.startOn, to: period.endOn }, today)}. This report is from ${formatDay(today, today)}, with what changed since ${formatDay(since, today)}.`,
    ...(state === '' ? [] : [state]),
    ...hiddenTexts(hidden.length, period.name, state === ''),
    ...beforeText(report),
    ...(changes.length === 0 ? ['Nothing was delivered, planned, moved, added, or stopped.'] : []),
  ]
  const copy = async (): Promise<void> => {
    const ready = pageIsReady()
    const partOf = async (read: (report: HTMLElement) => string): Promise<string> => {
      await ready
      return ref.current ? read(ref.current) : ''
    }
    const done = await noThrow(async () =>
      // A browser only allows this during the click, so the parts come later.
      navigator.clipboard.write([
        new ClipboardItem({ 'text/plain': partOf(textOf), 'text/html': partOf(pageOf) }),
      ]),
    )
    await ready
    const hasFailed = isNormalizedError(done)
    if (hasFailed && ref.current) {
      getSelection()?.selectAllChildren(ref.current)
    }
    const text = hasFailed
      ? 'Your browser did not allow that. The report is selected now, so you can copy it yourself.'
      : 'Copied. Paste it into an email or a document.'
    void run(noChange, { notice: { text } })
  }
  return (
    <main className="page">
      <div className="heading">
        <div>
          <nav className="trail" aria-label="Plan">
            <a href={planHref(period.id, by)}>{period.name}</a>
            <span aria-hidden="true"> / </span>
            <a href={changesHref(period.id, since)}>What changed</a>
          </nav>
          <h1>Report</h1>
        </div>
        {!isFirstDay && (
          <div className="actions since">
            <SincePicker
              {...{ period, since, workspace }}
              hrefOf={(day) => reportHref(period.id, day)}
            />
            <button type="button" className="primary" onClick={() => void copy()}>
              Copy
            </button>
          </div>
        )}
      </div>
      {isFirstDay ? (
        <NoHistoryYet />
      ) : (
        <>
          <HiddenProjects plans={hidden} workspace={workspace} />
          <article ref={ref} className="report">
            <h2>{title}</h2>
            {intro.map((text) => (
              <p key={text}>{text}</p>
            ))}
            {sections.map(({ title: name, hint, lines }) => (
              <section key={name}>
                <h3>{name}</h3>
                {hint !== undefined && <p>{hint}</p>}
                <ul>
                  {lines.map(({ id, title: project, href, text }) => (
                    <li key={id}>
                      <a href={href}>{project}</a>: {text}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </article>
        </>
      )}
    </main>
  )
}
