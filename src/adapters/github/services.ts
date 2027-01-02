/** Projects and issues in GitHub, and the plan in files. See `server.ts`. */
import { dayOf } from '../../core/day.ts'
import type { PlanEntry } from '../../core/history.ts'
import { isNormalizedError, noThrow } from '../../noThrow.ts'
import { Refusal, type Services } from '../../ports.ts'
import { createPlanStore, type Plans } from '../planStore.ts'
import { createGithubSources, isChosen, type Repository } from './sources.ts'
import { type Attach, createGithubTracker, type Saved, type Send } from './tracker.ts'
import { trusted } from './trusted.ts'

const call = async (address: string, options?: RequestInit): Promise<unknown> => {
  const response = await fetch(address, options)
  const answer: unknown = await response.json()
  if (!response.ok) {
    throw new Error(`${address}: ${JSON.stringify(answer)}`)
  }
  return answer
}

type Problem = { type?: string; path?: unknown[] }
const PLACES = new Set<unknown>(['repository', 'viewer', 'nodes'])
const LINKS = new Set<unknown>(['blockedBy', 'relatesTo'])
/**
 * A repository that is gone, or closed to this person, or an issue in one, such as one that blocks
 * another, or one that someone deleted a moment ago. The answer has `null` in its place.
 */
const isLost = ({ type = '', path }: Problem): boolean =>
  ['NOT_FOUND', 'FORBIDDEN'].includes(type) &&
  (PLACES.has(path?.[0]) || path?.some((step) => LINKS.has(step)) === true)

const send: Send = async <Answer>(query: string, variables: Record<string, unknown>) => {
  const answer = trusted<{ data: Answer; errors?: Problem[]; message?: string }>(
    await call('/github', { method: 'POST', body: JSON.stringify({ query, variables }) }),
  )
  const isOnlyLost =
    answer.errors?.every((problem) => isLost(problem)) ?? answer.message === undefined
  if (!isOnlyLost) {
    throw new Error(JSON.stringify(answer))
  }
  return answer.data
}

/** In base64, because JSON has no place for the bytes. */
const textOf = async (file: File): Promise<string> => {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  for (const byte of bytes) {
    text += String.fromCodePoint(byte)
  }
  return btoa(text)
}

const attach: Attach = async (to, images) => {
  const files = await Promise.all(
    images.map(async ({ name, file }) => ({ name, data: await textOf(file) })),
  )
  const answer = await noThrow(async () =>
    call('/images', { method: 'POST', body: JSON.stringify({ ...to, files }) }),
  )
  if (isNormalizedError(answer)) {
    throw answer.message.includes('unknown flag')
      ? new Refusal('To add images, first update the gh program that this tool uses.')
      : answer
  }
}

const savedFile = <T>(name: string, first: T): Saved<T> => ({
  load: async () => trusted<T | null>(await call(`/saved/${name}`)) ?? first,
  save: async (next) => {
    await call(`/saved/${name}`, { method: 'PUT', body: JSON.stringify(next) })
  },
})

export const createGithubServices = (): Services => {
  const repos = savedFile<Repository[]>('sources', [])
  const plans = savedFile<Omit<Plans, 'history'>>('plan', {
    teams: [],
    people: [],
    periods: [],
    plans: [],
  })
  // Apart, because it only grows, and every change of the plan writes the whole file.
  const changes = savedFile<PlanEntry[]>('changes', [])
  const loadPlans = async (): Promise<Plans> => {
    const [plan, history] = await Promise.all([plans.load(), changes.load()])
    return { ...plan, history }
  }
  return {
    tracker: createGithubTracker({
      send,
      attach,
      repos: {
        load: async () => {
          const all = await repos.load()
          return all.filter((one) => isChosen(one))
        },
      },
      history: savedFile('history', {}),
      dates: savedFile('dates', {}),
    }),
    sources: createGithubSources(send, repos),
    planStore: createPlanStore({
      load: loadPlans,
      update: async (change) => {
        const { history, ...before } = await loadPlans()
        const { history: nextHistory, ...next } = change({ ...before, history })
        if (nextHistory) {
          await changes.save(nextHistory)
        }
        if (Object.keys(next).length > 0) {
          await plans.save({ ...before, ...next })
        }
      },
    }),
    today: () => dayOf(new Date()),
  }
}
