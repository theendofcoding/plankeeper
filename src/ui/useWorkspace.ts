import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Day } from '../core/day.ts'
import { missingEntries, type PlanEntry, withEntries } from '../core/history.ts'
import {
  type Issue,
  type Period,
  type Person,
  type PlannedProject,
  planProjects,
  type Project,
  type ProjectPlan,
  type Source,
  type StoredPeriod,
  type Team,
} from '../core/model.ts'
import { allPeriods } from '../core/periods.ts'
import { isNormalizedError, noThrow } from '../noThrow.ts'
import { type PlanStore, Refusal, type Services, type SourceStore, type Tracker } from '../ports.ts'
import { hasDrafts } from './drafts.ts'

/** Of something that is being canceled or deleted, and that no screen shows anymore. */
type Leaving = { isGone?: boolean }

type Data = {
  projects: (Project & Leaving)[]
  issues: (Issue & Leaving)[]
  people: Person[]
  sources: Source[]
  /** For someone who wants one of them back. */
  removed: Source[]
  /** Everyone who was ever added to a team. */
  added: Person[]
  teams: Team[]
  periods: StoredPeriod[]
  /** Also of projects that are not on the screen, because their source was removed. */
  plans: ProjectPlan[]
  history: PlanEntry[]
  today: Day
}

const ONE_MINUTE = 60_000

export type Notice = {
  text: string
  undo?: () => Promise<unknown>
  /** Until someone closes it or changes something else, for what a whole team looks at first. */
  stays?: true
  /** Where to go from here, and the name of the field to start in. */
  link?: { text: string; href: string; field?: string }
}

/** How a change ended. A person already read about one that was not saved. */
export type Outcome = 'saved' | 'not-saved'

/** For a message that comes without a change. It still waits for its turn. */
export const noChange = async (): Promise<undefined> => undefined

/** Of an issue, or of the project with this id. */
type Expected = Pick<Issue, 'id'> & Partial<Issue & Project> & Leaving

type RunOptions<Result> = {
  /** It can be made from what the change returns, such as a new issue. */
  notice?: Notice | ((result: Result) => Notice) | undefined
  /**
   * Shows an issue or a project as it will be, and the notice with it, for what should not wait for
   * a slow tracker.
   */
  expected?: Expected
}

/** Everything the screens show, and the way to change it. */
export type Workspace = Omit<Data, 'projects' | 'issues' | 'periods' | 'people' | 'added'> & {
  projects: PlannedProject[]
  /** The issues that belong to no project. */
  support: Issue[]
  /** Everyone who has work in the tracker, or is on a team. */
  people: Person[]
  /** Each team's own ones, oldest first. */
  periods: Period[]
  /** Whether anything was saved in a period. Until then, its dates follow from the one before. */
  isUsed: (period: Period) => boolean
  nameOf: (personId: string) => string
  tracker: Tracker
  sourceStore: SourceStore
  planStore: PlanStore
  /** Saves a change, then reloads. Changes run one at a time. */
  run: <Result>(change: () => Promise<Result>, options?: RunOptions<Result>) => Promise<Outcome>
}

/**
 * Stores a period right before something is saved in it for the first time. The ones before it are
 * stored too: the next ones follow from the last one, so they would be gone.
 */
