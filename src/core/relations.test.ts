import { describe, expect, it } from 'vitest'
import type { Issue } from './model.ts'
import {
  canRelate,
  isKeyOf,
  isRelated,
  type Linked,
  openBlockers,
  type Relation,
} from './relations.ts'
import { planned } from './testing.ts'

const linked = (id: string, blockedByIds: string[] = [], relatedIds: string[] = []): Linked => ({
  id,
  blockedByIds,
  relatedIds,
})

describe('which relations someone can add', () => {
  const [first, second, third] = [linked('1'), linked('2', ['1']), linked('3', ['2', '9'], ['1'])]
  const all = new Map([first, second, third].map((one) => [one.id, one]))
  const canAdd = (one: Linked, relation: Relation, other: Linked): boolean =>
    canRelate(one, other, relation, all)

  it('reads a relation from both ends', () => {
    expect(isRelated(second, first, 'blocked-by')).toBe(true)
    expect(isRelated(first, second, 'blocks')).toBe(true)
    expect(isRelated(first, second, 'blocked-by')).toBe(false)
    expect(isRelated(third, first, 'relates-to')).toBe(true)
  })

  it('allows no circle, also not through others', () => {
    expect(canAdd(first, 'blocked-by', third)).toBe(false)
    expect(canAdd(third, 'blocks', first)).toBe(false)
    expect(canAdd(third, 'blocked-by', first)).toBe(true)
    expect(canAdd(first, 'blocks', third)).toBe(true)
  })

  it('allows none with itself, and none twice', () => {
    expect(canAdd(first, 'relates-to', first)).toBe(false)
    expect(canAdd(second, 'blocked-by', first)).toBe(false)
    expect(canAdd(third, 'relates-to', first)).toBe(false)
    expect(canAdd(third, 'relates-to', second)).toBe(true)
  })

  it('comes to an end when the tracker has a circle', () => {
    const [one, other] = [linked('1', ['2']), linked('2', ['1'])]
    const both = new Map([one, other].map((each) => [each.id, each]))
    expect(canRelate(linked('3'), one, 'blocked-by', both)).toBe(true)
  })
})

it('counts only what still blocks an issue', () => {
  const issue = (id: string, fields: Partial<Issue> = {}): Issue => ({
    id,
    key: id,
    url: null,
    projectId: 'A1',
    title: id,
    description: '',
    canDelete: true,
    assigneeId: null,
    createdOn: '2026-04-01',
    createdAt: '',
    statusChanges: [],
    blockedByIds: [],
    relatedIds: [],
    ...fields,
  })
  const blocked = issue('3', { blockedByIds: ['1', '2', 'elsewhere'] })
  const done = issue('2', { statusChanges: [{ on: '2026-04-02', to: 'done' }] })
  const projects = [
    { ...planned({ title: 'A1' }), issues: [issue('1'), done, blocked] },
    planned({ title: 'B2' }),
    planned({ title: 'C3', finishedOn: '2026-04-02' }),
  ]
  const ids = projects.map(({ project }) => project.id)
  const own = { ...blocked, blockedByIds: [...blocked.blockedByIds, ...ids] }
  expect(openBlockers(own, { projects, support: [] }).map(({ id }) => id)).toStrictEqual([
    ids[0],
    ids[1],
    '1',
  ])
})

it('knows a whole number from a part of one', () => {
  const keys = ['shop#120', 'shop#12', 'SHOP-12']
  expect(keys.map((key) => isKeyOf('#12', key))).toStrictEqual([false, true, true])
  expect(keys.map((key) => isKeyOf('12 ', key))).toStrictEqual([false, true, true])
  expect(keys.map((key) => isKeyOf('shop-12', key))).toStrictEqual([false, false, true])
})
