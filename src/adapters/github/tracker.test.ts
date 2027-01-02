import { beforeEach, expect, it } from 'vitest'
import { currentStatus } from '../../core/model.ts'
import { isNormalizedError, noThrow } from '../../noThrow.ts'
import { Refusal, type Tracker } from '../../ports.ts'
import type { Repository } from './sources.ts'
import {
  type Attach,
  createGithubTracker,
  type History,
  type ProjectDates,
  type Send,
} from './tracker.ts'
import { trusted } from './trusted.ts'

const SHOP = 'ana/shop'
const API = 'ana/api'
const REPO_IDS: Record<string, number> = { [SHOP]: 10, [API]: 20, 'tom/shop': 30 }
const SHOP_REPO: Repository = { id: '10', name: SHOP }
const API_REPO: Repository = { id: '20', name: API }

type Fields = {
  title?: string
  status?: string
  labels?: string[]
  parent?: number
  parentLabels?: string[]
  parentRepo?: string
  repo?: string
  updatedAt?: string
  createdAt?: string
  closedAt?: string
  stateReason?: string
  assignee?: string
  assigneeId?: string
  /** As "ana/shop 2". `null` is one that this person cannot see. */
  blockedBy?: (string | null)[]
  relatesTo?: (string | null)[]
}

const CATEGORIES: Record<string, string> = {
  Backlog: 'Backlog',
  Todo: 'Planned',
  'In progress': 'Started',
  QA: 'Started',
  'In review': 'Started',
  Done: 'Completed',
}
type FakeStatus = { id: string; name: string; category: { name: string | undefined } }
const statusCalled = (name: string): FakeStatus => ({
  id: name,
  name,
  category: { name: CATEGORIES[name] },
})

type FakeRepository = { databaseId: number; nameWithOwner: string }
type Place = { number: number; repository: FakeRepository }
const placeOf = (repository = SHOP): FakeRepository => ({
  databaseId: REPO_IDS[repository] ?? 0,
  nameWithOwner: repository,
})

type FakeIssue = Place & {
  id: string
  url: string
  title: string
  body: string
  state: string
  stateReason: string | null
  status: FakeStatus | null
  createdAt: string
  updatedAt: string
  closedAt: string | null
  viewerCanDelete: boolean
  parent: (Place & { labels?: { nodes: { name: string }[] } }) | null
  labels: { nodes: { name: string }[] }
  assignees: { nodes: { id: string; login: string; name: string | null }[] }
  blockedBy: { nodes: (Place | null)[] }
  relatesTo: { nodes: (Place | null)[] }
}
const placesOf = (names: readonly (string | null)[] = []): { nodes: (Place | null)[] } => ({
  nodes: names.map((one) => {
    const [repository, number] = (one ?? '').split(' ', 2)
    return one === null ? null : { number: Number(number), repository: placeOf(repository) }
  }),
})
const issue = (number: number, fields: Fields = {}): FakeIssue => ({
  id: `id-${fields.repo ?? SHOP}-${number}`,
  number,
  url: `https://github.com/${fields.repo ?? SHOP}/issues/${number}`,
  repository: placeOf(fields.repo),
  title: fields.title ?? `Issue ${number}`,
  body: '',
  state: fields.closedAt === undefined ? 'OPEN' : 'CLOSED',
  stateReason: fields.stateReason ?? null,
  status: statusCalled(fields.status ?? 'Todo'),
  createdAt: fields.createdAt ?? '2026-03-01T12:00:00Z',
  updatedAt: fields.updatedAt ?? '2026-03-02T12:00:00Z',
  closedAt: fields.closedAt ?? null,
  viewerCanDelete: true,
  parent:
    fields.parent === undefined
      ? null
      : {
          number: fields.parent,
          repository: placeOf(fields.parentRepo),
          labels: {
            nodes: (fields.parentLabels ?? []).map((name) => ({ name })),
          },
        },
  labels: { nodes: (fields.labels ?? []).map((name) => ({ name })) },
  assignees: {
    nodes:
      fields.assignee === undefined
        ? []
        : [{ id: fields.assigneeId ?? 'u1', login: fields.assignee, name: null }],
  },
  blockedBy: placesOf(fields.blockedBy),
  relatesTo: placesOf(fields.relatesTo),
})
const project = (number: number, fields: Fields = {}): FakeIssue =>
  issue(number, { labels: ['project'], ...fields })

/** What is in GitHub, and what the tracker asked for. */
let github: FakeIssue[]
let asked: { name: string; variables: Record<string, unknown> }[]
/** Repositories that this person cannot see anymore. */
let gone: string[]
let permission: string
let repos: Repository[]
let history: History
let dates: ProjectDates
let time: string
/** Whether GitHub refuses to say which statuses there are. */
let isRefused: boolean
let hasBlockedLabel: boolean
let supportLabel: string | null
let statusNames: string[]
let comments: Record<string, unknown>[]
/** What GitHub makes of a description. */
let descriptionPage: string
let attached: Parameters<Attach>[]

beforeEach(() => {
  github = []
  asked = []
  gone = []
  permission = 'ADMIN'
  repos = [SHOP_REPO]
  history = {}
  dates = {}
  time = '2026-03-10T12:00:00Z'
  isRefused = false
  hasBlockedLabel = false
  supportLabel = null
  statusNames = Object.keys(CATEGORIES)
  comments = []
  descriptionPage = ''
  attached = []
})

const PAGE = 2
type FakePage = {
  repository: FakeRepository & {
    viewerPermission: string
    issues: { nodes: unknown[]; pageInfo: { hasNextPage: boolean; endCursor: string } }
  }
}
const page = (repository: string, all: readonly unknown[], after: unknown): FakePage => {
  const start = Number(after ?? 0)
  const end = start + PAGE
  return {
    repository: {
      ...placeOf(repository),
      viewerPermission: permission,
      issues: {
        nodes: all.slice(start, end),
        pageInfo: { hasNextPage: end < all.length, endCursor: String(end) },
      },
    },
  }
}

const issuesIn = (repository: string): FakeIssue[] =>
  github.filter((one) => one.repository.nameWithOwner === repository)

const without = (
  places: readonly (Place | null)[],
  { number, repository }: Place,
): (Place | null)[] =>
  places.filter(
    (one) => one?.number !== number || one.repository.databaseId !== repository.databaseId,
  )

