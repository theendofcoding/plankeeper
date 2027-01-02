import { describe, expect, it } from 'vitest'
import type { Day } from './day.ts'
import type { Issue, Member, Period, PlannedProject, Project, ProjectPlan } from './model.ts'
import {
  datesFor,
  leftToOthers,
  type Placement,
  type Schedule,
  suggestSchedule,
} from './schedule.ts'
import { defaultMember } from './team.ts'
import {
  type Extra,
  type Fields,
  idea,
  inDays,
  period,
  planned,
  TODAY,
  wholePlan,
} from './testing.ts'

/** Tomorrow, the first day a suggestion can use. */
const TOMORROW = inDays(1)

const suggest = (
  projects: PlannedProject[],
  own: Period = period(),
  others: Period[] = [],
): Schedule => suggestSchedule(own, wholePlan(own, projects, { periods: [...others, own] }))

/** The placed projects, as "title: people, start to end", in the order they were placed. */
const placed = (...args: Parameters<typeof suggest>): string[] =>
  suggest(...args).placed.map(
    ({ planned: { project }, personIds, startOn, dueOn }) =>
      `${project.title}: ${personIds.join('+')}, ${startOn ?? ''} to ${dueOn ?? ''}`,
  )
const place = (title: string, people: string, from: number, to: number): string =>
  `${title}: ${people}, ${inDays(from)} to ${inDays(to)}`

/** Three of nine issues in 20 days: 40 more at best. */
const done = (days: number): Issue => ({
  id: `T${days}`,
  key: `T${days}`,
  url: null,
  projectId: 'E',
  title: '',
  description: '',
  canDelete: true,
  assigneeId: null,
  createdOn: inDays(-20),
  createdAt: '',
  statusChanges: [{ on: inDays(-days), to: 'done' }],
  blockedByIds: [],
  relatedIds: [],
})
const unfinished = { ...done(0), statusChanges: [] }
const SLOW = [done(15), done(10), done(5), ...Array.from({ length: 6 }, () => unfinished)]

const onlyAna = (extra: Partial<Member> = {}): Extra => ({
  members: [{ ...defaultMember('ana'), ...extra }],
})
const oneAtOnce = { projectsAtOnce: 1 }

/** The projects after the suggestion was accepted. */
const accept = (projects: PlannedProject[], own: Period): PlannedProject[] => {
  const { placed: found } = suggest(projects, own)
  return projects.map((project) => {
    const change = found.find((each) => each.planned.project.id === project.project.id)
    if (!change) {
      return project
    }
    const { startOn, dueOn, personIds, suggested } = change
    return {
      ...project,
      project: { ...project.project, startOn, dueOn },
      plan: { ...project.plan, personIds, suggested },
    }
  })
}

describe('when', () => {
  it('starts tomorrow, and takes the duration and the buffer in working days', () => {
    // Tuesday to Monday is a week.
    expect(placed([idea('A1')])).toStrictEqual([place('A1', 'ana', 1, 7)])
    // 5 days and 20% is 6.
    expect(placed([idea('A1')], period({ bufferShare: 0.2 }))).toStrictEqual([
      place('A1', 'ana', 1, 8),
    ])
  })

  it('starts on the first working day of a period that is still to come', () => {
    const own = period({ startOn: inDays(12), endOn: inDays(60) })
    expect(placed([idea('A1')], own)).toStrictEqual([place('A1', 'ana', 14, 18)])
  })

  it('goes down the list, with as many at once as each person can have', () => {
    const own = period(onlyAna())
    expect(placed([idea('A2'), idea('A1'), idea('A3')], own)).toStrictEqual([
      place('A1', 'ana', 1, 7),
      place('A2', 'ana', 1, 7),
      place('A3', 'ana', 8, 14),
    ])
    expect(placed([idea('A1'), idea('A2')], period(onlyAna(oneAtOnce)))).toStrictEqual([
      place('A1', 'ana', 1, 7),
      place('A2', 'ana', 8, 14),
    ])
  })

  it('places a firm date before the others', () => {
    const firm = idea('A2', { firmOn: inDays(0) })
    expect(placed([idea('A1'), firm], period(onlyAna(oneAtOnce)))).toStrictEqual([
      place('A2', 'ana', 1, 7),
      place('A1', 'ana', 8, 14),
    ])
  })

  it('works around projects that have started, of any team', () => {
    const other = period({ id: 'other', teamId: 'other' })
    const started = planned({ dueOn: inDays(10) }, {}, other)
    const own = period(onlyAna(oneAtOnce))
    const { placed: found } = suggest([started, idea('A1')], own, [other])
    expect(found).toMatchObject([{ startOn: inDays(11), dueOn: inDays(17), isRightAway: false }])
  })

  it('does not mind a full day when the person is off', () => {
    const timeOff = [{ from: inDays(7), to: inDays(11) }]
    const busy = planned({ startOn: inDays(8), dueOn: inDays(10) })
    const two = { ...idea('A1'), plan: { ...idea('A1').plan, durationWeeks: 2 } }
    const [first] = suggest([busy, two], period(onlyAna({ ...oneAtOnce, timeOff }))).placed
    expect(first).toMatchObject({ startOn: TOMORROW, dueOn: inDays(21) })
  })

  it('never starts on a day off', () => {
    const timeOff = [{ from: inDays(0), to: inDays(7) }]
    expect(placed([idea('A1')], period(onlyAna({ timeOff })))).toStrictEqual([
      place('A1', 'ana', 8, 14),
    ])
  })

  it('names the project it follows, but only when that is why it waits', () => {
    const after = (...projects: PlannedProject[]): string | undefined =>
      suggest([...projects, idea('A1')], period(onlyAna(oneAtOnce))).placed[0]?.after?.project.title
    expect(after(planned({ title: 'Before', dueOn: inDays(11) }))).toBe('Before')
    const delivered = { startOn: inDays(-20), dueOn: inDays(-9), finishedOn: inDays(-9) }
    expect(after(planned({ title: 'Long ago', ...delivered }))).toBeUndefined()
  })

  it('counts neither time off nor the days that support takes from a full person', () => {
    const timeOff = [{ from: inDays(2), to: inDays(4) }]
    expect(suggest([idea('A1')], period(onlyAna({ timeOff }))).placed).toMatchObject([
      { startOn: TOMORROW, dueOn: inDays(10), pausedDays: 3 },
    ])

    const turns = [{ from: inDays(7), to: inDays(13), personIds: ['ana'] }]
    const two = idea('A1', { durationWeeks: 2 })
    const during = (extra: Partial<Member>, ...projects: PlannedProject[]): Placement[] =>
      suggest([two, ...projects], period({ ...onlyAna({ ...extra, takesTurns: false }), turns }))
        .placed
    expect(during(oneAtOnce)).toMatchObject([{ dueOn: inDays(21), pausedDays: 5 }])
    expect(during({})).toMatchObject([{ dueOn: inDays(14), pausedDays: 0 }])
    // With another project, there is no room for both of them and support.
    expect(during({}, planned({ dueOn: inDays(60) }))).toMatchObject([
      { dueOn: inDays(21), pausedDays: 5 },
    ])
  })
})

