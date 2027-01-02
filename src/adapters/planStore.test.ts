import { expect, it, vi } from 'vitest'
import type { PlanEntry } from '../core/history.ts'
import { createPlanStore } from './planStore.ts'

const entry: PlanEntry = {
  projectId: 'a',
  on: '2026-03-02',
  title: 'A',
  periodId: 'p',
  rank: 1,
  startOn: null,
  dueOn: null,
  finishedOn: null,
  personIds: [],
  issueIds: [],
  isGone: false,
  reason: '',
}

it('keeps the history apart, so that it never writes the plan, and the plan never writes it', async () => {
  let history: PlanEntry[] = []
  const update = vi.fn(async () => undefined)
  const loadHistory = vi.fn(async () => history)
  const store = createPlanStore({
    load: async () => ({ teams: [], people: [], periods: [], plans: [] }),
    update,
    loadHistory,
    updateHistory: async (change) => {
      history = change(history)
    },
  })
  await store.saveHistory([entry])
  await store.saveReason('a', entry.on, 'More work')
  expect(update).not.toHaveBeenCalled()
  expect((await store.load()).history).toStrictEqual([{ ...entry, reason: 'More work' }])
  loadHistory.mockClear()
  await store.updatePlan('a', { rank: 2 })
  expect(update).toHaveBeenCalledOnce()
  expect(loadHistory).not.toHaveBeenCalled()
})