const answer = (name: string, variables: Record<string, unknown>): unknown => {
  const repository = `${String(variables.owner)}/${String(variables.name)}`
  if (gone.includes(repository)) {
    return { repository: null }
  }
  if (name === 'Projects') {
    const projects = issuesIn(repository).filter(({ labels }) =>
      labels.nodes.some((one) => /^project$/iu.test(one.name)),
    )
    const withIssues = projects.map((one) => ({
      ...one,
      subIssues: {
        nodes: github
          .filter(
            ({ parent }) =>
              parent?.number === one.number &&
              parent.repository.databaseId === one.repository.databaseId,
          )
          .map((sub) => ({ ...sub, blockedBy: undefined, relatesTo: undefined })),
      },
    }))
    return page(repository, withIssues, variables.after)
  }
  if (name === 'Related') {
    const ids = trusted<string[]>(variables.ids)
    if (ids.length > 100) {
      throw new Error('GitHub gives up to a hundred')
    }
    return { nodes: ids.map((id) => github.find((one) => one.id === id) ?? null) }
  }
  if (name === 'Support') {
    const { states, since = '' } = trusted<{ states: string[]; since?: string }>(variables)
    return page(
      repository,
      issuesIn(repository).filter(
        ({ labels, state, updatedAt }) =>
          labels.nodes.some((one) => /^support$/iu.test(one.name)) &&
          states.includes(state) &&
          updatedAt >= since,
      ),
      variables.after,
    )
  }
  if (name === 'Changed') {
    const since = String(variables.since)
    return page(
      repository,
      issuesIn(repository).filter(({ updatedAt }) => updatedAt >= since),
      variables.after,
    )
  }
  if (name === 'People') {
    const people = [
      { id: 'u1', login: 'ana', name: null },
      { id: 'u2', login: 'mina-p', name: 'Mina Park' },
    ]
    const nodes = people.filter(({ login }) => login.includes(String(variables.text)))
    return { repository: { assignableUsers: { nodes } } }
  }
  if (name === 'Login') {
    return {
      node:
        variables.id === 'u1' ? { login: 'ana', name: null } : { login: 'tom', name: 'Tom Reed' },
    }
  }
  if (name === 'Setup') {
    if (isRefused) {
      throw new Error('No answer')
    }
    return {
      repository: {
        id: `repository ${repository}`,
        project: { nodes: [{ id: 'project-label', name: 'project' }] },
        blocked: { nodes: hasBlockedLabel ? [{ id: 'blocked-label', name: 'blocked' }] : [] },
        // GitHub also gives those that have the text in them.
        support: {
          nodes: [
            { id: 'other-label', name: 'support-tools' },
            ...(supportLabel === null ? [] : [{ id: 'support-label', name: supportLabel }]),
          ],
        },
        planningStatuses: { nodes: statusNames.map((one) => statusCalled(one)) },
      },
    }
  }
  if (name === 'NewLabel') {
    hasBlockedLabel = true
    return { createLabel: { label: { id: 'new-label' } } }
  }
  if (name === 'Create') {
    const input = trusted<{
      title: string
      repositoryId: string
      parentIssueId?: string
      labelIds?: string[]
    }>(variables.input)
    const parent = github.find(({ id }) => id === input.parentIssueId)?.number
    const next = issue(github.length + 1, {
      title: input.title,
      repo: input.repositoryId.replace('repository ', ''),
      ...(parent !== undefined && { parent }),
      // Only the label of support has to be added first.
      ...(input.labelIds?.includes('new-label') === true && { labels: ['support'] }),
    })
    github.push(next)
    return { createIssue: { issue: next } }
  }
  if (name === 'Move' || name === 'Update') {
    const input = trusted<{ id: string; status?: string; statusId?: string }>(
      variables.input ?? variables,
    )
    const before = github.find(({ id }) => id === input.id)
    if (!before) {
      throw new Error('Unknown issue')
    }
    const status = input.status ?? input.statusId ?? before.status?.name ?? ''
    const isDone = status === 'Done'
    const after = {
      ...before,
      status: statusCalled(status),
      ...(name === 'Move' && {
        labels: { nodes: variables.isBlocked === true ? [{ name: 'blocked' }] : [] },
      }),
      updatedAt: time,
      state: isDone ? 'CLOSED' : 'OPEN',
      stateReason: isDone ? 'COMPLETED' : 'REOPENED',
      closedAt: isDone ? time : null,
    }
    github = github.map((one) => (one.id === after.id ? after : one))
    return { updateIssue: { issue: after } }
  }
  if (name === 'AddToProject' || name === 'TakeOut') {
    const before = github.find(({ id }) => id === variables.id)
    const parent = github.find(({ id }) => id === variables.projectId)
    if (!before || !parent) {
      throw new Error('Unknown issue')
    }
    const isOut = name === 'TakeOut'
    if (isOut && before.parent?.number !== parent.number) {
      throw new Error('It is not a sub-issue of that one')
    }
    // GitHub does not count another parent as a change, so `updatedAt` stays.
    const after = {
      ...before,
      parent: isOut ? null : { number: parent.number, repository: parent.repository },
      ...(isOut && { labels: { nodes: [...before.labels.nodes, { name: 'support' }] } }),
    }
    github = github.map((one) => (one.id === after.id ? after : one))
    return { changed: { subIssue: after } }
  }
  if (name === 'Cancel') {
    const before = github.find(({ id }) => id === variables.id)
    if (!before) {
      throw new Error('Unknown issue')
    }
    const after = {
      ...before,
      status: { id: 'Not planned', name: 'Not planned', category: { name: 'Not planned' } },
      updatedAt: time,
      state: 'CLOSED',
      stateReason: 'NOT_PLANNED',
      closedAt: time,
    }
    github = github.map((one) => (one.id === after.id ? after : one))
    return { closeIssue: { issue: after } }
  }
  if (name === 'Block' || name === 'Unblock') {
    const before = github.find(({ id }) => id === variables.id)
    const by = github.find(({ id }) => id === variables.by)
    if (!before || !by) {
      throw new Error('Unknown issue')
    }
    const others = without(before.blockedBy.nodes, by)
    if (name === 'Block' && others.length < before.blockedBy.nodes.length) {
      throw new Error('Target issue has already been taken')
    }
    // GitHub does not count it as a change, so `updatedAt` stays.
    const nodes = name === 'Block' ? [...others, by] : others
    const after = { ...before, blockedBy: { nodes } }
    github = github.map((one) => (one.id === after.id ? after : one))
    return { changed: { issue: after } }
  }
  if (name === 'Relate' || name === 'Unrelate') {
    const pair = [variables.id, variables.to].map((id) => github.find((one) => one.id === id))
    const [first, second] = pair
    if (!first || !second) {
      throw new Error('Unknown issue')
    }
    const changed = (one: FakeIssue, other: FakeIssue): FakeIssue => {
      const others = without(one.relatesTo.nodes, other)
      return { ...one, relatesTo: { nodes: name === 'Relate' ? [...others, other] : others } }
    }
    const [one, other] = [changed(first, second), changed(second, first)]
    github = github.map((each) => (each.id === one.id ? one : each.id === other.id ? other : each))
    return { changed: { issue: one, relatedIssue: other } }
  }
  if (name === 'Delete') {
    github = github.filter(({ id }) => id !== variables.id)
    return { deleteIssue: { clientMutationId: null } }
  }
  if (name === 'Comments') {
    // Pages from the end, and never more than a hundred, as GitHub does.
    const count = Number(variables.count)
    if (count < 1 || count > 100) {
      throw new Error('GitHub gives up to a hundred')
    }
    const end = variables.before === null ? comments.length : Number(variables.before)
    const start = Math.max(end - count, 0)
    const latest = {
      totalCount: comments.length,
      pageInfo: { hasPreviousPage: start > 0, startCursor: String(start) },
      nodes: comments.slice(start, end),
    }
    return { repository: { issue: { bodyHTML: descriptionPage, comments: latest } } }
  }
  if (name === 'AddComment' || name === 'EditComment') {
    return {}
  }
  throw new Error(`Unknown question ${name}`)
}

