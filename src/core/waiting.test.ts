import { describe, expect, it } from 'vitest'
import type { Period, PlannedProject, Project } from './model.ts'
import { placeToDragFrom } from './moving.ts'
import { datesFor, type Schedule, suggestSchedule } from './schedule.ts'
import { healthOf, signalsFor } from './signals.ts'
import { idea, inDays, period, planned, TODAY, wholePlan } from './testing.ts'
import { isWaitingFor, waitProblem } from './waiting.ts'

/** From today to a day, for someone who has nothing to do with the rest. */
const work = (
  title: string,
  dueOn: string | null,
  project: Partial<Project> = {},
): PlannedProject => planned({ title, dueOn, ...project }, { personIds: ['tom'], rank: 9 })

const suggest = (projects: PlannedProject[], own: Period = period()): Schedule =>
  suggestSchedule(own, wholePlan(own, projects))
const startsOf = (projects: PlannedProject[], own?: Period): (string | null)[][] =>
  suggest(projects, own).placed.map((one) => [one.planned.project.title, one.startOn])

const problemOf = (one: PlannedProject, projects: PlannedProject[]): (string | null)[] | null => {
  const wait = waitProblem(one, wholePlan(period(), [one, ...projects]))
  return wait && [wait.problem, wait.on.project.title, 'until' in wait ? wait.until : null]
}

describe('what is wrong', () => {
  const first = work('A1', inDays(11))

  it('is nothing without a link, or without a start', () => {
    expect(problemOf(idea('B2', { startOn: inDays(1) }), [first])).toBeNull()
    expect(problemOf(idea('B2', { waitsFor: [first] }), [first])).toBeNull()
  })

  it('is a start before the other one is over', () => {
    expect(
      problemOf(idea('B2', { waitsFor: [first], startOn: inDays(11) }), [first]),
    ).toStrictEqual(['early', 'A1', inDays(11)])
    expect(problemOf(idea('B2', { waitsFor: [first], startOn: inDays(14) }), [first])).toBeNull()
  })

  it('is measured against the one that ends last', () => {
    const last = work('A2', inDays(18))
    const both = idea('B3', { waitsFor: [last, first], startOn: inDays(1) })
    expect(problemOf(both, [first, last])).toStrictEqual(['early', 'A2', inDays(18)])
  })

  it('counts an end that has passed as today, until the project is delivered', () => {
    const late = work('A1', inDays(-3), { startOn: inDays(-20) })
    const next = idea('B2', { waitsFor: [late], startOn: inDays(1) })
    expect(problemOf(next, [late])).toBeNull()
    expect(
      problemOf({ ...next, project: { ...next.project, startOn: TODAY } }, [late]),
    ).toStrictEqual(['started', 'A1', null])
  })

  it('is an end that nobody knows', () => {
    const endless = work('A1', null)
    expect(
      problemOf(idea('B2', { waitsFor: [endless], startOn: inDays(7) }), [endless]),
    ).toStrictEqual(['no-end', 'A1', null])
  })

  it('is nothing once the other one is delivered, or not here', () => {
    const done = work('A1', inDays(11), { startOn: inDays(-5), finishedOn: inDays(-1) })
    expect(problemOf(idea('B2', { waitsFor: [done], startOn: inDays(1) }), [done])).toBeNull()
    expect(problemOf(idea('B2', { waitsFor: [done], startOn: inDays(1) }), [])).toBeNull()
  })

  it('is a circle, also through others, but not for the ones next to it', () => {
    const [top, middle, bottom] = [idea('A1'), idea('B2'), idea('C3')]
    const link = (one: PlannedProject, other: PlannedProject): PlannedProject => ({
      ...one,
      project: { ...one.project, blockedByIds: [other.project.id] },
    })
    const circle = [link(top, middle), link(middle, bottom), link(bottom, top)] as const
    const next = idea('D4', { waitsFor: [top] })
    expect(problemOf(circle[0], [circle[1], circle[2]])).toStrictEqual(['circle', 'B2', null])
    expect(problemOf(next, [...circle])).toBeNull()
    expect(isWaitingFor(next, bottom, circle)).toBe(true)
    expect(isWaitingFor(bottom, next, circle)).toBe(false)
  })

  it('is a signal, and asks for attention', () => {
    const next = idea('B2', {
      waitsFor: [first],
      startOn: inDays(1),
      dueOn: inDays(7),
      personIds: ['ana'],
    })
    const whole = wholePlan(period(), [first, next])
    expect(signalsFor(next, whole).map(({ kind }) => kind)).toStrictEqual(['waits'])
    expect(healthOf(next, whole)).toBe('attention')
  })
})

