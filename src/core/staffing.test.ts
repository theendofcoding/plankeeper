import { describe, expect, it } from 'vitest'
import { busyDays, commitmentsOf } from './calendar.ts'
import type { Span } from './day.ts'
import type { Issue, Period, PlannedProject, Project, WholePlan } from './model.ts'
import type { Forecast } from './progress.ts'
import { type Health, healthOf, overviewOf, type Signal, signalsFor } from './signals.ts'
import {
  addedLately,
  bufferStartsOn,
  endToOffer,
  expectedFinish,
  findGaps,
  findOverload,
  finishAsPlanned,
  finishOf,
  fullDuring,
  type Overload,
  runningInto,
  shortageOf,
  undatedProjects,
} from './staffing.ts'
import { defaultMember } from './team.ts'
import { inDays, period, planned, TODAY, wholePlan } from './testing.ts'

describe('gaps', () => {
  const find = (projects: PlannedProject[], own = period(), today = TODAY): Span | null =>
    findGaps('ana', own, wholePlan(own, projects, { today }))[0] ?? null
  const gap = (...projects: PlannedProject[]): Span | null => find(projects)

  it('finds no gap when a project without an end date is under way', () => {
    expect(gap(planned({ startOn: inDays(-5) }))).toBeNull()
  })

  it('stops a project without an end date at the end of its own period', () => {
    const next = period({ id: 'next', startOn: inDays(70), endOn: inDays(100) })
    const open = planned({})
    expect(find([open], next)).toStrictEqual({ from: inDays(70), to: inDays(100) })
  })

  it('finds the days after the last project', () => {
    expect(gap(planned({ dueOn: inDays(20) }))).toStrictEqual({ from: inDays(21), to: inDays(69) })
  })

  it('ignores fewer than 7 days at the end of the period', () => {
    expect(gap(planned({ dueOn: inDays(63) }))).toBeNull()
    expect(gap(planned({ dueOn: inDays(62) }))).toStrictEqual({ from: inDays(63), to: inDays(69) })
  })

  it('still shows someone who is free today in the last days of a period', () => {
    const today = inDays(65)
    const at = (...projects: PlannedProject[]): Span | null => find(projects, period(), today)
    expect(at()).toStrictEqual({ from: today, to: inDays(69) })
    expect(at(planned({ dueOn: inDays(66) }))).toBeNull()
    const next = period({ id: 'next', startOn: inDays(70), endOn: inDays(139) })
    expect(at({ ...planned({ startOn: inDays(71) }), period: next })).toBeNull()
    expect(at({ ...planned({ startOn: inDays(72) }), period: next })).not.toBeNull()
    expect(find([], period(), inDays(70))).toBeNull()
  })

  it('finds the time before and after someone is off', () => {
    const timeOff = [{ from: inDays(20), to: inDays(30) }]
    const own = period({ members: [{ ...defaultMember('ana'), timeOff }] })
    expect(findGaps('ana', own, wholePlan(own, [planned({ dueOn: inDays(5) })]))).toStrictEqual([
      { from: inDays(6), to: inDays(19) },
      { from: inDays(31), to: inDays(69) },
    ])
  })

  it('ignores fewer than 7 days between two projects', () => {
    const next = (days: number): PlannedProject => planned({ startOn: inDays(days) })
    expect(gap(planned({ dueOn: inDays(10) }), next(17))).toBeNull()
    expect(gap(planned({ dueOn: inDays(10) }), next(18))).toStrictEqual({
      from: inDays(11),
      to: inDays(17),
    })
  })

  it('does not count projects of others, delivered, in the backlog, or without a start date', () => {
    const wholePeriod = { from: TODAY, to: inDays(69) }
    expect(gap(planned({}, { personIds: ['tom'] }))).toStrictEqual(wholePeriod)
    expect(gap(planned({ startOn: inDays(-9), finishedOn: inDays(-1) }))).toStrictEqual(wholePeriod)
    expect(gap(planned({ startOn: null }))).toStrictEqual(wholePeriod)
    expect(gap(planned({}, {}, null))).toStrictEqual(wholePeriod)
  })

  it('knows about projects that only miss a start date', () => {
    const undated = planned({ startOn: null })
    const others = [
      planned({}),
      planned({ startOn: null }, { personIds: ['tom'] }),
      { ...undated, period: period({ id: 'next' }) },
    ]
    expect(undatedProjects('ana', [undated, ...others], period())).toBe(1)
  })

  it('keeps people busy today on an overdue project, and not after', () => {
    expect(gap(planned({ startOn: inDays(-9), dueOn: inDays(-2) }))).toStrictEqual({
      from: inDays(1),
      to: inDays(69),
    })
  })

  it('looks at a future period from its first day', () => {
    const future = period({ startOn: inDays(70), endOn: inDays(100) })
    expect(find([], future)).toStrictEqual({ from: inDays(70), to: inDays(100) })
    const over = period({ startOn: inDays(-70), endOn: inDays(-1) })
    expect(find([], over)).toBeNull()
  })

  it('counts support and time off as days that are taken', () => {
    const own = period({
      members: [{ ...defaultMember('ana'), timeOff: [{ from: inDays(14), to: inDays(40) }] }],
      turns: [{ from: inDays(41), to: inDays(54), personIds: ['ana'] }],
    })
    expect(find([planned({ dueOn: inDays(13) })], own)).toStrictEqual({
      from: inDays(55),
      to: inDays(69),
    })
  })

  it('uses the duration when there is no end date', () => {
    const own = period({ bufferShare: 0.5 })
    // Two weeks and half of that: three weeks, up to a Friday.
    expect(find([planned({}, { durationWeeks: 2 })], own)?.from).toBe(inDays(19))
  })
})

