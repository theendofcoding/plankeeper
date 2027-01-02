import { type Day, dayOf } from '../../core/day.ts'
import { type Issue, plain, type Project } from '../../core/model.ts'
import { type Linked, withoutRelations, withRelation } from '../../core/relations.ts'
import type { Services, SourceStore, Tracker } from '../../ports.ts'
import { GITHUB } from '../github/logo.ts'
import { changeOne } from '../lists.ts'
import { createPlanStore } from '../planStore.ts'
import { createSampleData, namesFor, PEOPLE, sourceIdOf, SOURCES } from './data.ts'

/** Sample data kept in memory. Reloading the page starts over. */
export const createSampleServices = (today: () => Day = () => dayOf(new Date())): Services => {
  const data = createSampleData(today())
  const me = PEOPLE[0] ?? { name: 'You', handle: null }
  /** Everyone who was ever on a team. */
  let added = PEOPLE.filter(({ id }) =>
    data.teams.some(({ members }) => members.some(({ personId }) => personId === id)),
  )
  let nextNumber = 900

  let sources = SOURCES.slice(0, 2)
  let removed: string[] = []
  /** Of projects and issues. */
  let canceled: string[] = []

  const changeIssue = (id: string, fields: (issue: Issue) => Partial<Issue>): void => {
    data.issues = changeOne(data.issues, (one) => one.id === id, fields)
  }

  const changeAny = (id: string, fields: (one: Issue | Project) => Partial<Linked>): void => {
    if (data.issues.some((one) => one.id === id)) {
      changeIssue(id, fields)
    } else {
      data.projects = changeOne(data.projects, (one) => one.id === id, fields)
    }
  }

  const tracker: Tracker = {
    ...GITHUB,
    load: async () => {
      const projects = data.projects.filter(
        (one) => sources.some(({ id }) => id === one.sourceId) && !canceled.includes(one.id),
      )
      const issues = data.issues.filter(
        (one) =>
          (one.projectId === null
            ? sources.some(({ id }) => id === sourceIdOf(one.id))
            : projects.some(({ id }) => id === one.projectId)) && !canceled.includes(one.id),
      )
      const busy = new Set([
        ...projects.map(({ ownerId }) => ownerId),
        ...issues.map(({ assigneeId }) => assigneeId),
      ])
      return {
        projects,
        issues,
        people: PEOPLE.filter(({ id }) => busy.has(id)),
        sources,
      }
    },
    findPeopleBy: 'Name or GitHub username',
    // They only exist here.
    profileOf: () => ({ url: null, imageUrl: null }),
    findPeople: async (text) => {
      const words = plain(text).split(' ')
      return PEOPLE.filter(({ name, handle }) => {
        const own = [...plain(name).split(' '), handle ?? '']
        return words.every((word) => own.some((one) => one.startsWith(word)))
      })
    },
    createProject: async (sourceId, fields) => {
      const names = namesFor(sourceId, nextNumber++)
      const project: Project = {
        ...names,
        url: null,
        sourceId,
        description: '',
        canDelete: true,
        blockedByIds: [],
        relatedIds: [],
        ...fields,
      }
      data.projects = [...data.projects, project]
      return project
    },
    updateProject: async (id, fields) => {
      data.projects = changeOne(
        data.projects,
        (one) => one.id === id,
        () => fields,
      )
    },
    createIssue: async (projectId, { title, assigneeId, sourceId }) => {
      const issue: Issue = {
        ...namesFor(sourceId, nextNumber++),
        url: null,
        projectId,
        title,
        assigneeId,
        description: '',
        canDelete: true,
        createdOn: today(),
        createdAt: new Date().toISOString(),
        statusChanges: [],
        blockedByIds: [],
        relatedIds: [],
      }
      data.issues = [...data.issues, issue]
      return issue
    },
    updateIssue: async (id, fields) => {
      changeIssue(id, () => fields)
    },
    moveIssue: async (id, to) => {
      changeIssue(id, ({ statusChanges }) => ({
        statusChanges: [...statusChanges, { on: today(), to }],
      }))
    },
    setProject: async (id, projectId) => {
      changeIssue(id, () => ({ projectId }))
    },
    setBlockedBy: async (id, otherId, isBlocked) => {
      changeAny(id, ({ blockedByIds }) => ({
        blockedByIds: withRelation(blockedByIds, otherId, isBlocked),
      }))
    },
    setRelated: async (id, otherId, isRelated) => {
      for (const [one, other] of [
        [id, otherId],
        [otherId, id],
      ] as const) {
        changeAny(one, ({ relatedIds }) => ({
          relatedIds: withRelation(relatedIds, other, isRelated),
        }))
      }
    },
    cancel: async (id) => {
      canceled = [...canceled, id]
    },
    restore: async (id) => {
      canceled = canceled.filter((one) => one !== id)
    },
    remove: async (id) => {
      const without = <One extends Issue | Project>(all: readonly One[]): One[] =>
        all.filter((one) => one.id !== id).map((one) => ({ ...one, ...withoutRelations(one, id) }))
      data.projects = without(data.projects)
      data.issues = without(data.issues)
    },
    loadDetails: async (id, count) => {
      const all = data.comments[id] ?? []
      return {
        comments: all.slice(-count),
        older: Math.max(all.length - count, 0),
        imageUrls: {},
        tagged: PEOPLE.flatMap(({ handle }) => handle ?? []),
      }
    },
    addComment: async (id, text) => {
      const comment = {
        id: crypto.randomUUID(),
        author: me.name,
        authorHandle: me.handle,
        isMine: true,
        canCheck: true,
        at: new Date().toISOString(),
        text,
      }
      data.comments[id] = [...(data.comments[id] ?? []), comment]
    },
    updateComment: async (id, commentId, text) => {
      data.comments[id] = changeOne(
        data.comments[id] ?? [],
        (one) => one.id === commentId,
        () => ({ text }),
      )
    },
  }

  const sourceStore: SourceStore = {
    one: 'repository',
    many: 'repositories',
    howItWorks:
      'With GitHub, an issue with the label “project” is a project here. Its sub-issues are its issues, in any repository. An issue with the label “support” that belongs to no project is in the support row of the board.',
    findBy: 'Name',
    whenItFails: 'The search did not work.',
    sourceIdOf,
    find: async (text) => SOURCES.filter(({ name }) => name.includes(plain(text))),
    add: async (source) => {
      if (sources.every(({ id }) => id !== source.id)) {
        sources = SOURCES.filter(
          ({ id }) => id === source.id || sources.some((one) => one.id === id),
        )
      }
    },
    remove: async (id) => {
      sources = sources.filter((one) => one.id !== id)
      removed = [...removed, id]
    },
    loadRemoved: async () =>
      SOURCES.filter(({ id }) => removed.includes(id) && sources.every((one) => one.id !== id)),
  }

  const planStore = createPlanStore({
    load: async () => {
      const { teams, periods, plans } = data
      return { teams, people: added, periods, plans }
    },
    update: async (change) => {
      const { people = added, ...rest } = change({ ...data, people: added })
      added = people
      Object.assign(data, rest)
    },
    loadHistory: async () => data.history,
    updateHistory: async (change) => {
      data.history = change(data.history)
    },
  })

  return { tracker, sources: sourceStore, planStore, today }
}
