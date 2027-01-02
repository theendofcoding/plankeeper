import { expect, it } from 'vitest'
import { supportOnBoard } from './board.ts'
import type { Issue, Team } from './model.ts'

const TODAY = '2026-04-20'

const issue = (id: string, fields: Partial<Issue> = {}): Issue => ({
  id,
  key: id,
  url: null,
  projectId: null,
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
const team = (id: string, supportPeople: number, ...personIds: string[]): Team => ({
  id,
  name: id,
  supportPeople,
  supportWeeks: 2,
  projectsAtOnce: 1,
  bufferShare: 0.3,
  periodLength: { count: 3, unit: 'month' },
  members: personIds.map((personId) => ({
    personId,
    projectsAtOnce: 1,
    takesTurns: true,
    timeOff: [],
  })),
})

it('shows support issues on the board of whoever has them, and the others where there is a rotation', () => {
  const [core, web, data] = [team('core', 1, 'ana'), team('web', 1, 'wei'), team('data', 0, 'tom')]
  const support = [
    issue('of nobody'),
    issue('of ana', { assigneeId: 'ana' }),
    issue('of tom', { assigneeId: 'tom' }),
    issue('of a stranger', { assigneeId: 'sam' }),
    issue('just done', { statusChanges: [{ on: '2026-04-19', to: 'done' }] }),
    issue('long done', { statusChanges: [{ on: '2026-04-02', to: 'done' }] }),
  ]
  const on = (one: Team): string[] =>
    supportOnBoard(support, one, [core, web, data], TODAY).map(({ id }) => id)
  expect(on(core)).toStrictEqual(['of nobody', 'of ana', 'of a stranger', 'just done'])
  expect(on(web)).toStrictEqual(['of nobody', 'of a stranger', 'just done'])
  expect(on(data)).toStrictEqual(['of tom'])
})