describe('too much at once', () => {
  const overload = (own: Period, ...projects: PlannedProject[]): Overload | null =>
    findOverload('ana', own, wholePlan(own, projects))
  const three = [planned(), planned(), planned({ startOn: inDays(9) })]

  it('finds the first working day with more projects than their number', () => {
    expect(overload(period(), ...three)).toStrictEqual({ on: inDays(9), projects: 3, limit: 2 })
    expect(overload(period({ projectsAtOnce: 3 }), ...three)).toBeNull()
    const ana = { ...defaultMember('ana'), projectsAtOnce: 1 }
    expect(overload(period({ members: [ana] }), ...three)).toStrictEqual({
      on: TODAY,
      projects: 2,
      limit: 1,
    })
  })

  it('looks at working days only, and not while the person is off', () => {
    const saturday = [
      planned({ dueOn: inDays(4) }),
      planned({ dueOn: inDays(6) }),
      planned({ startOn: inDays(5), dueOn: inDays(9) }),
      planned({ startOn: inDays(5), dueOn: inDays(9) }),
    ]
    expect(overload(period(), ...saturday)).toBeNull()
    const ana = { ...defaultMember('ana'), timeOff: [{ from: TODAY, to: inDays(20) }] }
    expect(overload(period({ members: [ana] }), ...three)?.on).toBe(inDays(21))
  })

  it('does not count a support turn, because a project pauses for it', () => {
    const turns = [{ from: TODAY, to: inDays(13), personIds: ['ana'] }]
    expect(overload(period({ turns }), planned(), planned())).toBeNull()
  })
})