const storingPeriods = (store: PlanStore, unused: readonly StoredPeriod[]): PlanStore => {
  const keep = async (periodId: string | null | undefined): Promise<void> => {
    const period = unused.find(({ id }) => id === periodId)
    if (!period) {
      return
    }
    const upTo = unused.filter(
      ({ teamId, startOn }) => teamId === period.teamId && startOn <= period.startOn,
    )
    for (const one of upTo) {
      await store.createPeriod(one)
    }
  }
  // One by one, because an adapter can be a class, and copying one leaves its methods behind.
  return {
    load: async () => store.load(),
    createTeam: async (...args) => store.createTeam(...args),
    updateTeam: async (...args) => store.updateTeam(...args),
    addMember: async (...args) => store.addMember(...args),
    saveMember: async (...args) => store.saveMember(...args),
    removeMember: async (...args) => store.removeMember(...args),
    createPeriod: async (...args) => store.createPeriod(...args),
    setWorksOn: async (...args) => store.setWorksOn(...args),
    saveHistory: async (...args) => store.saveHistory(...args),
    saveReason: async (...args) => store.saveReason(...args),
    updatePeriod: async (id, fields) => {
      await keep(id)
      await store.updatePeriod(id, fields)
    },
    saveTurn: async (periodId, turn) => {
      await keep(periodId)
      await store.saveTurn(periodId, turn)
    },
    updatePlan: async (projectId, fields) => {
      await keep(fields.periodId)
      await store.updatePlan(projectId, fields)
    },
  }
}

type TrackerWatch = {
  watched: Tracker
  watchedSources: SourceStore
  isChanged: () => boolean
  startOver: () => void
}

/**
 * Knows whether a change went to the tracker since it was read. So a slow one is only read again
 * when it has to be.
 */
const watchTracker = (tracker: Tracker, sources: SourceStore): TrackerWatch => {
  let isChanged = false
  const change = <Args extends unknown[], Result>(save: (...args: Args) => Promise<Result>) => {
    return async (...args: Args): Promise<Result> => {
      isChanged = true
      return save(...args)
    }
  }
  // One by one, for the same reason as above.
  const watched: Tracker = {
    name: tracker.name,
    logo: tracker.logo,
    findPeopleBy: tracker.findPeopleBy,
    load: async () => tracker.load(),
    profileOf: (handle) => tracker.profileOf(handle),
    findPeople: async (text) => tracker.findPeople(text),
    loadDetails: async (...args) => tracker.loadDetails(...args),
    createProject: change(async (...args) => tracker.createProject(...args)),
    updateProject: change(async (...args) => tracker.updateProject(...args)),
    createIssue: change(async (...args) => tracker.createIssue(...args)),
    updateIssue: change(async (...args) => tracker.updateIssue(...args)),
    moveIssue: change(async (...args) => tracker.moveIssue(...args)),
    setProject: change(async (...args) => tracker.setProject(...args)),
    setBlockedBy: change(async (...args) => tracker.setBlockedBy(...args)),
    setRelated: change(async (...args) => tracker.setRelated(...args)),
    cancel: change(async (...args) => tracker.cancel(...args)),
    restore: change(async (...args) => tracker.restore(...args)),
    remove: change(async (...args) => tracker.remove(...args)),
    addComment: change(async (...args) => tracker.addComment(...args)),
    updateComment: change(async (...args) => tracker.updateComment(...args)),
  }
  const { one, many, howItWorks, findBy, whenItFails } = sources
  const watchedSources: SourceStore = {
    one,
    many,
    howItWorks,
    findBy,
    whenItFails,
    sourceIdOf: (id) => sources.sourceIdOf(id),
    find: async (text) => sources.find(text),
    add: change(async (...args) => sources.add(...args)),
    remove: change(async (...args) => sources.remove(...args)),
    loadRemoved: async () => sources.loadRemoved(),
  }
  return {
    watched,
    watchedSources,
    isChanged: () => isChanged,
    startOver: () => {
      isChanged = false
    },
  }
}

/** Does this step once the one before it is over. */
const after = async <Result>(
  before: Promise<unknown>,
  step: () => Promise<Result>,
): Promise<Result> => {
  await before
  return step()
}

type WorkspaceState = {
  /** `null` until it is loaded. */
  workspace: Workspace | null
  failed: boolean
  notice: Notice | null
  dismiss: () => void
}