const send: Send = async <Answer>(query: string, variables: Record<string, unknown>) => {
  const name = /^(?:query|mutation) (\w+)/u.exec(query)?.[1] ?? ''
  asked.push({ name, variables })
  return trusted<Answer>(answer(name, variables))
}

const start = (): Tracker =>
  createGithubTracker({
    send,
    attach: async (...args) => {
      attached.push(args)
    },
    repos: { load: async () => repos },
    history: {
      load: async () => history,
      save: async (next) => {
        history = next
      },
    },
    dates: {
      load: async () => dates,
      save: async (next) => {
        dates = next
      },
    },
    now: () => new Date(time),
  })
/** What someone reads when a change is not saved. */
const causeOf = async (change: () => Promise<void>): Promise<unknown> => {
  const failure = await noThrow(change)
  return isNormalizedError(failure) ? failure.cause : undefined
}
/** Without those that always come with the projects. */
const names = (): string[] =>
  asked.map(({ name }) => name).filter((name) => name !== 'Related' && name !== 'Support')

it('reads every page of projects, with their issues', async () => {
  github = [
    project(1, { assignee: 'ana' }),
    project(2),
    project(3),
    issue(4, { parent: 3 }),
    issue(5, { parent: 3, stateReason: 'NOT_PLANNED', closedAt: '2026-03-04T12:00:00Z' }),
    issue(6),
  ]
  const { projects, issues, people } = await start().load()
  expect(projects.map(({ id, key }) => [id, key])).toStrictEqual([
    ['10-1', '#1'],
    ['10-2', '#2'],
    ['10-3', '#3'],
  ])
  expect(issues.map(({ key, projectId }) => [key, projectId])).toStrictEqual([['#4', '10-3']])
  expect(people).toStrictEqual([{ id: 'u1', name: 'ana', handle: 'ana' }])
})

it('knows each of the five statuses', async () => {
  github = [
    project(1),
    issue(2, { parent: 1 }),
    issue(3, { parent: 1, status: 'In progress' }),
    issue(4, { parent: 1, status: 'In progress', labels: ['blocked'] }),
    issue(5, { parent: 1, status: 'In review' }),
    issue(6, { parent: 1, status: 'Done', closedAt: '2026-03-05T12:00:00Z' }),
  ]
  const { issues } = await start().load()
  expect(issues.map((one) => currentStatus(one))).toStrictEqual([
    'todo',
    'in-progress',
    'blocked',
    'in-review',
    'done',
  ])
  expect(issues.at(-1)?.statusChanges).toStrictEqual([{ on: '2026-03-05', to: 'done' }])
})

it('keeps the status changes that GitHub does not tell about', async () => {
  time = '2026-03-02T12:00:00Z'
  github = [project(1), issue(2, { parent: 1 })]
  const tracker = start()
  await tracker.load()
  expect(history).toStrictEqual({})

  github = [
    project(1),
    issue(2, { parent: 1, status: 'In progress', updatedAt: '2026-03-06T12:00:00Z' }),
  ]
  await tracker.load()
  // Another change to the issue is not another change of status.
  github = [
    project(1),
    issue(2, { parent: 1, status: 'In progress', updatedAt: '2026-03-07T12:00:00Z' }),
  ]
  await tracker.load()
  github = [
    project(1),
    issue(2, { parent: 1, status: 'In review', updatedAt: '2026-03-08T12:00:00Z' }),
  ]
  // Also after the tool was closed.
  const { issues } = await start().load()
  expect(issues[0]?.statusChanges).toStrictEqual([
    { on: '2026-03-06', to: 'in-progress' },
    { on: '2026-03-08', to: 'in-review' },
  ])
})

it('does not write an older status over what another window has seen', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  const tracker = start()
  await tracker.load()
  const seen = [{ at: '2026-03-09T12:00:00Z', to: 'in-progress' as const }]
  history = { '10-2': seen }
  await tracker.updateProject('10-1', { startOn: '2026-03-01' })
  await tracker.load()
  expect(history).toStrictEqual({ '10-2': seen })
})

it('asks only for what changed, and for everything now and then', async () => {
  time = '2026-03-02T12:00:00Z'
  github = [project(1), issue(2, { parent: 1, updatedAt: '2026-03-03T12:00:00Z' })]
  const tracker = start()
  await tracker.load()
  await tracker.load()
  expect(names()).toStrictEqual(['Projects', 'Changed'])
  expect(asked.at(-1)?.variables.since).toBe('2026-03-03T12:00:00Z')

  // A new project can have issues that did not change.
  github.push(project(3, { updatedAt: '2026-03-04T12:00:00Z' }), issue(4, { parent: 3 }))
  expect((await tracker.load()).issues.map(({ key }) => key)).toStrictEqual(['#2', '#4'])

  // So can an issue that becomes a project.
  github.push(issue(6, { parent: 2 }))
  github = github.map((one) =>
    one.number === 2 ? project(2, { parent: 1, updatedAt: '2026-03-04T13:00:00Z' }) : one,
  )
  expect((await tracker.load()).issues.map(({ key }) => key)).toStrictEqual(['#6', '#4'])
  github = github
    .filter(({ number }) => number !== 6)
    .map((one) =>
      one.number === 2 ? issue(2, { parent: 1, updatedAt: '2026-03-04T14:00:00Z' }) : one,
    )
  await tracker.load()

  // It is no longer in the project.
  github = github.map((one) =>
    one.number === 2 ? { ...one, parent: null, updatedAt: '2026-03-05T12:00:00Z' } : one,
  )
  expect((await tracker.load()).issues.map(({ key }) => key)).toStrictEqual(['#4'])

  // Most of what changes in a repository can be outside its projects.
  github.push(issue(5, { updatedAt: '2026-03-09T12:00:00Z' }))
  await tracker.load()
  asked = []
  time = '2026-03-10T12:11:00Z'
  await tracker.load()
  expect(names()).toStrictEqual(['Projects'])
  await tracker.load()
  // Older changes were in what it has just read, so a busy repository is not read twice.
  expect(asked.at(-1)?.variables.since).toBe('2026-03-10T12:01:00.000Z')
})

