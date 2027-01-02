/**
 * Every screen has its own link, so that back, forward, bookmarks, and shared links work. Links are
 * `#hash` only, with nothing but letters, digits, and hyphens: that works from any address, including
 * inside a Claude artifact.
 */
import { useSyncExternalStore } from 'react'
import type { Day } from '../core/day.ts'

/** The two ways to look at the plan. */
export type Grouping = 'priority' | 'person'

/**
 * Whose issues: `who` has the slugs of people, or `NOBODY`. Without it, those of everyone. `taker` is
 * who looks for an issue among those that nobody has. `slugsIn` reads a list of slugs.
 */
type Whose = { who: string | null; taker: string | null }

/** What fills the page. Without a slug, it is the first team, and its period of today. */
export type Screen =
  | { view: 'plan'; by: Grouping; slug: string | null }
  | { view: 'team'; slug: string | null }
  | { view: 'sources'; slug: null }
  | { view: 'project'; slug: string }
  /** On a page of its own. */
  | { view: 'issue'; slug: string }
  /** Of some projects, or without `projects`, of every active one. */
  | ({ view: 'board'; slug: string | null; projects: string | null } & Whose)
  | ({ view: 'issues'; slug: string } & Whose)
  | { view: 'changes'; slug: string; since: Day | null }
  | { view: 'report'; slug: string; since: Day | null }

export type Route = Screen

/** For the issues that nobody has yet. */
export const NOBODY = 'nobody'

/** An id as it appears in a link, whatever a tracker's ids look like. */
export const slugFor = (id: string): string =>
  id
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '')

export const planHref = (periodId: string, by: Grouping): string =>
  `#${by === 'person' ? 'people' : 'plan'}-${slugFor(periodId)}`
export const teamHref = (teamId: string): string => `#team-${slugFor(teamId)}`
/** A slug never has two hyphens in a row, so two separate slugs, and three separate lists of them. */
const listsOf = (...lists: (readonly string[])[]): string =>
  lists
    .map((ids) => ids.map((id) => slugFor(id)).join('--'))
    .join('---')
    .replace(/-+$/u, '')
export const slugsIn = (list: string | null): string[] => list?.split('--') ?? []

type Filter = { who?: readonly string[]; projectIds?: readonly string[]; taker?: string | null }
const takers = (taker: string | null): string[] => (taker === null ? [] : [taker])

/** The issues of every active project of a team, or only those of some people or projects. */
export const boardHref = (
  teamId: string,
  { who = [], projectIds = [], taker = null }: Filter = {},
): string => `#board-${listsOf([teamId, ...who], projectIds, takers(taker))}`
export const projectHref = (projectId: string): string => `#project-${slugFor(projectId)}`
/** The issues of one project, or only those of some people. */
export const issuesHref = (
  projectId: string,
  { who = [], taker = null }: Omit<Filter, 'projectIds'> = {},
): string => `#issues-${listsOf([projectId, ...who], [], takers(taker))}`
/** One issue. It opens above the screen that it was opened from, and otherwise on its own page. */
export const issueHref = (issueId: string): string => `#issue-${slugFor(issueId)}`
/** What someone sees first. */
export const HOME_HREF = '#'
/** What changed in the plan of a period since a day. Without one, over the last week. */
export const changesHref = (periodId: string, since: Day | null = null): string =>
  `#changes-${listsOf([periodId, ...(since === null ? [] : [since])], [], [])}`
/** The same as a text, for someone outside the team. */
export const reportHref = (periodId: string, since: Day): string =>
  changesHref(periodId, since).replace('#changes', '#report')
/** Where the issues come from. */
export const SOURCES_HREF = '#sources'

export const goTo = (href: string): void => {
  globalThis.location.hash = href
}
/** Without a step for Back. */
export const replaceWith = (href: string): void => {
  globalThis.location.replace(href)
}

/** What the browser's history keeps about a screen, besides its link. */
type Kept = {
  isSuggesting?: boolean
  /** How many steps back the suggestion is. */
  fromSuggestion?: number
  isVisited?: boolean
  /** The link of the screen that an issue was opened from. */
  behind?: string
  /** For an issue that someone gave the whole page. */
  isWhole?: boolean
}
const kept = (): Kept => {
  const state: unknown = globalThis.history.state
  return typeof state === 'object' && state !== null ? state : {}
}
const keep = (more: Kept): void => {
  globalThis.history.replaceState({ ...kept(), ...more }, '')
}
/** Back and forward go to a visited screen, and the browser knows its place on the page. */
export const isFirstVisit = (): boolean => kept().isVisited !== true
export const visit = (): void => {
  keep({ isVisited: true })
}
export const wasSuggesting = (): boolean => kept().isSuggesting === true
/** Once the suggestion is open again, closing it is enough. */
export const forgetSuggestion = (): void => {
  if (wasSuggesting()) {
    keep({ isSuggesting: false })
  }
}
let nextFromSuggestion = 0
/** Right before a link in the suggestion opens, so that Back opens the suggestion again. */
export const leaveSuggestion = (): void => {
  keep({ isSuggesting: true })
  nextFromSuggestion = 1
}
/** Right before a link to the project next to this one opens, for someone who came from there. */
export const goOnFromSuggestion = (): void => {
  const steps = kept().fromSuggestion ?? 0
  nextFromSuggestion = steps === 0 ? 0 : steps + 1
}
export const goBackToSuggestion = (): void => {
  globalThis.history.go(-(kept().fromSuggestion ?? 1))
}