describe('time a project needs', () => {
  const friday = inDays(4)
  const inPeriod = (
    project: PlannedProject,
    own = period(),
  ): { first: PlannedProject; whole: WholePlan } => {
    const whole = wholePlan(own, [project])
    const [first] = whole.projects
    if (!first) {
      throw new Error('No project')
    }
    return { first, whole }
  }
  /** How many weeks are missing. */
  const short = (project: PlannedProject, own?: Period): number => {
    const { first, whole } = inPeriod(project, own)
    const shortage = shortageOf(first, whole)
    return shortage ? shortage.needs - shortage.has : 0
  }
  const offer = (project: PlannedProject, own?: Period): string | null => {
    const { first, whole } = inPeriod(project, own)
    return endToOffer(first, whole)
  }

  it('is short from half a week less than its duration', () => {
    expect(short(planned({ dueOn: friday }, { durationWeeks: 1 }))).toBe(0)
    expect(short(planned({ dueOn: friday }, { durationWeeks: 1.4 }))).toBe(0)
    expect(short(planned({ dueOn: friday }, { durationWeeks: 1.5 }))).toBe(0.5)
    expect(short(planned({ dueOn: friday }))).toBe(0)
  })

  it('leaves out the days when everyone on it is off', () => {
    const timeOff = [{ from: TODAY, to: friday }]
    const own = period({ members: [{ ...defaultMember('ana'), timeOff }, defaultMember('tom')] })
    const project = (personIds: string[]): PlannedProject =>
      planned({ dueOn: inDays(11) }, { durationWeeks: 2, personIds })
    expect(short(project(['ana']), own)).toBe(1)
    expect(short(project(['ana', 'tom']), own)).toBe(0)
  })

  it('says nothing once the end date has passed, or the project is delivered', () => {
    const plan = { durationWeeks: 9 }
    expect(short(planned({ startOn: inDays(-9), dueOn: inDays(-1) }, plan))).toBe(0)
    expect(short(planned({ dueOn: friday, finishedOn: TODAY }, plan))).toBe(0)
  })

  it('offers the end that follows from the duration and the buffer', () => {
    const own = period({ bufferShare: 0.2 })
    const plan = { durationWeeks: 5 }
    // 25 working days and a buffer of 5: six weeks, up to a Friday.
    expect(offer(planned({}, plan), own)).toBe(inDays(39))
    expect(offer(planned({ dueOn: inDays(20) }, plan), own)).toBe(inDays(39))
    expect(offer(planned({ dueOn: inDays(60) }, plan), own)).toBe(inDays(39))
    expect(offer(planned({ dueOn: inDays(39) }, plan), own)).toBeNull()
    // The Sunday after that Friday adds no working day.
    expect(offer(planned({ dueOn: inDays(41) }, plan), own)).toBeNull()
  })

  it('never offers to move a firm date', () => {
    const plan = { durationWeeks: 5, firmOn: TODAY }
    expect(offer(planned({ dueOn: inDays(20) }, plan))).toBeNull()
  })

  it('does not offer an end that is already over', () => {
    expect(offer(planned({ startOn: inDays(-30) }, { durationWeeks: 1 }))).toBeNull()
  })

  it('begins the buffer when the work is done', () => {
    const own = period({ bufferShare: 0.5 })
    const { first, whole } = inPeriod(planned({}, { durationWeeks: 2 }), own)
    expect(bufferStartsOn(first, whole)).toBe(inDays(14))
    // Three weeks later than it needs to end, the buffer is still only the last part.
    const long = planned({ dueOn: inDays(38) }, { durationWeeks: 1 })
    const roomy = wholePlan(period({ bufferShare: 0.2 }), [long])
    expect(roomy.projects.map((one) => bufferStartsOn(one, roomy))).toStrictEqual([inDays(38)])
  })

  it('leaves out the days that support takes, but only for the lowest projects in the list', () => {
    const turns = [{ from: inDays(7), to: inDays(13), personIds: ['ana'] }]
    /** The ends offered for two weeks of work, for projects in this order. */
    const offers = (projectsAtOnce: number, ...ranks: number[]): (string | null)[] => {
      const own = period({ projectsAtOnce, turns })
      const projects = ranks.map((rank) => planned({}, { rank, durationWeeks: 2 }))
      const whole = wholePlan(own, projects)
      const ends = whole.projects.map((one) => endToOffer(one, whole))
      // Without an end date, that is also how long it keeps its people busy.
      expect(commitmentsOf(whole).map(({ to }) => to)).toStrictEqual(ends)
      expect(whole.projects.map((one) => busyDays(one, whole)?.to)).toStrictEqual(ends)
      return ends
    }
    const [on, paused] = [inDays(11), inDays(18)]
    expect(offers(1, 1)).toStrictEqual([paused])
    expect(offers(2, 1)).toStrictEqual([on])
    expect(offers(2, 1, 2)).toStrictEqual([on, paused])
    expect(offers(2, 2, 1)).toStrictEqual([paused, on])
    expect(offers(2, 3, 1, 2)).toStrictEqual([paused, on, paused])

    // A firm date does not move, so it is short of the time that support takes.
    const firm = { rank: 2, durationWeeks: 2, firmOn: TODAY }
    const both = wholePlan(period({ turns }), [
      planned({}, { rank: 1 }),
      planned({ dueOn: on }, firm),
    ])
    expect(both.projects.map((one) => signalsFor(one, both))).toStrictEqual([
      [],
      [{ kind: 'short-of-time', needs: 2, has: 1, isOff: false, isOnSupport: true }],
    ])

    // What is left of an earlier period comes first.
    const own = period({ turns })
    const before = period({ id: 'before', startOn: inDays(-70), endOn: inDays(-1) })
    const old = planned({}, { rank: 9, durationWeeks: 2 }, before)
    const now = planned({}, { rank: 1, durationWeeks: 2 })
    const whole = wholePlan(own, [old, now], { periods: [before, own] })
    expect(whole.projects.map((one) => endToOffer(one, whole))).toStrictEqual([on, paused])
  })
})

