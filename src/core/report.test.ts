import { expect, it } from 'vitest'
import type { PlanEntry } from './history.ts'
import type { Period, PlannedProject } from './model.ts'
import { reportOn } from './report.ts'
import { idea, inDays, period, TODAY } from './testing.ts'

const entry = (projectId: string, day: number, fields: Partial<PlanEntry> = {}): PlanEntry => ({
  projectId,
  on: inDays(day),
  title: projectId,
  periodId: 'p',
  rank: 1,
  startOn: null,
  dueOn: null,
  finishedOn: null,
  personIds: [],
  issueIds: [],
  isGone: false,
  reason: '',
  ...fields,
})

const PERIOD = { id: 'p', teamId: 'core', endOn: inDays(30) }

it('puts each project that changed in one group, and leaves out what is for the team', () => {
  const before = ['done', 'dated', 'again', 'canceled', 'next', 'team', 'same']
  const history = [
    ...before.map((id) => entry(id, -9, id === 'again' ? { finishedOn: inDays(-9) } : {})),
    // Delivered counts more than a new date.
    entry('done', -2, { finishedOn: inDays(-2), dueOn: inDays(-1) }),
    entry('dated', -2, { dueOn: inDays(9) }),
    entry('later', -9, { dueOn: inDays(5) }),
    entry('later', -2, { dueOn: inDays(9) }),
    entry('again', -2),
    entry('new', -2),
    entry('from-before', -9, { periodId: 'before' }),
    entry('from-before', -2),
    entry('canceled', -2, { isGone: true }),
    entry('next', -2, { periodId: 'next' }),
    entry('team', -2, { personIds: ['ana'], issueIds: ['1'] }),
  ]
  const report = reportOn(PERIOD, inDays(-7), history, { projects: [], periods: [], today: TODAY })
  const ids = (group: 'delivered' | 'planned' | 'moved' | 'added' | 'stopped'): string[] =>
    report[group]
      .map(({ projectId }) => projectId)
      .toSorted((one, other) => one.localeCompare(other))
  expect(ids('delivered')).toStrictEqual(['done'])
  expect(ids('planned')).toStrictEqual(['dated'])
  expect(ids('moved')).toStrictEqual(['again', 'later'])
  expect(ids('added')).toStrictEqual(['from-before', 'new'])
  expect(ids('stopped')).toStrictEqual(['canceled', 'next'])
})

const lastWeek = (history: PlanEntry[]): ReturnType<typeof reportOn> =>
  reportOn(PERIOD, inDays(-7), history, { projects: [], periods: [], today: TODAY })

it('has the chosen day too, so that two weekly reports leave nothing out', () => {
  const history = [
    entry('a', -20),
    entry('a', -7, { finishedOn: inDays(-7) }),
    entry('b', -20),
    entry('b', -8, { finishedOn: inDays(-8) }),
  ]
  expect(lastWeek(history).delivered.map(({ projectId }) => projectId)).toStrictEqual(['a'])
})

it('remembers the first end date of something that was delivered later', () => {
  const moved = { dueOn: inDays(-1) }
  const history = [
    entry('a', -20, { dueOn: inDays(-5) }),
    entry('a', -6, { ...moved, reason: 'The supplier was late' }),
    entry('a', -1, { ...moved, finishedOn: inDays(-1) }),
  ]
  expect(lastWeek(history).delivered).toMatchObject([
    { firstEnd: inDays(-5), reasons: ['The supplier was late'] },
  ])
  // The plan knows it, also when it moved before this report.
  const project = idea('A1', { dueOn: inDays(-1), finishedOn: inDays(-1) })
  const { id } = project.project
  const plan = { ...project.plan, firstDueOn: inDays(-9) }
  const [told] = reportOn(
    PERIOD,
    inDays(-3),
    [entry(id, -6, moved), entry(id, -1, { ...moved, finishedOn: inDays(-1) })],
    { projects: [{ ...project, plan }], periods: [], today: TODAY },
  ).delivered
  expect(told?.firstEnd).toBe(inDays(-9))
})

it('keeps a reason to itself when it is for something that the report leaves out', () => {
  const later = { personIds: ['tom'], dueOn: inDays(9) }
  const history = [
    entry('a', -20, { personIds: ['ana'], dueOn: inDays(5) }),
    entry('a', -5, { personIds: ['tom'], dueOn: inDays(5), reason: 'Ana is ill' }),
    entry('a', -4, { ...later, rank: 2, reason: 'More urgent, for a day' }),
    entry('b', -20, { rank: 1.5 }),
    entry('a', -3, { ...later, dueOn: inDays(12), reason: 'More work' }),
    // A suggested person can go away with a new date.
    entry('a', -2, { personIds: [], dueOn: inDays(15), reason: 'Another supplier' }),
  ]
  const [moved] = lastWeek(history).moved
  expect(moved?.changes.map(({ kind }) => kind)).toStrictEqual(['end', 'people'])
  expect(moved?.reasons).toStrictEqual(['More urgent, for a day', 'More work', 'Another supplier'])
})