describe('who', () => {
  const busyAna = planned({ dueOn: inDays(30) })

  it('is the owner, when they are on the team', () => {
    expect(suggest([idea('A1', { ownerId: 'tom' })]).placed).toMatchObject([
      { personIds: ['tom'], who: 'owner' },
    ])
    expect(suggest([idea('A1', { ownerId: 'boss' })]).placed).toMatchObject([
      { personIds: ['ana'], who: 'first' },
    ])
  })

  it('is someone who may have more work than the plan shows only when nobody else can', () => {
    const own = period({ members: [defaultMember('a'), defaultMember('b')] })
    const who = (projects: PlannedProject[], maybeBusy: string[]): string[] =>
      suggestSchedule(own, wholePlan(own, projects), maybeBusy).placed.map(({ personIds }) =>
        personIds.join('+'),
      )
    const three = [idea('1'), idea('2'), idea('3')]
    expect(who(three, [])).toContain('a')
    expect(who(three, ['a'])).toStrictEqual(['b', 'b', 'b'])
    expect(who(three, ['a', 'b'])).toContain('a')
    // Not even then to someone without the time for it.
    const timeOff = [{ from: inDays(1), to: inDays(8) }]
    const away = period({ members: [defaultMember('a'), { ...defaultMember('b'), timeOff }] })
    for (const end of [14, 10]) {
      const due = idea('4', { dueOn: inDays(end), durationWeeks: 2 })
      expect(suggestSchedule(away, wholePlan(away, [due]), ['a']).placed).toMatchObject([
        { personIds: ['a'] },
      ])
    }
    // Nobody swaps when a source is gone for a while.
    const mine = accept([idea('1')], own)
    expect(mine[0]?.plan.personIds).toStrictEqual(['a'])
    expect(who(mine, ['a'])).toStrictEqual([])
  })

  it('is otherwise whoever finishes first, then whoever has fewer projects', () => {
    expect(placed([busyAna, idea('A1')], period(oneAtOnce))).toStrictEqual([
      place('A1', 'tom', 1, 7),
    ])
    expect(placed([busyAna, idea('A1')])).toStrictEqual([place('A1', 'tom', 1, 7)])
  })

  it('is whoever has the most time before an end that a person has set', () => {
    const timeOff = [{ from: inDays(7), to: inDays(11) }]
    const members = [{ ...defaultMember('ana'), timeOff }, defaultMember('tom')]
    const due = idea('A1', { dueOn: inDays(14), durationWeeks: 2 })
    expect(suggest([due], period({ members })).placed).toMatchObject([
      { personIds: ['tom'], pausedDays: 0, shortWeeks: 0 },
    ])
  })

  it('stays the same when a person chose them, and needs room for all of them', () => {
    const both = idea('A1', { personIds: ['ana', 'tom'] })
    expect(placed([busyAna, both], period(oneAtOnce))).toStrictEqual([
      place('A1', 'ana+tom', 31, 37),
    ])
  })
})

describe('what a person has set', () => {
  it('stays, and takes its room before anything else is placed', () => {
    const own = period(onlyAna(oneAtOnce))
    const set = idea('A2', { startOn: inDays(7), personIds: ['ana'] })
    expect(placed([idea('A1'), set], own)).toStrictEqual([
      place('A2', 'ana', 7, 11),
      place('A1', 'ana', 14, 18),
    ])
    const settled = planned({ startOn: inDays(7), dueOn: inDays(11) })
    expect(placed([idea('A1'), settled], own)).toStrictEqual([place('A1', 'ana', 14, 18)])
  })

  it('gets its missing end also without room, when the people are set too', () => {
    const own = period(onlyAna(oneAtOnce))
    const set = idea('A1', { startOn: inDays(7), personIds: ['ana'] })
    expect(placed([planned({ dueOn: inDays(30) }), set], own)).toStrictEqual([
      place('A1', 'ana', 7, 11),
    ])
  })

  it('can be only a start: then it still needs room, and people that are set go first', () => {
    const start = { startOn: inDays(7) }
    const mine = idea('A2', { ...start, personIds: ['ana'] })
    expect(placed([idea('A1', start), mine], period(oneAtOnce))).toStrictEqual([
      place('A2', 'ana', 7, 11),
      place('A1', 'tom', 7, 11),
    ])
    const { unplaced } = suggest([idea('A1', start), mine], period(onlyAna(oneAtOnce)))
    expect(unplaced).toMatchObject([{ reason: 'no-room', keeps: start }])
  })

  it('takes its room, also without a duration', () => {
    const own = period(onlyAna(oneAtOnce))
    const set = idea('A1', { startOn: inDays(1), personIds: ['ana'], durationWeeks: null })
    expect(placed([set, idea('A2')], own)).toStrictEqual([])
  })

  it('can be only an end: the project starts as late as its duration allows', () => {
    const due = idea('A1', { dueOn: inDays(25) })
    expect(suggest([due]).placed).toMatchObject([
      { startOn: inDays(21), dueOn: inDays(25), shortWeeks: 0, suggested: { dueOn: null } },
    ])
    const busy = planned({ dueOn: inDays(22) })
    expect(suggest([busy, due], period(onlyAna(oneAtOnce))).placed).toMatchObject([
      { startOn: inDays(23), shortWeeks: 0.4 },
    ])
  })

  it('can be only the dates, and the person that the tool chose stays', () => {
    const dates = idea('A1', { startOn: inDays(7), dueOn: inDays(11) })
    const [chosen] = accept([dates], period(oneAtOnce))
    expect(chosen?.plan.personIds).toStrictEqual(['ana'])
    const more = planned({ startOn: inDays(20), dueOn: inDays(24) })
    expect(placed(chosen ? [chosen, more] : [], period(oneAtOnce))).toStrictEqual([])
  })

  it('can be only the dates: someone with room gets it', () => {
    const dates = { startOn: inDays(7), dueOn: inDays(11) }
    expect(
      placed([planned({ dueOn: inDays(30) }), idea('A1', dates)], period(oneAtOnce)),
    ).toStrictEqual([place('A1', 'tom', 7, 11)])
  })
})