describe('who has room', () => {
  it('says until when someone is full, without counting the project itself', () => {
    const own = period({ projectsAtOnce: 1 })
    const busy = planned({ startOn: TODAY, dueOn: inDays(9) }, { personIds: ['ana'] })
    const next = planned({ startOn: inDays(1) }, { personIds: [] })
    const whole = wholePlan(own, [busy, next])
    const [first, second] = whole.projects
    if (!first || !second) {
      throw new Error('No projects')
    }
    expect(fullDuring('ana', second, whole)).toStrictEqual([
      { from: inDays(1), to: inDays(9), isWithSupport: false },
    ])
    expect(fullDuring('ana', first, whole)).toStrictEqual([])
    // Without dates, someone who is full later is not free either.
    const undated = planned({ startOn: null }, { personIds: [] })
    const soon = planned({ startOn: inDays(3), dueOn: inDays(9) }, { personIds: ['ana'] })
    const plan = wholePlan(own, [soon, undated])
    expect(plan.projects.map((one) => fullDuring('ana', one, plan))).toStrictEqual([
      [],
      [{ from: inDays(3), to: inDays(9), isWithSupport: false }],
    ])
    // Someone who comes back from a holiday is still on the same project.
    const timeOff = [{ from: inDays(3), to: inDays(4) }]
    const away = period({ projectsAtOnce: 1, members: [{ ...defaultMember('ana'), timeOff }] })
    const later = wholePlan(away, [
      { ...busy, period: away },
      { ...next, period: away },
    ])
    expect(later.projects[1] && fullDuring('ana', later.projects[1], later)[0]?.to).toBe(inDays(9))
    // A weekend between two projects is not room either.
    const friday = planned({ startOn: TODAY, dueOn: inDays(4) }, { personIds: ['ana'] })
    const monday = planned({ startOn: inDays(7), dueOn: inDays(10) }, { personIds: ['ana'] })
    const third = planned({ dueOn: inDays(10) }, { personIds: [] })
    const row = wholePlan(own, [friday, monday, third])
    expect(row.projects[2] && fullDuring('ana', row.projects[2], row)[0]?.to).toBe(inDays(10))
    // A support turn takes the place of one project.
    const turns = [{ from: TODAY, to: inDays(13), personIds: ['ana'] }]
    const team = (projectsAtOnce: number): WholePlan =>
      wholePlan(period({ projectsAtOnce, turns }), [
        planned({ dueOn: inDays(4) }),
        planned({ dueOn: inDays(20) }, { personIds: [] }),
      ])
    const during = (subject: WholePlan): (Span & { isWithSupport: boolean })[] | undefined =>
      subject.projects[1] && fullDuring('ana', subject.projects[1], subject)
    expect(during(team(3))).toStrictEqual([])
    expect(during(team(2))).toStrictEqual([{ from: TODAY, to: inDays(4), isWithSupport: true }])
    expect(during(team(1))).toStrictEqual([{ from: TODAY, to: inDays(13), isWithSupport: true }])
    // Less than a week in between is not room, and more is.
    const two = (from: number): WholePlan =>
      wholePlan(own, [
        planned({ startOn: TODAY, dueOn: inDays(3) }, { personIds: ['ana'] }),
        planned({ startOn: inDays(from), dueOn: inDays(30) }, { personIds: ['ana'] }),
        planned({ dueOn: inDays(40) }, { personIds: [] }),
      ])
    const spansOf = (subject: WholePlan): string[][] | undefined =>
      subject.projects[2] &&
      fullDuring('ana', subject.projects[2], subject).map(({ from, to }) => [from, to])
    expect(spansOf(two(8))).toStrictEqual([[TODAY, inDays(30)]])
    expect(spansOf(two(14))).toStrictEqual([
      [TODAY, inDays(3)],
      [inDays(14), inDays(30)],
    ])
  })
})

