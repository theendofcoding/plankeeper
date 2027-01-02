/** How issues are linked to each other, and projects to each other. SPEC.md has the rules. */
import { currentStatus, type Issue, type PlannedProject, type Project } from './model.ts'

export const RELATIONS = ['blocked-by', 'blocks', 'relates-to'] as const
export type Relation = (typeof RELATIONS)[number]

/** What an issue and a project have in common here. */
export type Linked = Pick<Issue | Project, 'id' | 'blockedByIds' | 'relatedIds'>

export const isRelated = (one: Linked, other: Linked, relation: Relation): boolean => {
  switch (relation) {
    case 'blocked-by': {
      return one.blockedByIds.includes(other.id)
    }
    case 'blocks': {
      return other.blockedByIds.includes(one.id)
    }
    case 'relates-to': {
      return one.relatedIds.includes(other.id)
    }
  }
}

/** The ids on one side once a relation is there, or not anymore. */
export const withRelation = (ids: readonly string[], id: string, isThere: boolean): string[] => [
  ...ids.filter((one) => one !== id),
  ...(isThere ? [id] : []),
]

/** Whether something is blocked by another one, also through others. */
const isHeldUpBy = (one: Linked, other: Linked, all: ReadonlyMap<string, Linked>): boolean => {
  const met = new Set<string>()
  const canReachOther = ({ blockedByIds }: Linked): boolean =>
    blockedByIds.some((id) => {
      if (id === other.id) {
        return true
      }
      const next = all.get(id)
      if (!next || met.has(id)) {
        return false
      }
      met.add(id)
      return canReachOther(next)
    })
  return canReachOther(one)
}

/** Whether someone can add this relation. Two that block each other could never start. */
export const canRelate = (
  one: Linked,
  other: Linked,
  relation: Relation,
  all: ReadonlyMap<string, Linked>,
): boolean => {
  if (one.id === other.id || isRelated(one, other, relation)) {
    return false
  }
  switch (relation) {
    case 'blocked-by': {
      return !isHeldUpBy(other, one, all)
    }
    case 'blocks': {
      return !isHeldUpBy(one, other, all)
    }
    case 'relates-to': {
      return true
    }
  }
}

/** What still blocks an issue: other issues that are not done, and projects that are not delivered. */
export const openBlockers = (
  { blockedByIds }: Issue,
  { projects, support }: { projects: readonly PlannedProject[]; support: readonly Issue[] },
): (Issue | Project)[] =>
  // Most issues have none, and a board asks for each of them.
  blockedByIds.length === 0
    ? []
    : [
        ...projects
          .map(({ project }) => project)
          .filter(({ id, finishedOn }) => blockedByIds.includes(id) && finishedOn === null),
        ...[...support, ...projects.flatMap(({ issues }) => issues)].filter(
          (one) => blockedByIds.includes(one.id) && currentStatus(one) !== 'done',
        ),
      ]

/** What is left of the relations of one after another one was deleted. */
export const withoutRelations = (
  { blockedByIds, relatedIds }: Linked,
  id: string,
): Pick<Linked, 'blockedByIds' | 'relatedIds'> => ({
  blockedByIds: withRelation(blockedByIds, id, false),
  relatedIds: withRelation(relatedIds, id, false),
})

/** Whether someone typed the whole key or number, such as "#12". A search also finds 120 with that. */
export const isKeyOf = (text: string, key: string): boolean => {
  const typed = text.trim().toLowerCase()
  const number = /\d+$/u.exec(key)?.[0]
  return typed === key.toLowerCase() || (number !== undefined && typed.replace('#', '') === number)
}
