import { describe, expect, it } from 'vitest'
import {
  changesByDay,
  comparePlans,
  dayToExplain,
  fatesOf,
  firstDayOf,
  missingEntries,
  type PlanEntry,
  planOn,
  withEntries,
} from './history.ts'
import { idea, inDays, TODAY } from './testing.ts'

const entry = (projectId: string, day: number, fields: Partial<PlanEntry> = {}): PlanEntry => ({
  projectId,
  on: inDays(day),
  title: projectId,
  periodId: 'p',
  rank: Number(projectId.replaceAll(/\D/gu, '')),
  startOn: null,
  dueOn: null,
  finishedOn: null,
  personIds: [],
  issueIds: [],
  isGone: false,
  reason: '',
  ...fields,
})
const isInSight = (): boolean => true

describe('what the history keeps', () => {
  it('starts with the projects of a period, and then keeps only what is different', () => {
    const [first, second] = [idea('A1'), idea('A2')]
    const later = { ...idea('A3'), plan: { ...idea('A3').plan, periodId: null } }
    const start = missingEntries([first, second, later], [], TODAY, isInSight)
    expect(start.map(({ title, on }) => [title, on])).toStrictEqual([
      ['A1', TODAY],
      ['A2', TODAY],
    ])
    expect(missingEntries([first, second, later], start, inDays(1), isInSight)).toStrictEqual([])
    const moved = { ...second, project: { ...second.project, dueOn: inDays(20) } }
    const next = missingEntries([first, moved], start, inDays(1), isInSight)
    expect(next.map(({ title, on, dueOn }) => [title, on, dueOn])).toStrictEqual([
      ['A2', inDays(1), inDays(20)],
    ])
  })

  it('knows that a project was canceled, unless its source is out of sight', () => {
    const history = [entry('A1', 0)]
    expect(missingEntries([], history, inDays(1), () => false)).toStrictEqual([])
    const [gone] = missingEntries([], history, inDays(1), isInSight)
    expect(gone).toStrictEqual(entry('A1', 1, { isGone: true }))
    const after = withEntries(history, gone ? [gone] : [])
    expect(missingEntries([], after, inDays(2), isInSight)).toStrictEqual([])
  })

  it('forgets a project that came in and went back to the backlog on the same day', () => {
    const history = withEntries(
      [entry('A1', 0), entry('A2', 1)],
      [entry('A2', 1, { periodId: null })],
    )
    expect(history.map(({ projectId }) => projectId)).toStrictEqual(['A1'])
    // Later, it comes in for the first time.
    const planned = withEntries(history, [entry('A2', 3)])
    expect(changesByDay('A2', planned)).toMatchObject([{ changes: [{ kind: 'added' }] }])
    // One that was in the plan before stays, because it left.
    const left = withEntries(planned, [entry('A2', 4, { periodId: null })])
    expect(changesByDay('A2', left)[0]?.changes).toMatchObject([{ kind: 'period' }])
  })

  it('has one entry for a project and a day, and keeps the reason', () => {
    const history = withEntries(
      [entry('A1', 0), entry('A1', 1, { dueOn: inDays(9), reason: 'Waiting for a supplier' })],
      [entry('A1', 1, { dueOn: inDays(12) })],
    )
    expect(history).toHaveLength(2)
    expect(planOn(history, inDays(5)).get('A1')).toMatchObject({
      dueOn: inDays(12),
      reason: 'Waiting for a supplier',
    })
    expect(planOn(history, inDays(0)).get('A1')?.dueOn).toBeNull()
    expect(firstDayOf(history)).toBe(TODAY)
    expect(firstDayOf([])).toBeNull()
  })
})