describe('a suggested schedule', () => {
  it('starts on the next working day after the one it waits for, and says so', () => {
    // A Friday, so the next one is a Monday.
    const first = work('A1', inDays(11))
    const [placement] = suggest([first, idea('B2', { waitsFor: [first] })]).placed
    expect(placement).toMatchObject({
      startOn: inDays(14),
      waits: { planned: { project: { title: 'A1' } }, end: inDays(11) },
    })
  })

  it('says nothing about one that is over before a suggestion could start', () => {
    const first = work('A1', TODAY)
    expect(suggest([first, idea('B2', { waitsFor: [first] })]).placed[0]).toMatchObject({
      startOn: inDays(1),
      isRightAway: true,
      waits: null,
    })
  })

  it('places the ones it waits for right before it, also from the end of the list', () => {
    const last = idea('C3')
    const middle = idea('B2', { waitsFor: [last] })
    const one = { projectsAtOnce: 1 }
    const own = period({ members: [{ personId: 'ana', takesTurns: true, timeOff: [], ...one }] })
    expect(
      startsOf([idea('A1', { waitsFor: [middle] }), middle, last, idea('D4')], own),
    ).toStrictEqual([
      ['C3', inDays(1)],
      ['B2', inDays(8)],
      ['A1', inDays(15)],
      ['D4', inDays(22)],
    ])
  })

  it('says when one goes before a more important project, and only then', () => {
    const low = idea('Z9', { ownerId: 'ana', durationWeeks: 2 })
    const between = idea('C3', { ownerId: 'ana', durationWeeks: 2 })
    const next = idea('B2', { waitsFor: [low], ownerId: 'tom' })
    const own = period({ projectsAtOnce: 1 })
    const reasons = (projects: PlannedProject[]): (string | null)[][] =>
      suggest(projects, own).placed.map((one) => [
        one.planned.project.title,
        one.goesFirstFor?.project.title ?? null,
      ])
    expect(reasons([next, between, low])).toStrictEqual([
      ['Z9', 'B2'],
      ['B2', null],
      ['C3', null],
    ])
    expect(reasons([next, low])).toStrictEqual([
      ['Z9', null],
      ['B2', null],
    ])
    // One without a duration gets no place, so nothing has to go first.
    const unknown = idea('B2', { waitsFor: [low], durationWeeks: null })
    expect(reasons([unknown, between, low])).toStrictEqual([
      ['C3', null],
      ['Z9', null],
    ])
  })

  it('makes room for what a project with a start that someone set waits for', () => {
    const low = idea('Z9', { durationWeeks: 2, personIds: ['ana'] })
    const own = period({ projectsAtOnce: 1 })
    const between = idea('C3', { durationWeeks: 2, personIds: ['ana'] })
    const set = { startOn: inDays(21) }
    const ana = { durationWeeks: 2, personIds: ['ana'] }
    for (const dueOn of [null, inDays(32)]) {
      const main = idea('A1', { waitsFor: [low], ...set, dueOn, ...ana })
      const { placed, conflicts } = suggest([main, between, low], own)
      expect(conflicts).toStrictEqual([])
      expect(placed.find((one) => one.planned.project.title === 'Z9')).toMatchObject({
        startOn: inDays(1),
        goesFirstFor: { project: main.project },
      })
    }
  })

  it('keeps a firm date before what a project with a start that someone set waits for', () => {
    const low = idea('Z9', { durationWeeks: 4, personIds: ['ana'] })
    const firm = idea('F2', {
      dueOn: inDays(25),
      durationWeeks: 3,
      personIds: ['ana'],
      firmOn: inDays(25),
    })
    const main = idea('X5', {
      waitsFor: [low],
      startOn: inDays(14),
      dueOn: inDays(25),
      personIds: ['tom'],
    })
    const { placed, unplaced } = suggest([firm, main, low], period({ projectsAtOnce: 1 }))
    expect(unplaced).toStrictEqual([])
    expect(placed.map((one) => one.planned.project.title)).toStrictEqual(['F2', 'Z9'])
  })

  it('does not say that the most important project goes ahead', () => {
    const top = idea('A1')
    const firm = [idea('B2', { waitsFor: [top] }), idea('C3')].map((one) => ({
      ...one,
      project: { ...one.project, dueOn: inDays(60) },
      plan: { ...one.plan, firmOn: inDays(60) },
    }))
    expect(suggest([top, ...firm]).placed.map(({ goesFirstFor }) => goesFirstFor)).toStrictEqual([
      null,
      null,
      null,
    ])
  })

  it('changes nothing when asked again', () => {
    const first = idea('B2')
    const projects = [idea('A1', { waitsFor: [first] }), first]
    const { placed } = suggest(projects)
    const accepted = projects.map((project) => {
      const found = placed.find((one) => one.planned.project.id === project.project.id)
      if (!found) {
        return project
      }
      const { startOn, dueOn, personIds, suggested } = found
      return {
        ...project,
        project: { ...project.project, startOn, dueOn },
        plan: { ...project.plan, personIds, suggested },
      }
    })
    expect(placed).toHaveLength(2)
    expect(suggest(accepted)).toMatchObject({ placed: [], unplaced: [], conflicts: [] })
  })

  it('moves what it placed when the other end moves', () => {
    const first = work('A1', inDays(11))
    const dates = { startOn: inDays(1), dueOn: inDays(7) }
    const next = idea('B2', {
      waitsFor: [first],
      ...dates,
      personIds: ['ana'],
      suggested: { ...dates, personId: 'ana' },
    })
    expect(startsOf([first, next])).toStrictEqual([['B2', inDays(14)]])
  })

  it('keeps a start that someone set, and says that it is too early', () => {
    const first = work('A1', inDays(11))
    const next = idea('B2', { waitsFor: [first], startOn: inDays(1), personIds: ['ana'] })
    const { placed, conflicts } = suggest([first, next])
    expect(placed).toMatchObject([{ startOn: inDays(1), dueOn: inDays(7), waits: null }])
    expect(conflicts).toMatchObject([
      { planned: { project: { title: 'B2' } }, wait: { problem: 'early', until: inDays(11) } },
    ])
  })

  it.each([
    ['has no end', null, null],
    ['ends too late for it', inDays(67), inDays(67)],
  ])('has no place for one that waits for a project that %s', (_, dueOn, end) => {
    const first = work('A1', dueOn)
    expect(suggest([first, idea('B2', { waitsFor: [first] })]).unplaced).toMatchObject([
      { reason: 'waits', waits: { end, isCircle: false }, besides: [], causes: [] },
    ])
  })

  it('blames the one it waits for when it would be too late, also with room', () => {
    const first = work('A1', inDays(80))
    const busy = planned({ title: 'Z1', dueOn: inDays(69) }, { personIds: ['ana'] })
    const next = idea('B2', { waitsFor: [first], personIds: ['ana'] })
    const own = period({ projectsAtOnce: 1 })
    expect(suggest([first, busy, next], own).unplaced).toMatchObject([{ reason: 'waits' }])
  })

  it('gives a support turn to someone else when that leaves room after the wait', () => {
    const first = work('A1', inDays(32))
    const next = idea('B2', { waitsFor: [first], ownerId: 'ana', durationWeeks: 3 })
    const own = period({ projectsAtOnce: 1, turns: [] })
    const { placed, unplaced } = suggest([first, next], own)
    expect(unplaced).toStrictEqual([])
    expect(placed).toMatchObject([{ startOn: inDays(35), personIds: ['ana'] }])
  })

  it('names what else is in the way after the one it waits for', () => {
    const first = work('A1', inDays(25))
    const busy = planned(
      { title: 'Z1', startOn: inDays(28), dueOn: inDays(67) },
      { personIds: ['ana'] },
    )
    const next = idea('B2', { waitsFor: [first], durationWeeks: 3, personIds: ['ana'] })
    const { unplaced } = suggest([first, busy, next], period({ projectsAtOnce: 1 }))
    expect(unplaced).toMatchObject([{ reason: 'no-room', waits: { end: inDays(25) } }])
    expect(unplaced[0]?.besides.map(({ project }) => project.title)).toStrictEqual(['Z1'])
  })

  it('names the one it waits for only when it could start sooner without that', () => {
    const first = work('A1', inDays(4))
    const busy = planned({ title: 'Z1', dueOn: inDays(18) }, { personIds: ['ana'] })
    const next = idea('B2', { waitsFor: [first], personIds: ['ana'] })
    const own = period({ projectsAtOnce: 1 })
    expect(suggest([first, busy, next], own).placed).toMatchObject([
      { waits: null, after: { project: busy.project } },
    ])
  })

  it('does not blame the one it waits for when there is no room anyway', () => {
    const first = work('A1', inDays(4))
    const busy = planned({ title: 'Z1', dueOn: inDays(69) }, { personIds: ['ana'] })
    const next = idea('B2', { waitsFor: [first], personIds: ['ana'] })
    const own = period({ projectsAtOnce: 1 })
    expect(suggest([first, busy, next], own).unplaced).toMatchObject([{ reason: 'no-room' }])
  })

  it('leaves out a circle, and whatever waits for it, but not the others', () => {
    const [top, next] = [idea('A1'), idea('B2')]
    top.project.blockedByIds = [next.project.id]
    next.project.blockedByIds = [top.project.id]
    const { placed, unplaced } = suggest([top, next, idea('C3', { waitsFor: [top] }), idea('D4')])
    expect(placed.map((one) => one.planned.project.title)).toStrictEqual(['D4'])
    expect(
      unplaced.map((one) => [one.planned.project.title, one.reason, one.waits?.isCircle]),
    ).toStrictEqual([
      ['A1', 'waits', true],
      ['B2', 'waits', true],
      ['C3', 'waits', false],
    ])
  })
})

it('looks for the time of a person, and for the place of a bar, after the one it waits for', () => {
  const own = period()
  const first = work('A1', inDays(11))
  const next = { ...idea('B2', { waitsFor: [first] }), period: own }
  const whole = wholePlan(own, [first, next])
  expect(datesFor('ana', next, whole)?.startOn).toBe(inDays(14))
  expect(placeToDragFrom(next, whole)?.from).toBe(inDays(14))
  // It ends too late, and the bar still needs a place.
  const late = work('A2', inDays(80))
  const stuck = { ...idea('B3', { waitsFor: [late] }), period: own }
  expect(placeToDragFrom(stuck, wholePlan(own, [late, stuck]))?.from).toBe(inDays(1))
})