describe('suggesting again', () => {
  const own = period(onlyAna(oneAtOnce))
  const onTop = (project: PlannedProject): PlannedProject => ({
    ...project,
    plan: { ...project.plan, rank: 0 },
  })
  const withProject = (project: PlannedProject, change: Partial<Project>): PlannedProject => ({
    ...project,
    project: { ...project.project, ...change },
  })
  const accepted = accept([idea('A1'), idea('A2')], own)
  const [first, second] = accepted
  if (!first || !second) {
    throw new Error('No projects')
  }

  it('changes nothing when nothing changed', () => {
    expect(suggest(accepted, own)).toMatchObject({ placed: [], unplaced: [] })
  })

  it('moves what it placed when the order changes', () => {
    expect(placed([first, onTop(second)], own)).toStrictEqual([
      place('A2', 'ana', 1, 7),
      place('A1', 'ana', 8, 14),
    ])
  })

  it('leaves alone what a person has moved since', () => {
    const moved = withProject(second, { startOn: inDays(21), dueOn: inDays(25) })
    expect(placed([first, onTop(moved)], own)).toStrictEqual([])
  })

  it('keeps an end that became firm', () => {
    const firm = { ...first, plan: { ...first.plan, firmOn: inDays(0) } }
    expect(placed([firm, onTop(second)], own)).toStrictEqual([])
    const longer = { ...firm, plan: { ...firm.plan, durationWeeks: 2 } }
    expect(placed([longer, onTop(second)], own)).toStrictEqual([])
  })

  it('never takes what a person has set for its own choice', () => {
    const set = idea('A1', { startOn: inDays(7), personIds: ['ana'] })
    const [after] = accept([set], own)
    expect(after?.plan.suggested).toStrictEqual({
      startOn: null,
      dueOn: inDays(11),
      personId: null,
    })
  })

  it('keeps an end that is right when support pauses another project, also once that one started', () => {
    const turns = [{ from: inDays(14), to: inDays(20), personIds: ['ana'] }]
    const two = period({ ...onlyAna({ takesTurns: false }), turns })
    const set = idea('A1', { startOn: inDays(7), personIds: ['ana'], durationWeeks: 4 })
    const both = accept([set, idea('A2', { durationWeeks: 4 })], two)
    expect(both.map(({ project }) => project.dueOn)).toStrictEqual([inDays(32), inDays(35)])
    const later = suggestSchedule(two, wholePlan(two, both, { today: inDays(2) }))
    expect(later.placed).toStrictEqual([])
  })

  it('keeps a start that is right when support pauses another project, also once that one started', () => {
    const turns = [{ from: inDays(7), to: inDays(20), personIds: ['ana'] }]
    const two = period({ ...onlyAna({ takesTurns: false }), turns, bufferShare: 0.2 })
    const firm = idea('A1', { dueOn: inDays(35), firmOn: inDays(0), durationWeeks: 4 })
    const both = accept([firm, idea('A2', { durationWeeks: 2 })], two)
    expect(both.map(({ project }) => project.startOn)).toStrictEqual([inDays(2), TOMORROW])
    const onNextDay = (projects: PlannedProject[]): Placement[] =>
      suggestSchedule(two, wholePlan(two, projects, { today: TOMORROW })).placed
    expect(onNextDay(both)).toStrictEqual([])
    // Not when it needs less time than before: then it can start later.
    const shorter = both.map((project) => ({
      ...project,
      plan: { ...project.plan, durationWeeks: 1 },
    }))
    expect(onNextDay(shorter)).toMatchObject([{ startOn: inDays(28) }])
  })

  it('changes what it filled in when that is no longer right', () => {
    const [start] = accept(
      [idea('A1', { startOn: inDays(7), durationWeeks: 2 })],
      period(oneAtOnce),
    )
    if (!start) {
      throw new Error('No project')
    }
    expect(start).toMatchObject({ project: { dueOn: inDays(18) }, plan: { personIds: ['ana'] } })
    const weeks = (durationWeeks: number): PlannedProject => ({
      ...start,
      plan: { ...start.plan, durationWeeks },
    })
    expect(placed([weeks(1)], period(oneAtOnce))).toStrictEqual([place('A1', 'ana', 7, 11)])
    expect(placed([weeks(3)], period(oneAtOnce))).toStrictEqual([place('A1', 'ana', 7, 25)])
    const busy = planned({ dueOn: inDays(9) })
    expect(placed([start, busy], period(oneAtOnce))).toStrictEqual([place('A1', 'tom', 7, 18)])
  })

  it('knows about projects that are placed later, when support pauses one for them', () => {
    const turns = [{ from: inDays(14), to: inDays(20), personIds: ['ana'] }]
    const two = period({ ...onlyAna({ takesTurns: false }), turns })
    // Its start is set, so it is placed first. But it is the lowest in the list.
    const low = idea('A2', { startOn: inDays(7), personIds: ['ana'], durationWeeks: 3 })
    const both = accept([idea('A1', { durationWeeks: 4 }), low], two)
    expect(both.map(({ project }) => project.dueOn)).toStrictEqual([inDays(28), inDays(32)])
    expect(placed(both, two)).toStrictEqual([])
  })

  it('keeps the person it chose, also when someone else has fewer projects by now', () => {
    const team = period({ supportPeople: 0 })
    const [due] = accept([idea('A1', { dueOn: inDays(25) })], team)
    const more = planned({ dueOn: inDays(9) })
    expect(due?.plan.personIds).toStrictEqual(['ana'])
    expect(placed(due ? [due, more] : [], team)).toStrictEqual([])
  })

  it('takes its dates away when there is no room anymore', () => {
    const short = { ...own, endOn: inDays(8) }
    expect(suggest([first, onTop(second)], short)).toMatchObject({
      placed: [{ personIds: ['ana'], startOn: TOMORROW }],
      unplaced: [
        {
          reason: 'no-room',
          isChanged: true,
          keeps: { startOn: null, dueOn: null, personIds: [] },
        },
      ],
    })
  })
})