/** Saves a field, or a bar that the keys have moved, as if the person left it. */
export const leaveField = (): void => {
  const field = document.activeElement
  if (!(field instanceof HTMLElement)) {
    return
  }
  field.blur()
  // Chrome does nothing when the calendar button inside a date has the focus.
  if (document.activeElement === field) {
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  }
}

/** The first field with this name, on the screen or in a dialog above it. */
export const fieldNamed = (name: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[name="${CSS.escape(name)}"]`)
export const elementWithId = (id: string): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`)

type Target = string | (() => HTMLElement | null)

/** Once the screen is up to date, goes to a field, or to anything else that can be found then. */
export const focusSoon = (find: Target): void => {
  setTimeout(() => {
    const found = typeof find === 'string' ? fieldNamed(find) : find()
    found?.focus()
  })
}
/** The same on the next screen. */
export const focusNext = (find: Target | undefined): void => {
  if (find === undefined) {
    return
  }
  const focus = (): void => {
    focusSoon(find)
  }
  globalThis.addEventListener('hashchange', focus, { once: true })
}

export const parseRoute = (hash: string): Route => {
  const [, view, rest = null] = /^#([a-z]+)(?:-(.+))?$/u.exec(hash) ?? []
  const [first = '', projects = '', last = ''] = rest?.split('---') ?? []
  const [slug = null, ...people] = first === '' ? [] : first.split('--')
  if (view === 'team') {
    return { view, slug }
  }
  if (view === 'sources') {
    return { view, slug: null }
  }
  const who = people.length === 0 ? null : people.join('--')
  const taker = last === '' ? null : last
  if (view === 'board') {
    return { view, slug, who, projects: projects === '' ? null : projects, taker }
  }
  if (slug !== null && view === 'issues') {
    return { view, slug, who, taker }
  }
  if (slug !== null && (view === 'project' || view === 'issue')) {
    return { view, slug }
  }
  if (slug !== null && (view === 'changes' || view === 'report')) {
    const [since = ''] = people
    return { view, slug, since: /^\d{4}-\d{2}-\d{2}$/u.test(since) ? since : null }
  }
  if (view === 'people') {
    return { view: 'plan', by: 'person', slug }
  }
  return { view: 'plan', by: 'priority', slug: view === 'plan' ? slug : null }
}

/** The link of the screen that an issue is above, or `null` when it has a page of its own. */
const behindNow = (): string | null => (kept().isWhole === true ? null : (kept().behind ?? null))
/** Gives the open issue the whole page, or takes that back. Its link is the same, and Back goes where it always did. */
export const showWhole = (isWhole: boolean): void => {
  keep({ isWhole })
  globalThis.dispatchEvent(new HashChangeEvent('hashchange'))
}

/** An issue stays above its first screen, or on a page of its own when someone followed a link to it. */
const startIssue = (from: string | null): void => {
  if (kept().behind !== undefined || kept().isWhole !== undefined) {
    return
  }
  keep(from === null ? { isWhole: true } : { behind: from })
}

const subscribe = (onChange: () => void) => {
  const isIssue = (): boolean => parseRoute(globalThis.location.hash).view === 'issue'
  let last = isIssue() ? null : globalThis.location.hash
  if (isIssue()) {
    startIssue(null)
  }
  const follow = (): void => {
    // Leaving a field saves it, and so does leaving a bar that the keys have moved. But React does
    // not hear that once it is gone. A checkbox has nothing left to save, and can lead to a screen
    // that still has it.
    if (document.activeElement?.matches("input:not([type='checkbox']), textarea, .bar") === true) {
      leaveField()
    }
    // This one is a new screen, so nothing is kept about it yet.
    if (nextFromSuggestion > 0) {
      globalThis.history.replaceState({ fromSuggestion: nextFromSuggestion }, '')
    }
    nextFromSuggestion = 0
    if (!isIssue()) {
      last = globalThis.location.hash
    }
    // Kept in the browser's history, so that back and forward find it too.
    else {
      startIssue(last)
    }
    onChange()
  }
  globalThis.addEventListener('hashchange', follow)
  return () => {
    globalThis.removeEventListener('hashchange', follow)
  }
}

export const useHash = (): string => useSyncExternalStore(subscribe, () => globalThis.location.hash)
export const useBehind = (): string | null => useSyncExternalStore(subscribe, behindNow)
/** Whether the open issue was opened from another screen, also when it has the whole page. */
export const useHasBehind = (): boolean =>
  useSyncExternalStore(subscribe, () => kept().behind !== undefined)
/** Whether Back goes to the suggestion that this screen was opened from. */
export const useIsFromSuggestion = (): boolean =>
  useSyncExternalStore(subscribe, () => kept().fromSuggestion !== undefined)