it('does not miss what someone changed right before a change made here', async () => {
  github = [project(1), issue(2, { parent: 1 }), issue(3, { parent: 1 })]
  const tracker = start()
  await tracker.load()
  github = github.map((one) =>
    one.number === 2
      ? { ...one, status: statusCalled('In progress'), updatedAt: '2026-03-10T11:59:00Z' }
      : one,
  )
  await tracker.moveIssue('10-3', 'in-review')
  await tracker.load()
  const { issues } = await tracker.load()
  expect(issues.map((one) => currentStatus(one))).toStrictEqual(['in-progress', 'in-review'])
})

it('knows its labels in any case', async () => {
  github = [project(1, { labels: ['Project'] }), issue(2, { parent: 1, labels: ['Blocked'] })]
  const { projects, issues } = await start().load()
  expect(projects).toHaveLength(1)
  expect(issues.map((one) => currentStatus(one))).toStrictEqual(['blocked'])
})

it('leaves an issue to do that waits before anyone started it', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  const tracker = start()
  await tracker.load()
  await tracker.moveIssue('10-2', 'blocked')
  expect(asked.at(-1)?.variables).toMatchObject({ status: 'Todo', isBlocked: true })
})

it('closes the issue of a finished project, and opens it again', async () => {
  github = [project(1, { status: 'In progress' })]
  const tracker = start()
  const finishedOn = async (): Promise<string | null | undefined> =>
    (await tracker.load()).projects[0]?.finishedOn
  expect(await finishedOn()).toBeNull()
  await tracker.updateProject('10-1', { finishedOn: '2026-03-10' })
  expect(asked.at(-1)?.variables.input).toStrictEqual({ id: 'id-ana/shop-1', statusId: 'Done' })
  expect(await finishedOn()).toBe('2026-03-10')
  // Someone can correct the day, and that is only known here.
  asked = []
  await tracker.updateProject('10-1', { finishedOn: '2026-03-08' })
  expect(await finishedOn()).toBe('2026-03-08')
  expect(asked).toStrictEqual([])
  await tracker.updateProject('10-1', { finishedOn: null })
  expect(await finishedOn()).toBeNull()
  await tracker.updateProject('10-1', { finishedOn: '2026-03-10' })
  expect(await finishedOn()).toBe('2026-03-10')
})

it('blocks an issue with a label, and takes it away again', async () => {
  github = [project(1), issue(2, { parent: 1, status: 'In review' })]
  const tracker = start()
  await tracker.load()
  asked = []
  await tracker.moveIssue('10-2', 'blocked')
  expect(asked.at(-1)?.variables).toMatchObject({ labels: ['new-label'], isBlocked: true })
  // The answer of the change is enough. It does not ask again.
  const blocked = await tracker.load()
  expect(blocked.issues.map((one) => currentStatus(one))).toStrictEqual(['blocked'])
  expect(names()).toStrictEqual(['Setup', 'NewLabel', 'Move'])
  await tracker.moveIssue('10-2', 'done')
  expect(asked.at(-1)?.variables).toMatchObject({
    status: 'Done',
    wasBlocked: true,
    labels: ['blocked-label'],
  })
  // It creates the label once.
  expect(names().filter((name) => name === 'NewLabel')).toHaveLength(1)
  const { issues } = await tracker.load()
  expect(issues[0]?.statusChanges.map(({ to }) => to)).toStrictEqual([
    'in-review',
    'blocked',
    'done',
  ])
})

it('adds an issue to its project', async () => {
  github = [project(1)]
  const tracker = start()
  await tracker.load()
  const added = await tracker.createIssue('10-1', {
    title: 'Write the guide',
    assigneeId: 'u1',
    sourceId: '10',
  })
  expect(added).toMatchObject({
    id: '10-2',
    key: '#2',
    projectId: '10-1',
    title: 'Write the guide',
  })
  expect(asked.at(-1)?.variables.input).toMatchObject({
    parentIssueId: 'id-ana/shop-1',
    assigneeIds: ['u1'],
    statusId: 'Todo',
  })
  expect((await tracker.load()).issues).toHaveLength(1)
})

it('reads the support issues that belong to no project', async () => {
  time = '2026-03-30T12:00:00Z'
  const labels = ['Support']
  github = [
    project(1),
    issue(2, { labels }),
    issue(3, { labels, parent: 1 }),
    issue(4),
    issue(5, { labels, closedAt: '2026-03-28T12:00:00Z', updatedAt: '2026-03-28T12:00:00Z' }),
    issue(6, { labels, closedAt: '2026-03-02T12:00:00Z' }),
    issue(7, { labels, parent: 4 }),
    issue(8, { labels, repo: API }),
    issue(9, { labels, parent: 10 }),
    project(10, { closedAt: '2026-03-28T12:00:00Z', stateReason: 'NOT_PLANNED' }),
    // Its project is in a repository that nobody chose.
    issue(11, { labels, parent: 3, parentRepo: API, parentLabels: ['project'] }),
  ]
  const tracker = start()
  const placed = async (): Promise<Record<string, string | null>> =>
    Object.fromEntries((await tracker.load()).issues.map(({ id, projectId }) => [id, projectId]))
  expect(await placed()).toStrictEqual({ '10-2': null, '10-3': '10-1', '10-5': null, '10-7': null })
  // Someone adds the label in GitHub, and takes another one away.
  time = '2026-03-30T12:01:00Z'
  github = github.map((one) =>
    one.number === 4 || one.number === 2
      ? {
          ...one,
          updatedAt: time,
          labels: { nodes: one.number === 4 ? [{ name: 'support' }] : [] },
        }
      : one,
  )
  expect(await placed()).toStrictEqual({ '10-3': '10-1', '10-4': null, '10-5': null, '10-7': null })
})

it('uses the label of support that is there, also with a capital', async () => {
  supportLabel = 'Support'
  github = [project(1)]
  const tracker = start()
  await tracker.load()
  await tracker.createIssue(null, { title: 'Help', assigneeId: null, sourceId: '10' })
  expect(names()).not.toContain('NewLabel')
  expect(asked.at(-1)?.variables.input).toMatchObject({ labelIds: ['support-label'] })
})