describe('what does not fit', () => {
  const reasons = (...args: Parameters<typeof suggest>): string[] =>
    suggest(...args).unplaced.map(({ reason, who }) => `${reason}, ${who}`)

  it('has a reason', () => {
    expect(reasons([idea('A1', { durationWeeks: null })])).toStrictEqual(['no-duration, first'])
    const oneDate = [{ startOn: inDays(3) }, { dueOn: inDays(9) }]
    for (const project of oneDate) {
      expect(reasons([idea('A1', { ...project, durationWeeks: null })])).toStrictEqual([
        'no-duration, first',
      ])
    }
    expect(reasons([idea('A1')], period({ members: [] }))).toStrictEqual(['no-team, first'])
    expect(reasons([idea('A1', { ownerId: 'ana', durationWeeks: 10 })])).toStrictEqual([
      'too-long, owner',
    ])
    // Short enough for the period, but not for what Ana has left.
    const busy = planned({ dueOn: inDays(40) }, { rank: 0 })
    const long = idea('A2', { ownerId: 'ana', durationWeeks: 6 })
    expect(reasons([busy, long], period({ projectsAtOnce: 1 }))).toStrictEqual(['no-room, owner'])
    const turn = { from: inDays(7), to: inDays(20), personIds: ['ana'] }
    const own = period({ turns: [turn], endOn: inDays(46) })
    const [unplaced] = suggest([busy, long], own).unplaced
    expect(unplaced?.reason).toBe('no-room')
    expect(unplaced?.support[0]).toStrictEqual({ personId: 'ana', turn, isNew: false })
    expect(unplaced?.support[1]?.isNew).toBe(true)
    const elsewhere = period({ id: 'other', teamId: 'other', turns: [turn], endOn: inDays(46) })
    const [other] = suggest(
      [busy, long],
      { ...own, turns: [], team: { ...own.team, supportPeople: 0 } },
      [elsewhere],
    ).unplaced
    expect(other?.support[0]).toStrictEqual({ personId: 'ana', turn, isNew: false })
  })

  it('goes on after the period when it is longer than a whole one', () => {
    const own = period({ ...onlyAna(oneAtOnce), endOn: inDays(11), bufferShare: 0.2 })
    const long = idea('A1', { durationWeeks: 2 })
    expect(placed([long], own)).toStrictEqual([place('A1', 'ana', 1, 16)])
    // The next one starts in the next period, so it has to wait for that.
    expect(reasons([long, idea('A2')], own)).toStrictEqual(['no-room, first'])
  })

  it('leaves alone what waits for someone who left the team', () => {
    const turn = { from: inDays(0), to: inDays(13), personIds: ['sara'] }
    const own = period({ turns: [turn] })
    const suggested = { startOn: TOMORROW, dueOn: null, personId: null }
    const hers = idea('A1', { startOn: TOMORROW, personIds: ['sara'], suggested })
    const both = idea('A2', { personIds: ['sara', 'tom'] })
    const chosen = { startOn: null, dueOn: null, personId: 'sara' }
    const replaced = idea('A3', { personIds: ['sara'], suggested: chosen })
    const { left, turns, placed: found, unplaced } = suggest([hers, both, replaced], own)
    expect(left).toMatchObject([{ project: { title: 'A1' } }])
    expect(turns[0]).toMatchObject({ turn: { personIds: ['ana'] }, before: ['sara'] })
    expect(found.map(({ planned: { project } }) => project.title)).toStrictEqual(['A2', 'A3'])
    expect(unplaced).toStrictEqual([])

    // The tool chose Sara, but the project has started, so a person has to choose someone else.
    const started = planned({}, { personIds: ['sara'], suggested: chosen })
    expect(suggest([started], own).left).toHaveLength(1)
  })

  it('starts inside the period, also for an end that is long after it', () => {
    const late = idea('A1', { dueOn: inDays(39), personIds: ['ana'] })
    expect(placed([late], period({ endOn: inDays(11) }))).toStrictEqual([
      place('A1', 'ana', 11, 39),
    ])
  })

  it('lists what was set by hand and stays', () => {
    const all = { startOn: inDays(7), dueOn: inDays(11) }
    const kept = idea('A1', { ...all, personIds: ['tom'] })
    const half = idea('A2', { startOn: inDays(7) })
    const found = suggest([kept, half, idea('A3')])
    expect(found.kept.map(({ project }) => project.title)).toStrictEqual(['A1'])
    expect(found.placed.map(({ planned: { project } }) => project.title)).toStrictEqual([
      'A2',
      'A3',
    ])
  })

  it('leaves its place to the next one', () => {
    const own = period(onlyAna(oneAtOnce))
    const long = idea('A1', { durationWeeks: 10 })
    expect(placed([long, idea('A2')], own)).toStrictEqual([place('A2', 'ana', 1, 7)])
  })

  it('lists projects past their end date, and does not touch them', () => {
    const late = planned({ startOn: inDays(-20), dueOn: inDays(-1) })
    const never = idea('A1', { dueOn: inDays(-1) })
    const { late: overdue, placed: found, unplaced } = suggest([late, never])
    expect(overdue).toHaveLength(2)
    expect([...found, ...unplaced]).toStrictEqual([])
  })

  it('lists started projects that their pace takes past their end', () => {
    const slow = (dueOn: Day): PlannedProject => ({
      ...planned({ startOn: inDays(-20), dueOn }),
      issues: SLOW,
    })
    expect(suggest([slow(inDays(10))]).late).toMatchObject([
      { end: inDays(10), expected: inDays(40) },
    ])
    expect(suggest([slow(inDays(50))]).late).toStrictEqual([])
    // Finished before the next period starts, it takes nothing from it.
    const next = (from: number): Period =>
      period({ startOn: inDays(from), endOn: inDays(from + 40) })
    const early = suggest([slow(inDays(10))], next(41), [period()])
    expect(early.late).toStrictEqual([])
  })

  it('gives nobody a turn that makes a started project late, if someone else can take it', () => {
    const own = (...ids: string[]): Period =>
      period({
        supportPeople: 1,
        members: ids.map((id) => defaultMember(id)),
        startOn: inDays(-14),
        endOn: inDays(13),
        // So the next turn is for someone else, if possible.
        turns: [{ from: inDays(-14), to: inDays(-1), personIds: ['tom'] }],
      })
    const above = planned({ dueOn: inDays(25) }, { rank: 1, personIds: ['ana'] })
    const dates = { startOn: inDays(-20), dueOn: inDays(42) }
    const running = { ...planned(dates, { rank: 2, personIds: ['ana'] }), issues: SLOW }
    const alone = suggest([above, running], own('ana')).pausing
    expect(alone).toMatchObject([{ late: { end: inDays(42) }, support: [{ isNew: true }] }])
    const both = suggest([above, running], own('ana', 'tom'))
    expect(both.turns.map(({ turn }) => turn.personIds)).toStrictEqual([['tom']])
    expect(both.pausing).toStrictEqual([])
  })

  it('counts a project once when it compares turns, however many problems it has', () => {
    const own = period({
      supportPeople: 1,
      startOn: inDays(-14),
      endOn: inDays(13),
      turns: [{ from: inDays(-14), to: inDays(-1), personIds: ['tom'] }],
    })
    const on = (
      personId: string,
      startOn: number,
      dueOn: number,
      plan: Partial<ProjectPlan>,
    ): PlannedProject =>
      planned(
        { startOn: inDays(startOn), dueOn: inDays(dueOn) },
        { personIds: [personId], ...plan },
      )
    const running = { ...on('ana', -20, 40, { rank: 2, durationWeeks: 8 }), issues: SLOW }
    const projects = [
      on('ana', 0, 25, { rank: 1, durationWeeks: 3 }),
      running,
      on('tom', 0, 25, { rank: 3, durationWeeks: 3 }),
      on('tom', 1, 11, { rank: 4, durationWeeks: 1.6 }),
    ]
    const { turns, conflicts } = suggest(projects, own)
    expect(turns.map(({ turn }) => turn.personIds)).toStrictEqual([['ana']])
    expect(conflicts.map(({ planned: { project } }) => project.id)).toStrictEqual([
      running.project.id,
    ])
  })

  it('gives nobody a turn that makes a project late, also when they have too many projects', () => {
    const own = period({
      supportPeople: 1,
      startOn: inDays(-14),
      endOn: inDays(13),
      turns: [{ from: inDays(-14), to: inDays(-1), personIds: ['tom'] }],
    })
    const dates = { startOn: inDays(-20), dueOn: inDays(42) }
    const [first, second, third] = [1, 2, 3].map((rank) => planned(dates, { rank }))
    if (!first || !second || !third) {
      throw new Error('No projects')
    }
    const projects = [first, second, { ...third, issues: SLOW }]
    const { turns, conflicts, pausing } = suggest(projects, own)
    expect(conflicts.map(({ overloads }) => overloads.length)).toStrictEqual([1])
    expect(turns.map(({ turn }) => turn.personIds)).toStrictEqual([['tom']])
    expect(pausing).toStrictEqual([])
  })

  it('says who has no time for a shared project during a new support turn', () => {
    const own = period({ ...onlyAna(), supportPeople: 1, endOn: inDays(13) })
    const above = planned({ dueOn: inDays(13) }, { rank: 1 })
    const shared = planned({ dueOn: inDays(11) }, { rank: 2, personIds: ['ana', 'tom'] })
    const { pausing, leaving } = suggest([above, shared], own)
    expect(pausing).toStrictEqual([])
    expect(leaving).toMatchObject([
      {
        personId: 'ana',
        planned: { project: { id: shared.project.id } },
        spans: [{ from: inDays(0), to: inDays(11) }],
        support: [{ isNew: true }],
      },
    ])
    // Also one from the period before, that is still going on.
    const before = period({
      id: 'before',
      projectsAtOnce: 1,
      startOn: inDays(-20),
      endOn: inDays(-1),
    })
    const earlier = planned({ dueOn: inDays(11) }, { rank: 2, personIds: ['ana', 'tom'] }, before)
    const alone = { ...own, team: { ...own.team, projectsAtOnce: 1 } }
    expect(suggest([earlier], alone, [before]).leaving).toMatchObject([
      { personId: 'ana', planned: { project: { id: earlier.project.id } } },
    ])
    // Not when they were on support already.
    const turns = [{ from: inDays(0), to: inDays(13), personIds: ['ana'] }]
    expect(suggest([above, shared], { ...own, turns }).leaving).toStrictEqual([])
    // A late one can be looked at for longer than its bar.
    const late = planned({ dueOn: inDays(1) }, { rank: 2, personIds: ['ana', 'tom'] })
    const whole = wholePlan({ ...own, turns }, [above, late])
    const [, found = late] = whole.projects
    const during = { from: inDays(1), to: inDays(9) }
    expect(leftToOthers('ana', found, whole)).toStrictEqual([{ from: inDays(0), to: inDays(1) }])
    expect(leftToOthers('ana', found, whole, during)).toStrictEqual([during])
  })

  it('gives nobody a turn that pushes a project out of the period, if someone else can take it', () => {
    const waiting = idea('A1', { startOn: TOMORROW, personIds: ['ana'], durationWeeks: 3 })
    const own = (...ids: string[]): Period =>
      period({
        supportPeople: 1,
        projectsAtOnce: 1,
        members: ids.map((id) => defaultMember(id)),
        endOn: inDays(27),
      })
    const alone = suggest([waiting], own('ana'))
    expect(alone.placed[0]?.support.map(({ isNew }) => isNew)).toStrictEqual([true, true])
    const both = suggest([waiting], own('ana', 'tom'))
    expect(both.turns.map(({ turn }) => turn.personIds)).toStrictEqual([['tom'], ['tom']])
    expect(both.placed).toMatchObject([{ dueOn: inDays(21), support: [] }])
  })

  it('shares the turns when a project ends after the period anyway', () => {
    const own = period({ supportPeople: 1, projectsAtOnce: 1, endOn: inDays(27) })
    const turnsWith = (waiting: PlannedProject): string[] =>
      suggest([waiting], own).turns.map(({ turn }) => turn.personIds.join(','))
    const tom = { personIds: ['tom'] }
    const byEnd = idea('A1', { dueOn: inDays(32), ...tom, durationWeeks: 2 })
    expect(turnsWith(byEnd)).toStrictEqual(['ana', 'tom'])
    const byStart = idea('A1', { startOn: inDays(21), ...tom, durationWeeks: 3 })
    expect(turnsWith(byStart)).toStrictEqual(['ana', 'tom'])
  })

  it('names the projects that take the time of someone, when those are in the way', () => {
    const besides = (projects: PlannedProject[], own: Period): string[][] =>
      suggest(projects, own).unplaced.map((one) => one.besides.map(({ project }) => project.id))
    const one = planned({ dueOn: inDays(30) }, { rank: 1 })
    const waiting = idea('W', { ownerId: 'ana', rank: 5, durationWeeks: 4 })
    const busy = period({ projectsAtOnce: 1, endOn: inDays(41) })
    expect(besides([one, waiting], busy)).toStrictEqual([[one.project.id]])
    // With place for two, it is the time off.
    const timeOff = [{ from: inDays(7), to: inDays(41) }]
    expect(
      besides([one, waiting], period({ ...onlyAna({ timeOff }), endOn: inDays(41) })),
    ).toStrictEqual([[]])
    // Not one that starts after it would be finished.
    const early = idea('X', { startOn: inDays(7), ownerId: 'ana', rank: 5 })
    const later = planned({ startOn: inDays(35), dueOn: inDays(40) }, { rank: 2 })
    expect(besides([one, later, early], busy)).toStrictEqual([[one.project.id]])
  })

  it('lists started work that pauses because of what it suggests', () => {
    const own = period({ ...onlyAna(), supportPeople: 1, endOn: inDays(13) })
    const [above, below] = [1, 2].map((rank) => planned({ dueOn: inDays(11) }, { rank }))
    if (!above || !below) {
      throw new Error('No projects')
    }
    expect(suggest([above], own).pausing).toStrictEqual([])
    expect(suggest([above, below], own).pausing).toMatchObject([
      {
        planned: { project: { id: below.project.id } },
        spans: [{ from: inDays(0), to: inDays(11) }],
      },
    ])
    // With two people, each has every second turn, and goes on in between.
    const both = period({ supportPeople: 1, endOn: inDays(55) })
    const open = [1, 2].map((rank) => planned({}, { rank }))
    expect(suggest(open, both).pausing.map(({ spans }) => spans.length)).toStrictEqual([2])
  })

  it('lists projects that used up their duration, and leaves out other teams', () => {
    const other = period({ id: 'other', teamId: 'other' })
    const started = { startOn: inDays(-30) }
    const usedUp = planned({ ...started, title: 'Used up' }, { durationWeeks: 2 })
    const open = planned(started)
    const elsewhere = planned({ ...started, dueOn: inDays(-1) }, {}, other)
    const { late: overdue } = suggest([usedUp, open, elsewhere], period(), [other])
    expect(overdue.map(({ planned: { project } }) => project.title)).toStrictEqual(['Used up'])
  })
})

