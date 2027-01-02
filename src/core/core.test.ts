import { describe, expect, it } from 'vitest'
import { daysWaiting, hasRow, isRecent, issuesOnBoard } from './board.ts'
import {
  addDays,
  type Day,
  dayOf,
  daysBetween,
  daysOf,
  formatDay,
  formatMoment,
  isWorkday,
} from './day.ts'
import {
  defaultPlan,
  type Issue,
  type PlannedProject,
  type Project,
  type ProjectPlan,
  type Status,
} from './model.ts'
import { byPriority, lastRank, moveDates, projectState, rankAt } from './planning.ts'
import { forecastFinish, progressHistory, progressOn } from './progress.ts'
import { type Health, healthOf, type Signal, signalsFor } from './signals.ts'

const TODAY = '2026-03-31'
const ago = (days: number): Day => addDays(TODAY, -days)

const issue = (createdOn: Day, changes: [Day, Status][] = []): Issue => ({
  id: 'T-1',
  key: 'T-1',
  url: null,
  projectId: 'E-1',
  title: 'Issue',
  description: '',
  canDelete: true,
  assigneeId: null,
  createdOn,
  createdAt: '',
  statusChanges: changes.map(([on, to]) => ({ on, to })),
  blockedByIds: [],
  relatedIds: [],
})

const project = (extra: Partial<Project> = {}): Project => ({
  id: 'E-1',
  key: 'E-1',
  sourceId: 's',
  url: null,
  title: 'Project',
  description: '',
  canDelete: true,
  ownerId: null,
  startOn: ago(20),
  dueOn: null,
  finishedOn: null,
  blockedByIds: [],
  relatedIds: [],
  ...extra,
})