it('adds a support issue, gives it to a project, and takes it back', async () => {
  github = [project(1), project(2)]
  const tracker = start()
  await tracker.load()
  const added = await tracker.createIssue(null, { title: 'Help', assigneeId: null, sourceId: '10' })
  expect(added).toMatchObject({ id: '10-3', projectId: null })
  expect(asked.find(({ name }) => name === 'NewLabel')?.variables.input).toMatchObject({
    name: 'support',
  })
  const placeNow = async (): Promise<string | null | undefined> =>
    (await tracker.load()).issues[0]?.projectId
  expect(await placeNow()).toBeNull()
  await tracker.setProject('10-3', '10-1')
  expect(await placeNow()).toBe('10-1')
  await tracker.setProject('10-3', '10-2')
  expect(await placeNow()).toBe('10-2')
  await tracker.setProject('10-3', null)
  expect(await placeNow()).toBeNull()
  // It is there already, so GitHub is not asked.
  await tracker.setProject('10-3', null)
  expect(names().filter((name) => name === 'TakeOut')).toHaveLength(1)
})

it('reads everything again after GitHub refused to take an issue out of a project', async () => {
  github = [project(1), project(2), issue(3, { parent: 1, labels: ['support'] })]
  const tracker = start()
  await tracker.load()
  // Someone moves it in GitHub, which does not count as a change.
  const parent = github[1]
  github = github.map((one) => (parent && one.number === 3 ? { ...one, parent } : one))
  await expect(tracker.setProject('10-3', null)).rejects.toThrow('not a sub-issue')
  expect((await tracker.load()).issues[0]?.projectId).toBe('10-2')
  await tracker.setProject('10-3', null)
  expect((await tracker.load()).issues[0]?.projectId).toBeNull()
})

it('starts a project on the day someone chose, or on the day it started in GitHub', async () => {
  time = '2026-03-02T12:00:00Z'
  github = [project(1), project(2, { status: 'In progress' }), project(3)]
  const tracker = start()
  const startsOf = async (): Promise<(string | null)[]> =>
    (await tracker.load()).projects.map(({ startOn }) => startOn)
  expect(await startsOf()).toStrictEqual([null, '2026-03-02', null])
  await tracker.updateProject('10-1', { startOn: '2026-04-01' })
  await tracker.updateProject('10-2', { dueOn: '2026-05-01' })
  expect(await startsOf()).toStrictEqual(['2026-04-01', '2026-03-02', null])
  await tracker.updateProject('10-2', { startOn: null })
  expect(await startsOf()).toStrictEqual(['2026-04-01', null, null])
  expect(dates['10-2']).toStrictEqual({ dueOn: '2026-05-01', startOn: null })

  // Without a start of its own again, it starts when GitHub says so.
  await tracker.updateProject('10-1', { startOn: null })
  github = github.map((one) =>
    one.number === 1
      ? { ...one, status: statusCalled('In progress'), updatedAt: '2026-03-09T12:00:00Z' }
      : one,
  )
  await tracker.load()
  expect(await startsOf()).toStrictEqual(['2026-03-09', null, null])
})

it('goes back to the status that an issue had, of the several for one here', async () => {
  github = [
    project(1, { status: 'Backlog' }),
    issue(2, { parent: 1, status: 'Backlog' }),
    issue(3, { parent: 1, status: 'QA' }),
  ]
  const tracker = start()
  await tracker.load()
  const savedStatuses = (): (string | undefined)[] => github.map(({ status }) => status?.name)
  await tracker.moveIssue('10-2', 'in-progress')
  await tracker.moveIssue('10-3', 'done')
  await tracker.updateProject('10-1', { finishedOn: '2026-03-10' })
  expect(savedStatuses()).toStrictEqual(['Done', 'In progress', 'Done'])
  await tracker.moveIssue('10-2', 'todo')
  await tracker.moveIssue('10-3', 'in-progress')
  await tracker.updateProject('10-1', { finishedOn: null })
  expect(savedStatuses()).toStrictEqual(['Backlog', 'Backlog', 'QA'])

  // Being blocked is a label, so the status stays, also after an undo of Done.
  await tracker.moveIssue('10-3', 'blocked')
  expect(savedStatuses()[2]).toBe('QA')
  await tracker.moveIssue('10-3', 'done')
  await tracker.moveIssue('10-3', 'blocked')
  expect(savedStatuses()[2]).toBe('QA')
})

it('tells issues with the same number in two repositories apart', async () => {
  time = '2026-03-02T12:00:00Z'
  github = [
    project(1),
    issue(2, { parent: 1, title: 'In the shop' }),
    issue(2, { parent: 1, repo: API, title: 'In the API' }),
    // Its parent is #1 of the other repository, which is no project.
    issue(3, { repo: API, parent: 1, parentRepo: API }),
  ]
  const tracker = start()
  const { projects, issues } = await tracker.load()
  // The API is not chosen, but the project has an issue there.
  expect(projects.map(({ key, sourceId }) => [key, sourceId])).toStrictEqual([['shop#1', '10']])
  expect(issues.map(({ id, key, projectId }) => [id, key, projectId])).toStrictEqual([
    ['10-2', 'shop#2', '10-1'],
    ['20-2', 'api#2', '10-1'],
  ])

  asked = []
  github = github.map((one) =>
    one.title === 'In the API'
      ? { ...one, status: statusCalled('In progress'), updatedAt: '2026-03-06T12:00:00Z' }
      : one,
  )
  expect((await tracker.load()).issues.map((one) => currentStatus(one))).toStrictEqual([
    'todo',
    'in-progress',
  ])
  expect(asked.map(({ variables }) => variables.name)).toStrictEqual(['shop', 'api'])
  expect(Object.keys(history)).toStrictEqual(['20-2'])
  await tracker.moveIssue('20-2', 'done')
  expect(asked.at(-1)?.variables.id).toBe('id-ana/api-2')
})

it('reads the projects of every repository that someone chose', async () => {
  github = [project(1), project(1, { repo: API, title: 'In the API' })]
  const tracker = start()
  expect((await tracker.load()).projects.map(({ id }) => id)).toStrictEqual(['10-1'])
  repos = [SHOP_REPO, API_REPO]
  const { projects, sources } = await tracker.load()
  expect(projects.map(({ id, key }) => [id, key])).toStrictEqual([
    ['10-1', 'shop#1'],
    ['20-1', 'api#1'],
  ])
  expect(sources.map(({ name, isLost }) => [name, isLost])).toStrictEqual([
    ['ana/shop', false],
    ['ana/api', false],
  ])
  repos = [API_REPO]
  expect((await tracker.load()).projects.map(({ id }) => id)).toStrictEqual(['20-1'])
})

it('has the latest project last, whichever repository it is in', async () => {
  repos = [API_REPO, SHOP_REPO]
  github = [project(1, { repo: API, createdAt: '2026-03-02T12:00:00Z' }), project(2)]
  expect((await start().load()).projects.map(({ id }) => id)).toStrictEqual(['10-2', '20-1'])
})