it('prefers someone with nothing to do over someone still on a project of an earlier period', () => {
  const next = period({ startOn: inDays(14), endOn: inDays(60), supportPeople: 0 })
  // Without it, the order of the team would put Ana first.
  const earlier = period({ id: 'earlier', endOn: inDays(13) })
  const late = planned({ dueOn: inDays(24) }, { personIds: ['ana'] }, earlier)
  const [found] = suggest([late, idea('A1')], next, [earlier]).placed
  expect(found?.personIds).toStrictEqual(['tom'])
})

it('fills the support turns first, and plans around them', () => {
  const own = period({ ...onlyAna(oneAtOnce), supportPeople: 1, endOn: inDays(27) })
  const { turns, placed: found } = suggest([idea('A1')], own)
  expect(turns.map(({ turn }) => turn.personIds)).toStrictEqual([['ana'], ['ana']])
  expect(found).toStrictEqual([])

  const shared = period({ supportPeople: 1, ...oneAtOnce, endOn: inDays(27) })
  // Ana is on support for the first two weeks, so Tom finishes it first.
  expect(placed([idea('A1')], shared)).toStrictEqual([place('A1', 'tom', 1, 7)])
  // With room for both, support takes nothing from either. But Tom is not interrupted.
  const both = period({ supportPeople: 1, endOn: inDays(27) })
  expect(placed([idea('A1')], both)).toStrictEqual([place('A1', 'tom', 1, 7)])
})