describe('what changed', () => {
  const history = [
    entry('A1', 0, { dueOn: inDays(10), issueIds: ['1', '2'] }),
    entry('A2', 0, { personIds: ['ana'] }),
    entry('A3', 0),
    entry('A4', 0),
    entry('A1', 2, { dueOn: inDays(15), issueIds: ['2', '3'], reason: 'More work' }),
    entry('A3', 3, { rank: 0.5 }),
    entry('A5', 3),
    entry('A4', 4, { isGone: true }),
    entry('A2', 5, { personIds: ['tom'], periodId: 'next' }),
    entry('A1', 6, { dueOn: inDays(15), issueIds: ['2', '3'], finishedOn: inDays(6) }),
  ]

  it('tells it for one project, day by day', () => {
    expect(changesByDay('A1', history)).toStrictEqual([
      { on: inDays(6), reason: '', changes: [{ kind: 'delivered' }] },
      {
        on: inDays(2),
        reason: 'More work',
        changes: [
          { kind: 'end', from: inDays(10), to: inDays(15) },
          { kind: 'issues', added: ['3'], left: ['1'] },
        ],
      },
    ])
    expect(changesByDay('A3', history)).toStrictEqual([
      { on: inDays(3), reason: '', changes: [{ kind: 'priority', from: 3, to: 1 }] },
    ])
    expect(changesByDay('A5', history)).toMatchObject([{ changes: [{ kind: 'added' }] }])
  })

  it('compares a period with an earlier day, in the order of now', () => {
    const compared = comparePlans(history, 'p', inDays(1), inDays(6))
    expect(
      compared.map(({ projectId, before, after, changes }) => [
        projectId,
        before?.place ?? null,
        after.place,
        changes.map(({ kind }) => kind),
      ]),
    ).toStrictEqual([
      ['A3', 3, 1, ['priority']],
      ['A1', 1, null, ['delivered', 'end', 'issues']],
      ['A5', null, 2, ['added']],
      ['A2', 2, 1, ['period', 'people']],
      ['A4', 4, null, ['canceled']],
    ])
    expect(compared[1]?.days.map(({ on, reason }) => [on, reason])).toStrictEqual([
      [inDays(6), ''],
      [inDays(2), 'More work'],
    ])
    expect(compared.map((one) => fatesOf(one, 'p'))).toStrictEqual([
      [],
      ['delivered'],
      ['added'],
      ['left'],
      ['canceled'],
    ])
  })

  it('says that a project was both added and delivered', () => {
    const quick = [entry('A1', 0), entry('A2', 1), entry('A2', 2, { finishedOn: inDays(2) })]
    const [, added] = comparePlans(quick, 'p', inDays(0), inDays(2)).toSorted(
      (one, other) => one.changes.length - other.changes.length,
    )
    expect(added?.changes.map(({ kind }) => kind)).toStrictEqual(['added', 'delivered'])
    const came = [entry('A1', 0, { periodId: 'q' }), entry('A1', 2, { finishedOn: inDays(2) })]
    expect(
      comparePlans(came, 'p', inDays(0), inDays(2)).map((one) => fatesOf(one, 'p')),
    ).toStrictEqual([['delivered', 'came']])
  })

  it('leaves out a day with only another title, unless someone gave a reason for it', () => {
    const renamed = [
      entry('A1', 0),
      entry('A1', 1, { dueOn: inDays(9) }),
      entry('A1', 2, { dueOn: inDays(9), title: 'New' }),
      entry('A1', 3, { dueOn: inDays(9), title: 'Newer', reason: 'It was unclear' }),
    ]
    const days = [inDays(3), inDays(1)]
    expect(changesByDay('A1', renamed).map(({ on }) => on)).toStrictEqual(days)
    const [compared] = comparePlans(renamed, 'p', inDays(0), inDays(3))
    expect(compared?.days.map(({ on }) => on)).toStrictEqual(days)
  })

  it('asks for the reason of a date, not of an issue that was added later', () => {
    const later = { dueOn: inDays(9) }
    const entries = [
      entry('A1', 0),
      entry('A1', 1, later),
      entry('A1', 2, { ...later, issueIds: ['1'] }),
    ]
    const dayOf = (from: number): string | undefined => {
      const [compared] = comparePlans(entries, 'p', inDays(from), inDays(2))
      return compared && dayToExplain(compared, 'p')?.on
    }
    expect(dayOf(0)).toBe(inDays(1))
    expect(dayOf(1)).toBe(inDays(2))
    expect(dayOf(2)).toBeUndefined()
  })

  it('asks why a project left the period, not why it has other dates in the next one', () => {
    const next = { periodId: 'next' }
    const entries = [
      entry('A1', 0),
      entry('A1', 1, next),
      entry('A1', 2, { ...next, dueOn: inDays(9) }),
    ]
    const days = ['p', 'next'].map((id) =>
      comparePlans(entries, id, inDays(0), inDays(2)).map((one) => dayToExplain(one, id)?.on),
    )
    expect(days).toStrictEqual([[inDays(1)], [inDays(2)]])
  })

  it('says nothing about a project that only got another place because others moved', () => {
    const compared = comparePlans(
      [entry('A1', 0), entry('A2', 0), entry('A2', 1, { rank: 0 })],
      'p',
      inDays(0),
      inDays(1),
    )
    expect(compared.map(({ projectId, changes }) => [projectId, changes.length])).toStrictEqual([
      ['A2', 1],
      ['A1', 0],
    ])
  })

  it('does not count a change that was taken back', () => {
    const back = [entry('A1', 0), entry('A1', 1, { rank: 9 }), entry('A1', 2)]
    expect(comparePlans(back, 'p', inDays(0), inDays(2))[0]?.changes).toStrictEqual([])
  })
})