export const useWorkspace = ({ tracker, sources, planStore, today }: Services): WorkspaceState => {
  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const queueRef = useRef<Promise<unknown>>(Promise.resolve())
  /** How many changes are not saved yet. Loading then would show them undone for a moment. */
  const unsavedRef = useRef(0)
  const lastRunRef = useRef(0)
  /** What the tracker said last, for a change that turns out not to be saved. */
  const loadedRef = useRef<Data | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)

  const { watched, watchedSources, isChanged, startOver } = useMemo(
    () => watchTracker(tracker, sources),
    [tracker, sources],
  )
  /** `known` is what the tracker said last, when only the plan can be different now. */
  const fetchData = useCallback(
    async (known: Data | null = null): Promise<Data> => {
      const [{ projects, issues, people, sources: chosen }, plan, removed] = await Promise.all([
        known ?? tracker.load(),
        planStore.load(),
        sources.loadRemoved(),
      ])
      if (!known) {
        startOver()
      }
      const work = { projects, issues, people, sources: chosen, removed }
      // Someone can have changed it in the tracker too, so each look at the plan compares.
      const entries = missingEntries(
        planProjects(work, { periods: [], plans: plan.plans }),
        plan.history,
        today(),
        (id) => chosen.some((source) => !source.isLost && source.id === sources.sourceIdOf(id)),
      )
      if (entries.length > 0) {
        const saved = await noThrow(async () => planStore.saveHistory(entries))
        if (isNormalizedError(saved)) {
          // The plan itself is fine. The next look finds the same.
          console.error(saved.cause)
        }
      }
      const history = withEntries(plan.history, entries)
      loadedRef.current = { ...plan, ...work, history, added: plan.people, today: today() }
      return loadedRef.current
    },
    [tracker, sources, planStore, today, startOver],
  )

  useEffect(() => {
    const start = async (): Promise<void> => {
      const next = await noThrow(fetchData)
      if (isNormalizedError(next)) {
        console.error(next.cause)
        setFailed(true)
        return
      }
      setData((now) => (now && unsavedRef.current > 0 ? now : next))
    }
    queueRef.current = after(queueRef.current, start)
  }, [fetchData])

  // A tab can stay open overnight, and must not save yesterday as the day something happened.
  useEffect(() => {
    const refresh = async (): Promise<void> => {
      if (unsavedRef.current > 0) {
        return
      }
      const next = await noThrow(fetchData)
      if (isNormalizedError(next)) {
        // It tries again in a minute.
        console.error(next.cause)
        return
      }
      if (unsavedRef.current > 0) {
        return
      }
      setData((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next))
    }
    // What others changed shows within a minute, and right away for someone who comes back.
    const look = (): void => {
      setData((now) => (now && now.today !== today() ? { ...now, today: today() } : now))
      if (document.visibilityState === 'hidden') {
        return
      }
      queueRef.current = after(queueRef.current, refresh)
    }
    const stay = (event: BeforeUnloadEvent): void => {
      if (unsavedRef.current > 0 || hasDrafts()) {
        event.preventDefault()
      }
    }
    window.addEventListener('beforeunload', stay)
    const timer = setInterval(look, ONE_MINUTE)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      window.removeEventListener('beforeunload', stay)
      document.removeEventListener('visibilitychange', look)
    }
  }, [today, fetchData])

  const run = useCallback(
    async <Result>(
      change: () => Promise<Result>,
      { notice: next, expected }: RunOptions<Result> = {},
    ): Promise<Outcome> => {
      unsavedRef.current += 1
      lastRunRef.current += 1
      const thisRun = lastRunRef.current
      const show = (fields: (Partial<Issue & Project> & Leaving) | undefined): void => {
        const withFields = <One extends Issue | Project>(one: One): One =>
          one.id === expected?.id ? { ...one, ...fields } : one
        setData(
          (now) =>
            now && {
              ...now,
              projects: now.projects.map((one) => withFields(one)),
              issues: now.issues.map((one) => withFields(one)),
            },
        )
      }
      if (expected) {
        show(expected)
      }
      // What shows at once can be undone at once. And the undo of the change before this one would
      // now undo the wrong thing.
      const isShown = expected !== undefined && typeof next !== 'function'
      setNotice(isShown ? (next ?? null) : null)
      const save = async (): Promise<Outcome> => {
        const said = await noThrow(async () => {
          const result = await change()
          return typeof next === 'function' ? next(result) : (next ?? null)
        })
        const isSaved = !isNormalizedError(said)
        if (!isSaved) {
          const { cause } = said
          console.error(cause)
          if (expected) {
            const { issues = [], projects = [] } = loadedRef.current ?? {}
            const before = [...issues, ...projects].find(({ id }) => id === expected.id)
            show({ isGone: false, ...before })
          }
          const { message: text, link } =
            cause instanceof Refusal
              ? cause
              : { message: 'That change could not be saved. Try again.', link: undefined }
          setNotice({ text, ...(link && { link }), stays: true })
        }
        unsavedRef.current -= 1
        const outcome = isSaved ? 'saved' : 'not-saved'
        // Also after a failure: a change made of several saves may have saved some of them.
        const isPlanOnly = isSaved && !isChanged()
        const latest = await noThrow(async () => fetchData(isPlanOnly ? loadedRef.current : null))
        if (isNormalizedError(latest)) {
          console.error(latest.cause)
          // What was not saved matters more, and the screen has said that by now.
          if (isSaved) {
            setNotice((now) =>
              now?.stays
                ? now
                : {
                    text: 'Saved, but the latest plan could not be loaded. Reload the page.',
                    stays: true,
                  },
            )
          }
          return outcome
        }
        // Someone can have moved the next card by now.
        if (unsavedRef.current === 0) {
          setData(latest)
        }
        // Together with what it is about. The message of a newer change stays, with its undo. So
        // does one about a change before this one that could not be saved.
        if (isSaved && !isShown && thisRun === lastRunRef.current) {
          setNotice((now) => (now?.stays ? now : said))
        }
        return outcome
      }
      const result = after(queueRef.current, save)
      queueRef.current = result
      return result
    },
    [fetchData, isChanged],
  )

  const workspace = useMemo((): Workspace | null => {
    if (!data) {
      return null
    }
    const { teams } = data
    const isMember = ({ id }: Person): boolean =>
      teams.some(({ members }) => members.some(({ personId }) => personId === id))
    // The tracker has the latest name.
    const isNew = ({ id }: Person): boolean => data.people.every((one) => one.id !== id)
    const added = data.added.filter((person) => isNew(person))
    const named = [...data.people, ...added]
    const { periods, unused } = allPeriods(teams, data.periods, data.today)
    const issues = data.issues.filter(({ isGone }) => isGone !== true)
    return {
      people: [...data.people, ...added.filter((person) => isMember(person))],
      teams,
      sources: data.sources,
      removed: data.removed,
      plans: data.plans,
      history: data.history,
      periods,
      isUsed: ({ id }) => data.periods.some((one) => one.id === id),
      projects: planProjects(
        {
          projects: data.projects.filter(({ isGone }) => isGone !== true),
          issues,
        },
        { ...data, periods },
      ),
      support: issues.filter(({ projectId }) => projectId === null),
      nameOf: (personId) => named.find((one) => one.id === personId)?.name ?? 'Unknown person',
      tracker: watched,
      sourceStore: watchedSources,
      planStore: storingPeriods(planStore, unused),
      today: data.today,
      run,
    }
  }, [data, watched, watchedSources, planStore, run])

  // An undo can change something that is not on screen, so it says that it worked.
  const shown = useMemo((): Notice | null => {
    const undo = notice?.undo
    if (!undo) {
      return notice
    }
    const undoAndSay = async (): Promise<void> => {
      await undo()
      setNotice((now) => now ?? { text: 'Undone.' })
    }
    return { ...notice, undo: undoAndSay }
  }, [notice])
  const dismiss = useCallback(() => {
    setNotice(null)
  }, [])
  return { workspace, failed, notice: shown, dismiss }
}