it('does not call it late when the date moved before the work started, or moved back', () => {
  const project = idea('A1', { dueOn: inDays(-1), finishedOn: inDays(-1) })
  const { id } = project.project
  const history = [
    entry(id, -20, { dueOn: inDays(-9) }),
    entry(id, -6, { dueOn: inDays(-1), reason: 'Another order' }),
    entry(id, -1, { dueOn: inDays(-1), finishedOn: inDays(-1) }),
  ]
  const whole = { projects: [project], periods: [], today: TODAY }
  expect(reportOn(PERIOD, inDays(-7), history, whole).delivered).toMatchObject([
    { firstEnd: null, reasons: [] },
  ])
})

it('asks for a decision about what changes the promise, also for what is left of before', () => {
  const late = { startOn: inDays(-20), dueOn: inDays(-3) }
  const old = period({ id: 'old', endOn: inDays(-1) })
  const now = period()
  const periods = [old, now]
  const inPeriod = (one: PlannedProject, where: Period): PlannedProject => ({
    ...one,
    period: where,
    plan: { ...one.plan, periodId: where.id },
  })
  const projects = [
    inPeriod(idea('A1', late), now),
    inPeriod(idea('A2', { startOn: inDays(3), dueOn: inDays(9) }), now),
    inPeriod(idea('A3', late), old),
  ]
  const report = reportOn(now, inDays(-7), [], { projects, periods, today: TODAY })
  expect(report.before.map(({ project }) => project.title)).toStrictEqual(['A3'])
  expect(
    report.toDecide.map(({ planned, signals }) => [planned.project.title, signals[0]?.kind]),
  ).toStrictEqual([
    ['A3', 'likely-late'],
    ['A1', 'likely-late'],
  ])
  const over = reportOn(old, inDays(-7), [], { projects, periods, today: TODAY })
  expect(over.before).toStrictEqual([])
})

it('has what happened to the projects that an earlier period did not finish', () => {
  const old = period({ id: 'old', startOn: inDays(-60), endOn: inDays(-5) })
  const now = period()
  const before = { periodId: 'old' }
  const history = [
    ...['a', 'b', 'c', 'd', 'e'].map((id) => entry(id, -20, before)),
    // Before the period was over, it belongs to that one.
    entry('a', -6, { ...before, finishedOn: inDays(-6) }),
    entry('b', -3, { ...before, finishedOn: inDays(-3) }),
    entry('c', -3, { ...before, isGone: true }),
    entry('d', -3, { ...before, dueOn: inDays(9) }),
    entry('e', -3, { periodId: 'p' }),
  ]
  const whole = { projects: [], periods: [old, now], today: TODAY }
  const report = reportOn(now, inDays(-7), history, whole)
  const told = (['delivered', 'planned', 'moved', 'added', 'stopped'] as const).map((group) =>
    report[group].map(({ projectId, leftFrom }) => [projectId, leftFrom?.id ?? null]),
  )
  expect(told).toStrictEqual([[['b', 'old']], [['d', 'old']], [], [['e', null]], [['c', 'old']]])
})

it('tells what two earlier periods left once, and only what is not in another period', () => {
  const older = period({ id: 'older', startOn: inDays(-60), endOn: inDays(-20) })
  const old = period({ id: 'old', startOn: inDays(-19), endOn: inDays(-5) })
  const next = period({ id: 'next', startOn: inDays(40), endOn: inDays(60) })
  const inOlder = { periodId: 'older' }
  const inOld = { periodId: 'old' }
  const history = [
    ...['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => entry(id, -30, inOlder)),
    ...['a', 'b', 'c', 'd', 'e'].map((id) => entry(id, -18, inOld)),
    entry('f', -2, { periodId: 'p' }),
    // It came into the period of the report, and was out of it again a day later.
    entry('g', -4, { periodId: 'next' }),
    entry('g', -3, { periodId: 'next', isGone: true }),
    entry('b', -3, { ...inOld, finishedOn: inDays(-3) }),
    entry('c', -3, { ...inOld, isGone: true }),
    entry('d', -3, { periodId: null }),
    // Finished in time, but nobody opened the tool until the period was over.
    entry('e', -3, { ...inOld, finishedOn: inDays(-5) }),
  ]
  const whole = { projects: [], periods: [older, old, period(), next], today: TODAY }
  const report = reportOn(next, inDays(-28), history, whole)
  const told = (['delivered', 'planned', 'moved', 'added', 'stopped'] as const).map((group) =>
    report[group].map(({ projectId, leftFrom }) => [projectId, leftFrom?.id ?? null]),
  )
  expect(told).toStrictEqual([
    [
      ['b', 'old'],
      ['e', null],
    ],
    [],
    [],
    [],
    [
      ['c', 'old'],
      ['d', 'old'],
      ['g', 'older'],
    ],
  ])
})

it('has no reason for another date of a project that is new in the plan', () => {
  const history = [
    entry('a', -9),
    entry('b', -4, { dueOn: inDays(5), reason: 'A new law' }),
    entry('b', -2, { dueOn: inDays(9), reason: 'The client asked' }),
  ]
  const report = reportOn(period(), inDays(-7), history, {
    projects: [],
    periods: [period()],
    today: TODAY,
  })
  expect(report.added.map(({ reasons }) => reasons)).toStrictEqual([['A new law']])
})