it('uses the whole name when two repositories share the last part', async () => {
  github = [project(1), project(1, { repo: 'tom/shop' })]
  repos = [SHOP_REPO, { id: '30', name: 'tom/shop' }]
  expect((await start().load()).projects.map(({ key }) => key)).toStrictEqual([
    'ana/shop#1',
    'tom/shop#1',
  ])
})

it('goes on without a repository that is gone, and says which', async () => {
  github = [project(1), project(1, { repo: API })]
  repos = [SHOP_REPO, API_REPO]
  const tracker = start()
  expect((await tracker.load()).projects).toHaveLength(2)
  gone = [API]
  const { projects, sources } = await tracker.load()
  expect(projects.map(({ id }) => id)).toStrictEqual(['10-1'])
  expect(sources.map(({ isLost }) => isLost)).toStrictEqual([false, true])
  // The others still work.
  await tracker.findPeople('mina')
  expect(asked.at(-1)?.variables.name).toBe('shop')
})

it('does not take another repository for the one that had its name before', async () => {
  github = [project(1)]
  repos = [{ id: '99', name: SHOP }]
  const { projects, sources } = await start().load()
  expect(projects).toStrictEqual([])
  expect(sources.map(({ isLost }) => isLost)).toStrictEqual([true])
})

it('sees the first project in a repository that was empty', async () => {
  const tracker = start()
  expect((await tracker.load()).projects).toStrictEqual([])
  github = [project(1, { updatedAt: '2026-03-10T11:58:00Z' })]
  expect((await tracker.load()).projects).toHaveLength(1)
})

it('adds an issue in another repository than its project', async () => {
  github = [project(1)]
  repos = [SHOP_REPO, API_REPO]
  const tracker = start()
  await tracker.load()
  const fields = { title: 'Add the endpoint', assigneeId: null, sourceId: '20' }
  expect(await tracker.createIssue('10-1', fields)).toMatchObject({
    id: '20-2',
    key: 'api#2',
    projectId: '10-1',
  })
  expect(asked.at(-1)?.variables.input).toMatchObject({
    repositoryId: 'repository ana/api',
    parentIssueId: 'id-ana/shop-1',
  })
})

it('refuses to give work to someone who has no access, and says where to give it', async () => {
  github = [project(1), issue(2, { parent: 1, assignee: 'ana' })]
  const tracker = start()
  await tracker.load()
  asked = []
  const refusal = await causeOf(async () => tracker.updateIssue('10-2', { assigneeId: 'u3' }))
  // GitHub would take away the person who has it, and say nothing.
  expect(names()).toStrictEqual(['Login', 'People'])
  expect(refusal).toBeInstanceOf(Refusal)
  expect(refusal).toMatchObject({
    message: 'Tom Reed has no access to ana/shop, so they cannot get work there.',
    link: { href: 'https://github.com/ana/shop/settings/access' },
  })
  // Only an admin can give access.
  permission = 'WRITE'
  repos = [SHOP_REPO, API_REPO]
  await tracker.load()
  await expect(tracker.updateIssue('10-2', { assigneeId: 'u3' })).rejects.toHaveProperty(
    'link',
    undefined,
  )
  // Who was just found has access.
  await tracker.findPeople('mina')
  asked = []
  await tracker.updateIssue('10-2', { assigneeId: 'u2' })
  expect(names()).toStrictEqual(['Update'])
})

it('saves what someone changes in an issue, and only that', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  const tracker = start()
  await tracker.load()
  await tracker.updateIssue('10-2', { assigneeId: 'u1' })
  expect(asked.at(-1)?.variables.input).toStrictEqual({ id: 'id-ana/shop-2', assigneeIds: ['u1'] })
  await tracker.updateIssue('10-2', { assigneeId: null })
  expect(asked.at(-1)?.variables.input).toStrictEqual({ id: 'id-ana/shop-2', assigneeIds: [] })
  await tracker.updateIssue('10-2', { title: 'New title', description: 'Why' })
  expect(asked.at(-1)?.variables.input).toStrictEqual({
    id: 'id-ana/shop-2',
    title: 'New title',
    body: 'Why',
  })
})

it('adds a project with its label, its owner, and its dates', async () => {
  const tracker = start()
  await tracker.load()
  const days = { startOn: '2026-04-01', dueOn: null, finishedOn: null }
  const added = await tracker.createProject('10', {
    title: 'Faster checkout',
    ownerId: 'u1',
    ...days,
  })
  expect(added).toMatchObject({ id: '10-1', sourceId: '10', title: 'Faster checkout', ...days })
  expect(asked.at(-1)?.variables.input).toMatchObject({
    title: 'Faster checkout',
    labelIds: ['project-label'],
    assigneeIds: ['u1'],
  })
  expect(dates['10-1']).toStrictEqual({ startOn: '2026-04-01', dueOn: null })
})

it('asks again for the statuses when the first time failed', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  isRefused = true
  const tracker = start()
  await tracker.load()
  await expect(tracker.moveIssue('10-2', 'done')).rejects.toThrow('No answer')
  isRefused = false
  await tracker.moveIssue('10-2', 'done')
  expect((await tracker.load()).issues.map((one) => currentStatus(one))).toStrictEqual(['done'])
})

it('counts from the last start of a project that went back to do', async () => {
  const at = (day: number): string => `2026-03-0${day}T12:00:00Z`
  history = {
    '10-1': [
      { at: at(1), to: 'todo' },
      { at: at(2), to: 'in-progress' },
      { at: at(3), to: 'todo' },
      { at: at(5), to: 'in-progress' },
    ],
  }
  github = [project(1, { status: 'In progress', updatedAt: at(5) })]
  const { projects } = await start().load()
  expect(projects[0]?.startOn).toBe('2026-03-05')
})

it('lets someone who only commented on an issue have that one, and no other', async () => {
  const outsider = { assignee: 'tom', assigneeId: 'u3' }
  github = [project(1), issue(2, { parent: 1, ...outsider }), issue(3, { parent: 1 })]
  const tracker = start()
  await tracker.load()
  await tracker.updateIssue('10-2', { assigneeId: null })
  await tracker.updateIssue('10-2', { assigneeId: 'u3' })
  await expect(tracker.updateIssue('10-3', { assigneeId: 'u3' })).rejects.toThrow('no access')
})

it('finds people in every repository, each of them once', async () => {
  repos = [SHOP_REPO, API_REPO]
  const tracker = start()
  await tracker.load()
  asked = []
  expect(await tracker.findPeople('mina')).toStrictEqual([
    { id: 'u2', name: 'Mina Park', handle: 'mina-p' },
  ])
  expect(asked).toStrictEqual([
    { name: 'People', variables: { owner: 'ana', name: 'shop', text: 'mina' } },
    { name: 'People', variables: { owner: 'ana', name: 'api', text: 'mina' } },
  ])
})