describe('what does not work out', () => {
  const said = (...args: Parameters<typeof suggest>): (string | number | string[] | null)[][] =>
    suggest(...args).conflicts.map(({ planned: { project }, shortage, overloads }) => [
      project.title,
      shortage?.has ?? null,
      overloads.map(({ personId }) => personId),
    ])

  it('is a project with dates that leave too little time', () => {
    const set = { startOn: inDays(7), dueOn: inDays(11) }
    const own = { durationWeeks: 3, personIds: ['ana'] }
    expect(
      said([idea('A1', { ...set, ...own }), idea('A2', { ...set, personIds: ['ana'] })]),
    ).toStrictEqual([['A1', 1, []]])
  })

  it('is too many projects at once, said once, at the last one that has not started', () => {
    const set = { startOn: inDays(1), dueOn: inDays(11) }
    const ana = { personIds: ['ana'] }
    const started = idea('A3', { startOn: inDays(-7), dueOn: inDays(11), ...ana })
    const own = period({ projectsAtOnce: 1 })
    expect(
      said([idea('A1', { ...set, ...ana }), idea('A2', { ...set, ...ana }), started], own),
    ).toStrictEqual([['A2', null, ['ana']]])
    // Another time is another problem.
    const later = { startOn: inDays(28), dueOn: inDays(32) }
    const more = [idea('B1', { ...later, ...ana }), idea('B2', { ...later, ...ana })]
    expect(
      said([idea('A1', { ...set, ...ana }), idea('A2', { ...set, ...ana }), ...more], own),
    ).toStrictEqual([
      ['A2', null, ['ana']],
      ['B2', null, ['ana']],
    ])
    expect(said([started], own)).toStrictEqual([])
  })
})