describe('days', () => {
  it('crosses months and daylight saving changes', () => {
    expect(addDays('2026-02-27', 3)).toBe('2026-03-02')
    expect(daysBetween('2026-03-01', '2026-04-01')).toBe(31)
  })

  it('knows a weekend', () => {
    // March 2, 2026 is a Monday.
    const week = daysOf({ from: '2026-03-02', to: '2026-03-08' })
    expect(week.filter(isWorkday)).toStrictEqual(week.slice(0, 5))
  })

  it('uses the local date', () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})

describe('formatting a day', () => {
  it('adds the year when the day is far away', () => {
    expect(formatDay('2026-04-05', TODAY)).toBe('Apr 5')
    expect(formatDay('2027-03-31', TODAY)).toBe('Mar 31, 2027')
  })

  it('adds the time of a moment, where the viewer is', () => {
    const at = (year: number): string =>
      formatMoment(new Date(year, 2, 5, 14, 5).toISOString(), TODAY)
    expect(at(2026)).toMatch(/^Mar 5, 2:05\sPM$/u)
    expect(at(2025)).toMatch(/^Mar 5, 2025, 2:05\sPM$/u)
  })
})

describe('planning', () => {
  it('empties the other date when one passes it', () => {
    const dates = { startOn: '2026-03-01', dueOn: '2026-03-11' }
    expect(moveDates(dates, { startOn: '2026-03-11' })).toStrictEqual({
      ...dates,
      startOn: '2026-03-11',
    })
    expect(moveDates(dates, { startOn: '2026-04-01' })).toStrictEqual({
      startOn: '2026-04-01',
      dueOn: null,
    })
    expect(moveDates(dates, { dueOn: '2026-02-11' })).toStrictEqual({
      startOn: null,
      dueOn: '2026-02-11',
    })
    expect(moveDates(dates, { dueOn: null })).toStrictEqual({ ...dates, dueOn: null })
  })

  it('only calls a project finished when a person said so', () => {
    expect(projectState(project(), TODAY)).toBe('active')
    expect(projectState(project({ startOn: addDays(TODAY, 1) }), TODAY)).toBe('not-started')
    expect(projectState(project({ finishedOn: ago(1) }), TODAY)).toBe('finished')
  })
})

describe('priority', () => {
  const ranked = (...ranks: number[]): PlannedProject[] =>
    ranks.map((rank) => ({
      project: project(),
      plan: { ...defaultPlan('E-1'), periodId: 'p', rank },
      period: null,
      issues: [],
    }))

  it('puts the lowest rank first, and a new project last', () => {
    expect(byPriority(ranked(3, 1, 2)).map(({ plan }) => plan.rank)).toStrictEqual([1, 2, 3])
    const plans = ranked(3, 1, 2).map(({ plan }) => plan)
    expect(lastRank(plans, 'p')).toBe(4)
    expect(lastRank(plans, 'other')).toBe(1)
  })

  it('finds a rank for any place among the others', () => {
    const others = ranked(1, 2, 4)
    expect(rankAt(others, 0)).toBeLessThan(1)
    expect(rankAt(others, 2)).toBe(3)
    expect(rankAt(others, 3)).toBeGreaterThan(4)
    expect(rankAt([], 0)).toBe(1)
  })

  it('gives no project the rank of one that nobody sees now', () => {
    const others = ranked(2, 4)
    const plans = ranked(1, 2, 3, 4, 5).map(({ plan }) => plan)
    expect(rankAt(others, 0, plans)).toBe(0)
    expect(rankAt(others, 1, plans)).toBe(2.5)
    expect(rankAt(others, 2, plans)).toBe(6)
    expect(rankAt([], 0, plans)).toBe(0)
  })
})

describe('progress', () => {
  it('counts issues as they stood on each day, including reopened ones', () => {
    const issues = [
      issue(ago(10), [
        [ago(8), 'done'],
        [ago(4), 'in-progress'],
      ]),
      issue(ago(5)),
    ]
    expect(progressOn(issues, ago(8))).toStrictEqual({ done: 1, total: 1 })
    expect(progressOn(issues, TODAY)).toStrictEqual({ done: 0, total: 2 })
  })

  it('stops the history on the day the project finished', () => {
    const history = progressHistory(project({ finishedOn: ago(15) }), [issue(ago(20))], TODAY)
    expect(history).toHaveLength(6)
    expect(history.at(-1)?.on).toBe(ago(15))
  })
})

const doneIssues = (days: number[], open: number): Issue[] => [
  ...days.map((day) => issue(ago(28), [[ago(day), 'done']])),
  ...Array.from({ length: open }, () => issue(ago(28))),
]

describe('forecast', () => {
  it('waits for 14 days and 3 finished issues', () => {
    expect(forecastFinish(ago(13), doneIssues([5, 5, 5], 1), TODAY).kind).toBe('too-early')
    expect(forecastFinish(ago(28), doneIssues([5, 5], 1), TODAY).kind).toBe('too-early')
  })

  it('gives a range from the overall and the recent pace', () => {
    // 4 in 28 days overall, 3 of them in the last 14 days, 3 left.
    expect(forecastFinish(ago(28), doneIssues([20, 10, 5, 2], 3), TODAY)).toStrictEqual({
      kind: 'range',
      earliest: addDays(TODAY, 14),
      latest: addDays(TODAY, 21),
    })
  })

  it('rounds up to whole days', () => {
    // 5 in 28 days overall, 4 of them in the last 14 days, 3 left: 10.5 and 16.8 days.
    expect(forecastFinish(ago(28), doneIssues([20, 10, 5, 2, 2], 3), TODAY)).toMatchObject({
      earliest: addDays(TODAY, 11),
      latest: addDays(TODAY, 17),
    })
  })

  it('is ready today when nothing is left', () => {
    expect(forecastFinish(ago(28), doneIssues([20, 20, 20], 0), TODAY)).toStrictEqual({
      kind: 'range',
      earliest: TODAY,
      latest: TODAY,
    })
  })

  it('has no pace when every issue was finished before the start', () => {
    expect(forecastFinish(ago(14), doneIssues([20, 20, 20], 1), TODAY)).toStrictEqual({
      kind: 'no-pace',
    })
  })

  it('has no latest date when nothing finished recently', () => {
    expect(forecastFinish(ago(28), doneIssues([20, 20, 20], 3), TODAY)).toMatchObject({
      kind: 'range',
      latest: null,
    })
  })
})

describe('signals', () => {
  const kinds = (
    subject: Project,
    issues: Issue[],
    plan: Partial<ProjectPlan> = {},
  ): Signal['kind'][] =>
    signalsFor(
      {
        project: subject,
        plan: { ...defaultPlan(subject.key), ...plan },
        period: null,
        issues,
      },
      { projects: [], periods: [], today: TODAY },
    ).map((signal) => signal.kind)

  it('separates likely late from at risk', () => {
    const issues = doneIssues([20, 10, 5, 2], 3)
    const due = (days: number): Project =>
      project({ startOn: ago(28), dueOn: addDays(TODAY, days) })
    expect(kinds(due(13), issues)).toStrictEqual(['likely-late'])
    expect(kinds(due(14), issues)).toStrictEqual(['date-at-risk'])
    expect(kinds(due(21), issues)).toStrictEqual([])
  })

  it('is at risk when nothing finished in the last 14 days', () => {
    const due = project({ startOn: ago(28), dueOn: addDays(TODAY, 90) })
    expect(kinds(due, doneIssues([20, 20, 20], 3))).toStrictEqual(['date-at-risk', 'stalled'])
  })

  it('is late once the end date has passed, even without a forecast', () => {
    expect(kinds(project({ dueOn: ago(1) }), [issue(ago(2))])).toContain('likely-late')
    expect(kinds(project({ dueOn: TODAY }), [issue(ago(2))])).not.toContain('likely-late')
  })

  it('is only on track when the pace says so', () => {
    const health = (subject: Project, issues: Issue[]): Health =>
      healthOf(
        { project: subject, plan: defaultPlan(subject.id), period: null, issues },
        { projects: [], periods: [], today: TODAY },
      )
    const due = (days: number): Project =>
      project({ startOn: ago(28), dueOn: addDays(TODAY, days) })
    const issues = doneIssues([20, 10, 5, 2], 3)
    expect(health(due(21), issues)).toBe('on-track')
    expect(health(due(13), issues)).toBe('late')
    expect(health(project({ startOn: ago(5), dueOn: TODAY }), doneIssues([2], 1))).toBe('early')
    expect(health(project({ startOn: ago(28) }), issues)).toBe('undated')
    // Then someone has to ask, whatever its dates say, unless it is late.
    const allDone = doneIssues([20, 10, 5], 0)
    expect(health(due(21), allDone)).toBe('all-done')
    expect(health(project({ startOn: ago(28) }), allDone)).toBe('all-done')
    expect(health(due(-1), allDone)).toBe('late')
    // Everything was finished before the start, and nothing since.
    const moved = project({ startOn: ago(20), dueOn: addDays(TODAY, 5) })
    expect(health(moved, doneIssues([25, 24, 23], 3))).toBe('attention')
  })

  it('notices a slow start, before there is a pace', () => {
    const due = (started: number, days: number): Project =>
      project({ startOn: ago(started), dueOn: addDays(TODAY, days) })
    const oneOfTen = doneIssues([5], 9)
    expect(kinds(due(13, 27), oneOfTen)).toStrictEqual([])
    expect(kinds(due(14, 26), oneOfTen)).toStrictEqual(['slow-start'])
    // Half of a short one is enough to tell.
    expect(kinds(due(6, 5), oneOfTen)).toStrictEqual(['slow-start'])
    // One of two is ahead of an even pace.
    expect(kinds(due(14, 26), doneIssues([5], 1))).toStrictEqual([])
  })

  it('notices 7 quiet days', () => {
    expect(kinds(project(), [issue(ago(20), [[ago(6), 'in-progress']])])).toStrictEqual([])
    expect(kinds(project(), [issue(ago(20), [[ago(7), 'in-progress']])])).toStrictEqual(['stalled'])
  })

  it('ignores a move that was undone the same day', () => {
    const changes: [Day, Status][] = [
      [ago(10), 'in-progress'],
      [ago(1), 'done'],
      [ago(1), 'in-progress'],
    ]
    expect(kinds(project(), [issue(ago(20), changes)])).toStrictEqual(['stalled'])
  })

  it('notices scope growing by 20%, but only when the date is firm', () => {
    const start = Array.from({ length: 5 }, () => issue(ago(20)))
    const firmOn = TODAY
    expect(kinds(project(), [...start, issue(ago(1))], { firmOn })).toStrictEqual(['scope-grew'])
    expect(kinds(project(), [...start, ...start, issue(ago(1))], { firmOn })).toStrictEqual([])
    expect(kinds(project(), [...start, issue(ago(1))])).toStrictEqual([])
  })

  it('measures scope from the day after the start, so the first day is free', () => {
    const issues = [issue(ago(20)), issue(ago(19)), issue(ago(19))]
    expect(kinds(project(), issues, { firmOn: TODAY })).toStrictEqual(['stalled'])
  })

  it('says nothing about finished or upcoming projects', () => {
    const blocked = [issue(ago(20), [[ago(1), 'blocked']])]
    expect(kinds(project(), blocked)).toStrictEqual(['blocked'])
    expect(kinds(project({ finishedOn: TODAY }), blocked)).toStrictEqual([])
    expect(kinds(project({ startOn: addDays(TODAY, 3) }), blocked)).toStrictEqual([])
  })
})

describe('board', () => {
  it('always shows started and new finished work, whatever its project does', () => {
    const issues = [
      issue(ago(9)),
      issue(ago(9), [[ago(1), 'in-progress']]),
      issue(ago(9), [[ago(1), 'done']]),
    ]
    const shown = (subject: Project): Issue[] =>
      issuesOnBoard({ project: subject, plan: defaultPlan('E-1'), period: null, issues }, TODAY)
    expect(shown(project())).toStrictEqual(issues)
    const withoutTodo = issues.slice(1)
    expect(shown(project({ startOn: addDays(TODAY, 9) }))).toStrictEqual(withoutTodo)
    expect(shown(project({ finishedOn: TODAY }))).toStrictEqual(withoutTodo)
  })

  it('shows what one person is asked to do in a project that starts later', () => {
    const own = { ...issue(ago(9)), assigneeId: 'ana' }
    const shown = (subject: Project, ...personIds: string[]): Issue[] =>
      issuesOnBoard(
        {
          project: subject,
          plan: defaultPlan('E-1'),
          period: null,
          issues: [own, { ...own, assigneeId: null }],
        },
        TODAY,
        { personIds },
      )
    const later = project({ startOn: addDays(TODAY, 9) })
    expect(shown(later, 'ana')).toStrictEqual([own])
    expect(shown(later, 'tom')).toStrictEqual([])
    expect(shown(later, 'tom', 'ana')).toStrictEqual([own])
    expect(shown(later)).toStrictEqual([])
    expect(shown(project({ finishedOn: TODAY }), 'ana')).toStrictEqual([])
  })

  it('drops finished issues after 14 days, and keeps the others', () => {
    expect(isRecent(issue(ago(40), [[ago(13), 'done']]), TODAY)).toBe(true)
    expect(isRecent(issue(ago(40), [[ago(14), 'done']]), TODAY)).toBe(false)
    expect(isRecent(issue(ago(40)), TODAY)).toBe(true)
  })

  it('says how long a started issue waits, from 7 days', () => {
    expect(daysWaiting(issue(ago(40), [[ago(7), 'in-review']]), TODAY)).toBe(7)
    expect(daysWaiting(issue(ago(40), [[ago(6), 'in-review']]), TODAY)).toBeNull()
    expect(daysWaiting(issue(ago(40)), TODAY)).toBeNull()
  })
})
describe('rows of the board', () => {
  const todo = issue(ago(9))
  const done = issue(ago(9), [[ago(2), 'done']])
  const hasRowWith = (
    issues: Issue[],
    { isForEveryone = true, isDoneHidden = false, startOn = ago(9), shown = issues } = {},
  ): boolean =>
    hasRow(
      { project: project({ startOn }), plan: defaultPlan('E-1'), period: null, issues },
      shown,
      TODAY,
      { isForEveryone, isDoneHidden },
    )

  it('has one with something to show, and an active project always, on the board of everyone', () => {
    expect(hasRowWith([todo])).toBe(true)
    expect(hasRowWith([])).toBe(true)
    expect(hasRowWith([], { isForEveryone: false })).toBe(false)
    expect(hasRowWith([], { startOn: addDays(TODAY, 3) })).toBe(false)
    expect(hasRowWith([done], { startOn: addDays(TODAY, 3) })).toBe(true)
  })

  it('has none with only hidden issues', () => {
    expect(hasRowWith([done], { isDoneHidden: true })).toBe(false)
    expect(hasRowWith([done, todo], { isDoneHidden: true })).toBe(true)
    // Someone who has finished their part of it.
    const options = { isDoneHidden: true, shown: [done] }
    expect(hasRowWith([done, todo], { ...options, isForEveryone: false })).toBe(false)
    // Its issues to do are for nobody to forget.
    expect(hasRowWith([done, todo], options)).toBe(true)
  })
})