it('says which status a repository does not have, and looks again the next time', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  statusNames = statusNames.filter((name) => name !== 'In review')
  const tracker = start()
  await tracker.load()
  const move = async (): Promise<void> => tracker.moveIssue('10-2', 'in-review')
  const refusal = await causeOf(move)
  expect(refusal).toBeInstanceOf(Refusal)
  expect(refusal).toHaveProperty('message', 'ana/shop has no status in GitHub for “In review”.')
  expect(names()).not.toContain('Move')
  statusNames = Object.keys(CATEGORIES)
  await move()
  expect(names()).toContain('Move')
})

it('takes an issue without a status as to do', async () => {
  github = [project(1), { ...issue(2, { parent: 1 }), status: null }]
  const tracker = start()
  const { issues } = await tracker.load()
  expect(issues.map((one) => currentStatus(one))).toStrictEqual(['todo'])
  await tracker.moveIssue('10-2', 'blocked')
  expect(asked.at(-1)?.variables).toMatchObject({ isBlocked: true, status: 'In progress' })
})

const comment = (
  id: string,
  body: string,
  fields: Record<string, unknown> = {},
): Record<string, unknown> => ({
  id,
  body,
  bodyHTML: `<p>${body}</p>`,
  createdAt: '2026-03-09T12:00:00Z',
  viewerDidAuthor: false,
  viewerCanUpdate: false,
  author: { login: 'ana', name: 'Ana Souza' },
  ...fields,
})

it('says who wrote a comment, and which ones someone can change', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  comments = [
    comment('c1', 'One', { viewerCanUpdate: true }),
    comment('c2', 'Two', {
      viewerDidAuthor: true,
      viewerCanUpdate: true,
      author: { login: 'bot' },
    }),
    comment('c3', 'Three', { author: null }),
  ]
  const tracker = start()
  const id = (await tracker.load()).issues[0]?.id ?? ''
  const { comments: found } = await tracker.loadDetails(id, 100)
  expect(found.map(({ author, isMine, canCheck }) => [author, isMine, canCheck])).toStrictEqual([
    ['Ana Souza', false, true],
    ['bot', true, true],
    ['ghost', false, false],
  ])
  expect(found[0]?.at).toBe('2026-03-09T12:00:00Z')
  // Only a person has a page to look at.
  expect(found.map(({ authorHandle }) => authorHandle)).toStrictEqual(['ana', null, null])
  expect(tracker.profileOf('ana')).toStrictEqual({
    url: 'https://github.com/ana',
    imageUrl: 'https://github.com/ana.png?size=96',
  })
  await tracker.updateComment(id, 'c2', 'Two again')
  expect(asked.at(-1)).toStrictEqual({
    name: 'EditComment',
    variables: { input: { id: 'c2', body: 'Two again' } },
  })
})

it.each([
  'user-attachments/assets',
  // From before 2024.
  'nbtest/my.app-1/assets/1234567',
])('finds the address that shows a private image of %s', async (folder) => {
  const id = '0a1b2c3d-1111-2222-3333-444455556666'
  const address = `https://github.com/${folder}/${id}`
  const url = `https://private-user-images.githubusercontent.com/1/9-${id}.png?jwt=a&b=c`
  const html = `<p><a href="x"><img alt="Screen" src="${url.replace('&', '&amp;')}" width="9"></a></p>`
  github = [project(1), issue(2, { parent: 1 })]
  comments = [
    comment('c1', `![Screen](${address})`, { bodyHTML: html }),
    comment('c2', '![Other](https://example.com/a.png)'),
  ]
  const tracker = start()
  const { issues } = await tracker.load()
  const { imageUrls } = await tracker.loadDetails(issues[0]?.id ?? '', 100)
  expect(imageUrls).toStrictEqual({ [address]: url })
})

it.each([
  [5, 5, 245],
  [120, 120, 130],
  [300, 250, 0],
])('gives the newest %i comments, in order', async (count, given, older) => {
  github = [project(1), issue(2, { parent: 1 })]
  comments = Array.from({ length: 250 }, (_, index) => comment(`c${index + 1}`, String(index + 1)))
  const tracker = start()
  const { issues } = await tracker.load()
  const details = await tracker.loadDetails(issues[0]?.id ?? '', count)
  expect(details.older).toBe(older)
  expect(details.comments.map(({ text }) => Number(text))).toStrictEqual(
    Array.from({ length: given }, (_, index) => 250 - given + 1 + index),
  )
})

it('knows who is tagged from the page that GitHub makes', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  const html =
    '<p><a class="user-mention notranslate" href="https://github.com/ana">@Ana</a> <a href="x">@b</a></p>'
  comments = [comment('c1', '@Ana @types/node', { bodyHTML: html })]
  descriptionPage = html.replace('@Ana', '@marc-t')
  const tracker = start()
  const { issues } = await tracker.load()
  expect((await tracker.loadDetails(issues[0]?.id ?? '', 100)).tagged).toStrictEqual([
    'marc-t',
    'Ana',
  ])
})

it('names new images as files for the gh program, and reads GitHub again', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  const tracker = start()
  const id = (await tracker.load()).issues[0]?.id ?? ''
  const images = [
    { address: 'blob:a', file: new File(['a'], 'a.png', { type: 'image/png' }) },
    { address: 'blob:b', file: new File(['b'], 'b.svg', { type: 'image/svg+xml' }) },
  ]
  await tracker.addComment(id, '![a](blob:a) and ![b](blob:b)', images)
  expect(attached[0]?.[0]).toMatchObject({
    part: 'comment',
    text: '![a](./image-1.png) and ![b](./image-2.svg)',
  })
  expect(attached[0]?.[1].map(({ name }) => name)).toStrictEqual(['image-1.png', 'image-2.svg'])

  const count = asked.length
  await tracker.updateIssue(id, { description: '![a](blob:a)' }, images.slice(0, 1))
  expect(attached[1]?.[0]).toMatchObject({ part: 'description', text: '![a](./image-1.png)' })
  // The description goes with the image, and not also without it.
  expect(asked).toHaveLength(count)
  await tracker.load()
  expect(asked.length).toBeGreaterThan(count)
})

it('refuses an image that is too large for GitHub, before it sends anything', async () => {
  github = [project(1), issue(2, { parent: 1 })]
  const tracker = start()
  const { issues } = await tracker.load()
  const file = new File([new Uint8Array(11 * 1024 * 1024)], 'huge.png', { type: 'image/png' })
  await expect(
    tracker.addComment(issues[0]?.id ?? '', '![a](blob:a)', [{ address: 'blob:a', file }]),
  ).rejects.toThrow('“huge.png” is larger than the 10 MB that GitHub takes.')
  expect(attached).toStrictEqual([])
})