describe('what takes the room of the only person who can do a project', () => {
  const own = (timeOff: Member['timeOff'], turns: Period['turns'] = []): Period =>
    period({ ...onlyAna({ ...oneAtOnce, timeOff, takesTurns: false }), turns, endOn: inDays(27) })
  const causes = (projects: PlannedProject[], team: Period): (string | number | undefined)[] => {
    const [found] = suggest(projects, team).unplaced
    return [found?.reason, found?.off.length, found?.support.length]
  }
  const long = idea('A1', { ownerId: 'ana', durationWeeks: 3 })
  const off = [{ from: inDays(7), to: inDays(18) }]
  const turn = { from: inDays(7), to: inDays(20), personIds: ['ana'] }

  it('is their time off', () => {
    expect(causes([long], own(off))).toStrictEqual(['no-room', 1, 0])
    // Being first would not help. With other projects in the way, it can.
    expect(suggest([long], own(off)).unplaced[0]?.hasRoomHigher).toBe(false)
    const above = idea('A0', { ownerId: 'ana', durationWeeks: 3, rank: 0 })
    expect(suggest([above, long], own([])).unplaced[0]?.hasRoomHigher).toBe(true)
    // A firm end goes first anyway.
    const firm = idea('A2', {
      ownerId: 'ana',
      dueOn: inDays(25),
      durationWeeks: 3,
      rank: 5,
      firmOn: inDays(0),
    })
    expect(suggest([long, firm], own([])).unplaced.map((one) => one.hasRoomHigher)).toStrictEqual([
      false,
    ])
  })

  it('is their support turn, but not one that is over before the start that is set', () => {
    expect(causes([long], own([], [turn]))).toStrictEqual(['no-room', 0, 1])
    const busy = planned({ dueOn: inDays(27) }, { rank: 0 })
    const later = idea('A1', { ownerId: 'ana', startOn: inDays(21) })
    expect(causes([busy, later], own([], [turn]))).toStrictEqual(['no-room', 0, 0])
  })

  it('is both of them when neither is enough alone', () => {
    const early = { from: inDays(0), to: inDays(6), personIds: ['ana'] }
    const late = [{ from: inDays(14), to: inDays(20) }]
    const twoWeeks = idea('A1', { ownerId: 'ana', durationWeeks: 3.5 })
    expect(causes([twoWeeks], own(late, [early]))).toStrictEqual(['no-room', 1, 1])
  })

  it('is neither when their other projects take it', () => {
    const busy = planned({ dueOn: inDays(27) }, { rank: 0 })
    expect(causes([busy, long], own(off))).toStrictEqual(['no-room', 0, 0])
  })
})

it('lists what stays the way it was set, also when that is only a date', () => {
  const own = period({ supportPeople: 0 })
  const both = accept([idea('A1', { dueOn: inDays(25) }), idea('A2')], own)
  expect(suggest(both, own).kept.map(({ project }) => project.title)).toStrictEqual(['A1'])
})

it('leaves out what does not work out in other periods', () => {
  const other = period({ id: 'other', startOn: inDays(70), endOn: inDays(120) })
  const dates = { startOn: inDays(70), dueOn: inDays(72) }
  const short = planned(dates, { durationWeeks: 3 }, other)
  expect(suggest([short], other).conflicts).toHaveLength(1)
  expect(suggest([short], period(), [other]).conflicts).toStrictEqual([])
})

it('says without what a project would fit when nobody on the team has room', () => {
  const own = period({ projectsAtOnce: 1, endOn: inDays(27), turns: [] })
  const team = { ...own, team: { ...own.team, supportPeople: 1 } }
  const long = idea('A1', { durationWeeks: 3 })
  const [found] = suggest([long], team).unplaced
  expect([found?.who, found?.causes, found?.support]).toStrictEqual(['first', ['support'], []])
  const without = { ...own, team: { ...own.team, supportPeople: 0 } }
  expect(suggest([long], without).unplaced).toStrictEqual([])
  // Too much work is not the fault of support.
  const busy = ['ana', 'tom'].map((id) =>
    planned({ dueOn: inDays(27) }, { rank: 0, personIds: [id] }),
  )
  expect(suggest([...busy, long], team).unplaced[0]?.causes).toStrictEqual([])
})

it('lists the support turns of people who are off by now', () => {
  const timeOff = [{ from: inDays(9), to: inDays(11) }]
  const turns = [{ from: inDays(0), to: inDays(13), personIds: ['ana'] }]
  const own = period({ members: [{ ...defaultMember('ana'), timeOff }], turns })
  expect(suggest([], own).turnsOff).toStrictEqual([{ personId: 'ana', turn: turns[0] }])
  expect(suggest([], period({ ...onlyAna(), turns })).turnsOff).toStrictEqual([])
})

describe('who can take a project', () => {
  it('says the first dates that fit for someone, also when they end after the period', () => {
    const timeOff = [{ from: inDays(14), to: inDays(27) }]
    const own = period({
      endOn: inDays(41),
      projectsAtOnce: 1,
      members: [defaultMember('ana'), { ...defaultMember('tom'), timeOff }],
    })
    const busy = planned({ startOn: inDays(0), dueOn: inDays(11) }, { personIds: ['tom'] })
    const open = idea('A1', { durationWeeks: 4 })
    const whole = wholePlan(own, [busy, open])
    const [, project = open] = whole.projects
    const endOf = (personId: string): string | null =>
      datesFor(personId, project, whole)?.dueOn ?? null
    const first = endOf('ana')
    const later = endOf('tom')
    expect(first !== null && first <= own.endOn).toBe(true)
    expect(later !== null && later > own.endOn).toBe(true)
    // It is what the suggestion says, too.
    const [placement] = suggestSchedule(own, whole).placed
    expect(placement).toMatchObject({ personIds: ['ana'], dueOn: first })
  })

  it('lets one that is longer than its period go on after it', () => {
    const own = period({ endOn: inDays(41), projectsAtOnce: 1, members: [defaultMember('ana')] })
    const busy = planned({ startOn: inDays(0), dueOn: inDays(25) }, { personIds: ['ana'] })
    const whole = wholePlan(own, [busy, idea('A1', { durationWeeks: 9 })])
    const dueOn = suggestSchedule(own, whole).placed[0]?.dueOn ?? null
    expect(dueOn !== null && dueOn > own.endOn).toBe(true)
    const [, project] = whole.projects
    expect(project && datesFor('ana', project, whole)?.dueOn).toBe(dueOn)
  })

  it('keeps an end that a person has set', () => {
    const own = period({ projectsAtOnce: 1 })
    const busy = planned({ startOn: inDays(0), dueOn: inDays(11) }, { personIds: ['tom'] })
    const open = idea('A1', { dueOn: inDays(11), durationWeeks: 1 })
    const whole = wholePlan(own, [busy, open])
    const [, project = open] = whole.projects
    expect(datesFor('ana', project, whole)?.dueOn).toBe(inDays(11))
    expect(datesFor('tom', project, whole)).toBeNull()
  })
})

