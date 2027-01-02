/** Who someone is, for whoever clicks their name in a text. */
import { type MouseEvent, type ReactElement, useLayoutEffect, useRef, useState } from 'react'
import { isStarted } from '../core/board.ts'
import { currentStatus, STATUS_LABELS } from '../core/model.ts'
import type { Tracker } from '../ports.ts'
import { awayToday, listOf, plural } from './parts.tsx'
import { boardHref, issueHref } from './route.ts'
import type { Workspace } from './useWorkspace.ts'

/** Someone's picture, or the first letter of their name. */
export const Face = ({
  name,
  handle,
  tracker,
}: {
  name: string
  handle: string | null
  tracker: Tracker
}): ReactElement => {
  const [failed, setFailed] = useState<string | null>(null)
  const url = handle === null ? null : tracker.profileOf(handle).imageUrl
  return (
    <span className="face" aria-hidden="true">
      {url === null || url === failed ? (
        name.charAt(0)
      ) : (
        <img
          src={url}
          alt=""
          onError={() => {
            setFailed(url)
          }}
        />
      )}
    </span>
  )
}

/** Whose card is open. `source` is what someone clicked, and the card shows next to it. */
export type Shown = { handle: string; name: string; source: HTMLElement }

/** In pixels: a few rows of the list, and from the card to the edge of the screen. */
const LIST_ROOM = 200
const EDGE = 6

export const PersonCard = ({
  shown: { handle, name: given, source },
  issueId,
  workspace: { people, teams, periods, projects, support, today, tracker },
  onClose,
}: {
  shown: Shown
  /** What shows it, so that it does not lead there. */
  issueId: string
  workspace: Workspace
  onClose: () => void
}): ReactElement => {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const card = ref.current
    card?.showPopover({ source })
    // It only goes next to someone else when it opens again.
    return () => {
      card?.hidePopover()
    }
  }, [source])
  /** Someone can be tagged, or write a comment, without any work here. */
  const person = people.find((one) => one.handle?.toLowerCase() === handle.toLowerCase())
  const name = person?.name ?? given
  const { url } = tracker.profileOf(handle)
  const theirs = teams.filter(({ members }) =>
    members.some(({ personId }) => personId === person?.id),
  )
  const started = [...support, ...projects.flatMap((one) => one.issues)].filter(
    (issue) => issue.assigneeId === person?.id && isStarted(issue),
  )
  const issues = started.filter(({ id }) => id !== issueId)
  const other = issues.length < started.length ? 'other ' : ''
  const away = person ? awayToday(person.id, periods, today) : null
  const about = [
    ...(theirs.length === 0 ? [] : [listOf(theirs.map((team) => team.name))]),
    ...(away === null ? [] : [away]),
  ].join(', ')
  const [team] = theirs
  /** The card grows downward when its list opens, so what someone clicked stays, where there is room. */
  const keepPlace = ({ currentTarget }: MouseEvent<HTMLElement>): void => {
    const card = ref.current
    if (!card) {
      return
    }
    const { top, left, height } = card.getBoundingClientRect()
    // The list has opened by then, and nobody has seen it yet.
    requestAnimationFrame(() => {
      card.removeAttribute('style')
      if (currentTarget.closest('details')?.open !== true) {
        return
      }
      // Near the end of the screen, it moves up to show a few of them.
      const needed = Math.min(card.scrollHeight, height + LIST_ROOM)
      const from = Math.max(Math.min(top, window.innerHeight - EDGE - needed), EDGE)
      card.style.cssText = `
        position-area: none;
        position-try-fallbacks: none;
        justify-self: auto;
        inset: ${from}px auto auto ${left}px;
        margin: 0;
        max-height: ${window.innerHeight - EDGE - from}px;
      `
    })
  }
  return (
    <div
      ref={ref}
      popover="auto"
      className="person-card"
      role="dialog"
      aria-label={name}
      onToggle={({ newState, target, currentTarget }) => {
        // The list in it has the same event.
        if (target === currentTarget && newState === 'closed') {
          onClose()
        }
      }}
    >
      <Face name={name} handle={handle} tracker={tracker} />
      <p>
        <strong>{name}</strong>
        <small>@{handle}</small>
        {about !== '' && <small>{about}</small>}
      </p>
      <div className="actions">
        {team && person && (
          <a className="button" href={boardHref(team.id, { who: [person.id] })}>
            See their board
          </a>
        )}
        {url !== null && (
          <a className="button" href={url} target="_blank" rel="noreferrer">
            {tracker.name} profile
          </a>
        )}
      </div>
      {issues.length > 0 && (
        <details>
          <summary onClick={keepPlace}>Working on {plural(issues.length, `${other}issue`)}</summary>
          <ul>
            {issues.map((issue) => (
              <li key={issue.id}>
                <a href={issueHref(issue.id)}>{issue.title}</a>
                <span className="status" data-status={currentStatus(issue)}>
                  {STATUS_LABELS[currentStatus(issue)]}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