describe('does the period hold', () => {
  it('counts every project once', () => {
    const own = period()
    const projects = [
      planned({ dueOn: inDays(69) }),
      planned({ dueOn: inDays(70) }),
      planned({}),
      planned({ startOn: null, dueOn: inDays(60) }),
      planned({ dueOn: inDays(-1) }),
      planned({ dueOn: TODAY, finishedOn: TODAY }),
      planned({ dueOn: TODAY }, {}, null),
    ]
    const count = (all: PlannedProject[], today = TODAY): Record<Health, number> =>
      overviewOf(own, wholePlan(own, all, { today }))
    expect(count(projects)).toStrictEqual({
      delivered: 1,
      late: 1,
      attention: 1,
      'all-done': 0,
      unplanned: 1,
      undated: 1,
      'not-started': 0,
      early: 1,
      'on-track': 0,
    })
    // Late comes first, also for one that ends after the period.
    expect(count([planned({ dueOn: inDays(75) })], inDays(80))).toMatchObject({
      late: 1,
      attention: 0,
    })
  })

  it('knows what is still going on from another period', () => {
    const own = period({ startOn: inDays(14) })
    const now = period({ id: 'now', endOn: inDays(13) })
    const running = planned({ dueOn: inDays(20) }, {}, now)
    const find = (projects: PlannedProject[], today = TODAY): string[] =>
      runningInto(own, { ...wholePlan(own, projects), today }).map(({ project }) => project.id)
    expect(
      find([running, planned({ dueOn: inDays(13) }, {}, now), planned({}, {}, own)]),
    ).toStrictEqual([running.project.id])
    expect(
      find([planned({ dueOn: inDays(20) }, {}, period({ id: 'x', teamId: 'other' }))]),
    ).toStrictEqual([])
    // Once its period is over, it is in the list of what was not finished.
    expect(find([running], inDays(14))).toStrictEqual([])
  })

  it('offers no end that the pace so far cannot reach', () => {
    const own = period({ startOn: inDays(-20) })
    const issue = (key: string, isDone: boolean): Issue => ({
      url: null,
      id: key,
      key,
      projectId: 'E',
      title: key,
      description: '',
      canDelete: true,
      assigneeId: null,
      createdOn: inDays(-20),
      createdAt: '',
      statusChanges: isDone ? [{ on: inDays(-10), to: 'done' }] : [],
      blockedByIds: [],
      relatedIds: [],
    })
    const offer = (left: number, durationWeeks = 4, dueOn: string | null = null): string | null => {
      const project = planned({ startOn: inDays(-20), dueOn }, { durationWeeks }, own)
      const issues = Array.from({ length: 3 + left }, (_, index) => issue(`T${index}`, index < 3))
      return endToOffer({ ...project, issues }, wholePlan(own, [project]))
    }
    expect(offer(1)).toBe(inDays(7))
    expect(offer(30)).toBeNull()
    // An earlier end than it has now is only better when its slower pace reaches it too.
    expect(offer(3, 5)).toBe(inDays(14))
    expect(offer(3, 5, inDays(21))).toBeNull()
    expect(offer(2, 5, inDays(21))).toBe(inDays(14))
  })

  it('warns before the project starts', () => {
    const own = period()
    const project = planned({ startOn: inDays(60), dueOn: inDays(74) }, { durationWeeks: 4 })
    const [first] = wholePlan(own, [project]).projects
    expect(first && signalsFor(first, wholePlan(own, []))).toStrictEqual([
      { kind: 'short-of-time', needs: 4, has: 2.2, isOff: false, isOnSupport: false },
      { kind: 'ends-after-period' },
    ])
  })

  it('notices an active project with nobody on it', () => {
    const own = period()
    const kinds = (personIds: string[]): Signal[] =>
      signalsFor(planned({}, { personIds }, own), wholePlan(own, []))
    expect(kinds(['guest'])).toStrictEqual([{ kind: 'nobody-on-it' }])
    expect(kinds(['tom'])).toStrictEqual([])
    // Before it starts, only when there was someone, who left.
    const coming = (personIds: string[]): Signal[] =>
      signalsFor(
        planned({ startOn: inDays(9) }, { personIds }, own),
        wholePlan(own, [], { today: TODAY }),
      )
    expect(coming(['guest'])).toStrictEqual([{ kind: 'nobody-on-it' }])
    expect(coming([])).toStrictEqual([])
    const empty = period({ members: [] })
    expect(signalsFor(planned({}, {}, empty), wholePlan(empty, []))).toStrictEqual([])
  })
})