describe('support turns that are in the way', () => {
  const ana = { ...defaultMember('ana'), ...oneAtOnce }
  const own = (members: Member[]): Period =>
    period({ supportPeople: 1, members, endOn: inDays(41) })
  const both = own([ana, defaultMember('ben')])
  const onSupport = (projects: PlannedProject[], team: Period): string[] =>
    suggest(projects, team).turns.map(({ turn }) => turn.personIds.join(','))
  const long = (weeks: number): PlannedProject =>
    idea('A1', { ownerId: 'ana', durationWeeks: weeks })

  it('go to someone else, but only as many as it takes', () => {
    expect(onSupport([], both)).toStrictEqual(['ana', 'ben', 'ana'])
    expect(onSupport([long(3)], both)).toStrictEqual(['ben', 'ana', 'ben'])
    expect(suggest([long(3)], both).unplaced).toStrictEqual([])
    const quarter = { ...both, endOn: inDays(83) }
    expect(suggest([long(8)], quarter).unplaced).toStrictEqual([])
    expect(onSupport([long(8)], quarter)).toStrictEqual(['ben', 'ben', 'ben', 'ben', 'ben', 'ana'])
  })

  it('go to whoever is free, also when that takes several tries', () => {
    const members = ['ana', 'ben', 'cam'].map((id) => ({ ...defaultMember(id), ...oneAtOnce }))
    const short = period({ supportPeople: 1, members, endOn: inDays(13) })
    const projects = ['ana', 'ben'].map((ownerId, index) =>
      idea(`A${index + 1}`, { ownerId, durationWeeks: 1.5 }),
    )
    expect(onSupport(projects, short)).toStrictEqual(['cam'])
    expect(suggest(projects, short).unplaced).toStrictEqual([])
  })

  it('stay fair when that does not help', () => {
    const timeOff = [{ from: inDays(21), to: inDays(41) }]
    const away = own([{ ...ana, timeOff }, defaultMember('ben')])
    expect(suggest([long(3)], away).unplaced).toHaveLength(1)
    expect(onSupport([long(3)], away)).toStrictEqual(onSupport([], away))
  })

  it('leave the dates that a person has set enough time, or say which one does not', () => {
    const set = planned({ startOn: inDays(3), dueOn: inDays(27) }, { durationWeeks: 3 })
    expect(onSupport([set], both)).toStrictEqual(['ben', 'ben', 'ana'])
    expect(suggest([set], both).conflicts).toStrictEqual([])
    const [alone] = suggest([set], own([ana])).conflicts
    expect(alone?.support.map(({ turn, isNew }) => [turn.from, isNew])).toStrictEqual([
      [inDays(0), true],
      [inDays(14), true],
    ])
  })
})

describe('a project without an end date', () => {
  const started = planned({ startOn: inDays(0) }, { durationWeeks: 2, rank: 1 })

  it('keeps its people busy for longer when support pauses it', () => {
    const turns = [{ from: inDays(7), to: inDays(13), personIds: ['ana'] }]
    const own = (extra: Extra): Period =>
      period({ ...onlyAna({ ...oneAtOnce, takesTurns: false }), ...extra })
    expect(placed([started, idea('A2')], own({}))).toStrictEqual([place('A2', 'ana', 14, 18)])
    expect(placed([started, idea('A2')], own({ turns }))).toStrictEqual([
      place('A2', 'ana', 21, 25),
    ])
  })

  it('counts the pauses of turns that are only suggested', () => {
    const rest = [{ from: inDays(14), to: inDays(60), personIds: ['tom'] }]
    const own = period({
      members: [
        { ...defaultMember('ana'), ...oneAtOnce },
        { ...defaultMember('tom'), takesTurns: false },
      ],
      supportPeople: 1,
      turns: rest,
    })
    const projects = [started, idea('A2', { personIds: ['ana'] })]
    // On support for the first two weeks, Ana needs the next two for the project that has started.
    expect(suggest(projects, own).turns[0]?.turn).toMatchObject({
      to: inDays(13),
      personIds: ['ana'],
    })
    expect(placed(projects, own)).toStrictEqual([place('A2', 'ana', 28, 32)])
  })
})

describe('started projects without an end date', () => {
  const ends = (projects: PlannedProject[]): string[] =>
    suggest(projects).ending.map(({ planned: { project }, dueOn }) => `${project.title}: ${dueOn}`)
  const started = (title: string, fields: Fields = {}): PlannedProject =>
    idea(title, { startOn: TODAY, personIds: ['ana'], ...fields })

  it('get the one that follows from their start and duration, also without anyone on them', () => {
    expect(ends([started('P1'), started('P2', { durationWeeks: 2, personIds: [] })])).toStrictEqual(
      [`P1: ${inDays(4)}`, `P2: ${inDays(11)}`],
    )
  })

  it('get none without a duration, with an end of their own, or when that day is over', () => {
    expect(ends([started('P1', { durationWeeks: null })])).toStrictEqual([])
    expect(ends([started('P1', { dueOn: inDays(9) })])).toStrictEqual([])
    expect(ends([started('P1', { startOn: inDays(-21) })])).toStrictEqual([])
    expect(ends([idea('P1')])).toStrictEqual([])
  })
})