it('cancels a project or an issue, and restores it with the status it had', async () => {
  github = [
    project(1, { status: 'Backlog' }),
    issue(2, { parent: 1, status: 'QA' }),
    issue(3, { parent: 1 }),
  ]
  const tracker = start()
  const before = await tracker.load()
  await tracker.cancel('10-2')
  expect((await tracker.load()).issues.map(({ id }) => id)).toStrictEqual(['10-3'])
  await tracker.restore('10-2')
  expect(await tracker.load()).toStrictEqual(before)
  expect(github[1]?.status?.name).toBe('QA')
  await tracker.cancel('10-1')
  expect(await tracker.load()).toMatchObject({ projects: [], issues: [] })
  await tracker.restore('10-1')
  expect(await tracker.load()).toStrictEqual(before)
  expect(github[0]?.status?.name).toBe('Backlog')
  // It never counted as done.
  expect(history['10-2']?.map(({ to }) => to)).toStrictEqual(['in-progress'])
})

it('deletes an issue', async () => {
  github = [project(1), issue(2, { parent: 1 }), issue(3, { parent: 1 })]
  const tracker = start()
  expect((await tracker.load()).issues[0]?.canDelete).toBe(true)
  await tracker.remove('10-2')
  expect((await tracker.load()).issues.map(({ id }) => id)).toStrictEqual(['10-3'])
  expect(github.map(({ number }) => number)).toStrictEqual([1, 3])
})

it('saves the description of a project, also with new images', async () => {
  github = [project(1)]
  const tracker = start()
  await tracker.load()
  await tracker.updateProject('10-1', { description: 'Why' })
  expect(asked.at(-1)).toStrictEqual({
    name: 'Update',
    variables: { input: { id: `id-${SHOP}-1`, body: 'Why' } },
  })
  const file = new File(['a'], 'a.png', { type: 'image/png' })
  await tracker.updateProject('10-1', { description: '![a](blob:a)' }, [
    { address: 'blob:a', file },
  ])
  expect(attached.at(-1)?.[0]).toStrictEqual({
    repo: SHOP,
    number: 1,
    part: 'description',
    text: '![a](./image-1.png)',
  })
})

it('blocks a project by another one, also in another repository, and takes it back', async () => {
  repos = [SHOP_REPO, API_REPO]
  github = [project(1), project(2, { repo: API })]
  const tracker = start()
  await tracker.load()
  const blocked = async (): Promise<string[][]> =>
    (await tracker.load()).projects.map((one) => one.blockedByIds)
  await tracker.setBlockedBy('10-1', '20-2', true)
  expect(await blocked()).toStrictEqual([['20-2'], []])
  // GitHub refuses the same one twice, so it is not asked.
  await tracker.setBlockedBy('10-1', '20-2', true)
  await tracker.setBlockedBy('10-1', '20-2', false)
  expect(await blocked()).toStrictEqual([[], []])
  await tracker.setBlockedBy('10-1', '20-2', false)
  expect(names().filter((name) => name.endsWith('lock'))).toStrictEqual(['Block', 'Unblock'])
})

it('knows what blocks an issue, and a project that is the sub-issue of another one', async () => {
  github = [
    project(1),
    project(2, { parent: 3, blockedBy: [`${SHOP} 1`] }),
    project(3),
    issue(4, { parent: 1, blockedBy: [`${SHOP} 5`], relatesTo: [`${SHOP} 2`, null] }),
    issue(5, { parent: 1 }),
  ]
  const { projects, issues } = await start().load()
  expect(projects.map((one) => one.blockedByIds)).toStrictEqual([[], ['10-1'], []])
  expect(issues.map(({ blockedByIds, relatedIds }) => [blockedByIds, relatedIds])).toStrictEqual([
    [['10-5'], ['10-2']],
    [[], []],
  ])
})

it('links two issues on both sides, and takes it back from either one', async () => {
  github = [project(1), issue(2, { parent: 1 }), issue(3, { parent: 1 })]
  const tracker = start()
  await tracker.load()
  const related = async (): Promise<string[][]> =>
    (await tracker.load()).issues.map((one) => one.relatedIds)
  await tracker.setRelated('10-2', '10-3', true)
  expect(await related()).toStrictEqual([['10-3'], ['10-2']])
  await tracker.setRelated('10-3', '10-2', true)
  await tracker.setRelated('10-3', '10-2', false)
  expect(await related()).toStrictEqual([[], []])
  expect(names().filter((name) => name.endsWith('elate'))).toStrictEqual(['Relate', 'Unrelate'])
})

it('reads the relations of more issues than GitHub gives at once', async () => {
  const numbers = Array.from({ length: 130 }, (_, index) => index + 3)
  github = [
    project(1),
    project(2),
    ...numbers.map((number) =>
      issue(number, { parent: number % 2 === 0 ? 1 : 2, blockedBy: [`${SHOP} 1`] }),
    ),
  ]
  const { issues } = await start().load()
  expect(issues).toHaveLength(130)
  expect(issues.every(({ blockedByIds }) => blockedByIds.join('') === '10-1')).toBe(true)
  expect(asked.filter(({ name }) => name === 'Related')).toHaveLength(2)
})

it('leaves no relation to an issue that was deleted', async () => {
  github = [
    project(1),
    issue(2, { parent: 1 }),
    issue(3, { parent: 1, blockedBy: [`${SHOP} 2`], relatesTo: [`${SHOP} 2`] }),
  ]
  const tracker = start()
  await tracker.load()
  await tracker.remove('10-2')
  const [left] = (await tracker.load()).issues
  expect([left?.id, left?.blockedByIds, left?.relatedIds]).toStrictEqual(['10-3', [], []])
})

it('reads everything again after GitHub refused a relation', async () => {
  github = [project(1), project(2)]
  const tracker = start()
  await tracker.load()
  // Someone adds the same one in GitHub, which does not count as a change.
  const by = github[1]
  github = github.map((one) =>
    by && one.number === 1 ? { ...one, blockedBy: { nodes: [by] } } : one,
  )
  await expect(tracker.setBlockedBy('10-1', '10-2', true)).rejects.toThrow('already been taken')
  expect((await tracker.load()).projects[0]?.blockedByIds).toStrictEqual(['10-2'])
  await tracker.setBlockedBy('10-1', '10-2', true)
})

it('keeps what blocks a project and is not here', async () => {
  github = [project(1, { blockedBy: [`${SHOP} 3`, null, `${SHOP} 2`] }), project(2), issue(3)]
  const tracker = start()
  const [first] = (await tracker.load()).projects
  expect(first?.blockedByIds).toStrictEqual(['10-3', '10-2'])
  await tracker.setBlockedBy('10-1', '10-2', false)
  expect((await tracker.load()).projects[0]?.blockedByIds).toStrictEqual(['10-3'])
})