describe('expected finish', () => {
  /** Half of its issues are done, evenly, so the other half takes as long again. */
  const issues = Array.from({ length: 8 }, (_, index): Issue => ({
    id: `T-${index}`,
    key: `T-${index}`,
    url: null,
    projectId: 'E',
    title: '',
    description: '',
    canDelete: true,
    assigneeId: null,
    createdOn: inDays(-28),
    createdAt: '',
    statusChanges: index < 4 ? [{ on: inDays(-7 * index - 1), to: 'done' }] : [],
    blockedByIds: [],
    relatedIds: [],
  }))
  const finish = (own: Period, others: PlannedProject[] = []): Forecast & { health: Health } => {
    const one = planned(
      { startOn: inDays(-28), dueOn: inDays(28) },
      { rank: 9, personIds: ['ana'] },
      own,
    )
    const project = { ...one, issues }
    const whole = wholePlan(own, [...others, project])
    return { ...expectedFinish(inDays(-28), project, whole), health: healthOf(project, whole) }
  }
  const members = [{ ...defaultMember('ana'), timeOff: [{ from: inDays(7), to: inDays(11) }] }]

  it('is how far someone has to be free who may help with a late project', () => {
    const own = period({ projectsAtOnce: 1 })
    const late = { ...planned({ startOn: inDays(-28), dueOn: inDays(14) }, {}, own), issues }
    const later = planned({ startOn: inDays(16), dueOn: inDays(25) }, { personIds: ['tom'] })
    const whole = wholePlan(own, [late, later])
    expect(fullDuring('tom', late, whole)).toStrictEqual([
      { from: inDays(16), to: inDays(25), isWithSupport: false },
    ])
  })

  it('is later when nobody can work on it, so it is not on track anymore', () => {
    expect(finish(period())).toStrictEqual({
      kind: 'range',
      earliest: inDays(28),
      latest: inDays(28),
      health: 'on-track',
    })
    expect(finish(period({ members }))).toMatchObject({ earliest: inDays(35), health: 'late' })
  })

  it('counts the days that support pauses it, but not a turn that leaves room for it', () => {
    const turns = [{ from: inDays(7), to: inDays(13), personIds: ['ana'] }]
    const busy = planned({ dueOn: inDays(40) }, { rank: 1, personIds: ['ana'] })
    expect(finish(period({ turns }))).toMatchObject({ earliest: inDays(28), health: 'on-track' })
    expect(finish(period({ turns }), [busy])).toMatchObject({
      earliest: inDays(35),
      health: 'late',
    })
  })
})

describe('the finish as planned', () => {
  const issue = (index: number, isDone: boolean): Issue => ({
    id: `N-${index}`,
    key: `N-${index}`,
    url: null,
    projectId: 'E',
    title: '',
    description: '',
    canDelete: true,
    assigneeId: null,
    createdOn: TODAY,
    createdAt: '',
    statusChanges: isDone ? [{ on: TODAY, to: 'done' }] : [],
    blockedByIds: [],
    relatedIds: [],
  })
  const finish = (
    project: Partial<PlannedProject['project']>,
    durationWeeks: number | null,
    own: Period = period(),
  ): string | null => {
    const issues = [0, 1, 2, 3].map((index) => issue(index, index === 0))
    const one = { ...planned(project, { durationWeeks }, own), issues }
    return finishAsPlanned(one, wholePlan(own, [one]))
  }

  it('takes three quarters of the duration when three of four issues are left', () => {
    // 15 of 20 working days from Monday, today included.
    expect(finish({}, 4)).toBe(inDays(18))
  })

  it('adds the buffer, and the days when nobody can work on it', () => {
    // 18 of 24 working days.
    expect(finish({}, 4, period({ bufferShare: 0.2 }))).toBe(inDays(23))
    const members = [{ ...defaultMember('ana'), timeOff: [{ from: inDays(7), to: inDays(11) }] }]
    expect(finish({}, 4, period({ members }))).toBe(inDays(25))
  })

  it('goes by the dates without a duration, and needs one of them', () => {
    expect(finish({ dueOn: inDays(25) }, null)).toBe(inDays(18))
    expect(finish({}, null)).toBeNull()
    expect(finish({ startOn: null }, 4)).toBeNull()
  })

  it('is nothing without issues', () => {
    const one = planned({}, { durationWeeks: 4 })
    expect(finishAsPlanned(one, wholePlan(period(), [one]))).toBeNull()
  })
})

describe('issues that were added lately', () => {
  let next = 0
  const known = (created: number, done?: number): Issue => ({
    id: `I-${next++}`,
    key: '',
    url: null,
    projectId: '',
    title: '',
    description: '',
    canDelete: true,
    assigneeId: null,
    createdOn: inDays(created),
    createdAt: '',
    statusChanges: done === undefined ? [] : [{ on: inDays(done), to: 'done' }],
    blockedByIds: [],
    relatedIds: [],
  })
  const whole = wholePlan(period(), [])
  const project = (issues: Issue[], fields: Partial<Project> = {}): PlannedProject => ({
    ...planned({ startOn: inDays(-20), ...fields }, { durationWeeks: 4 }),
    issues,
  })
  // 4 done in 20 days, 2 of them in the last 14. That is one in 5 days, or one in 7.
  const old = [...[-18, -16, -8, -2].map((day) => known(-20, day)), known(-20), known(-20)]

  it('says when the project would be finished without them', () => {
    const now = project([...old, known(-13), known(0)])
    expect(finishOf(now, whole)).toStrictEqual({
      kind: 'range',
      earliest: inDays(20),
      latest: inDays(28),
    })
    expect(addedLately(now, whole)).toStrictEqual({
      issues: 2,
      without: { kind: 'range', earliest: inDays(10), latest: inDays(14) },
    })
  })

  it('leaves out finished ones, those from before, and what the project started with', () => {
    expect(addedLately(project([...old, known(-14), known(-5, -1)]), whole)).toBeNull()
    const start = { startOn: inDays(-3) }
    expect(addedLately(project([known(-3, -1), known(-2)], start), whole)).toBeNull()
    const grown = project([known(-3, -1), known(-2), known(-1)], start)
    expect(addedLately(grown, whole)).toMatchObject({ issues: 1 })
  })

  it('has no finish for a project that has not started, is over, or has nothing left', () => {
    expect(finishOf(project([known(-20, -9), known(-20, -2)]), whole)).toBeNull()
    expect(finishOf(project(old, { startOn: inDays(1) }), whole)).toBeNull()
    expect(finishOf(project(old, { finishedOn: TODAY }), whole)).toBeNull()
  })
})
