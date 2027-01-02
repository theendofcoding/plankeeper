/** Which repositories this tool looks at. */
import type { Source } from '../../core/model.ts'
import { isNormalizedError, noThrow } from '../../noThrow.ts'
import type { SourceStore } from '../../ports.ts'
import type { Saved, Send } from './tracker.ts'

/** The id is GitHub's number for it, as text. The name is such as "owner/name". */
export type Repository = { id: string; name: string; isRemoved?: true }

export const isChosen = ({ isRemoved }: Repository): boolean => !isRemoved

/** Only an admin can let someone else in. */
export const sourceFrom = (
  { id, name }: Repository,
  viewerPermission: string | null,
  isLost = false,
): Source => ({
  id,
  name,
  url: `https://github.com/${name}`,
  addPeopleUrl: viewerPermission === 'ADMIN' ? `https://github.com/${name}/settings/access` : null,
  isLost,
})

type Found = {
  databaseId: number
  nameWithOwner: string
  viewerPermission: string | null
  hasIssuesEnabled: boolean
  isArchived: boolean
}
const REPOSITORY = 'databaseId nameWithOwner viewerPermission hasIssuesEnabled isArchived'
const MINE = `query Mine {
  viewer {
    repositories(
      first: 100
      affiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
      ownerAffiliations: [OWNER, COLLABORATOR, ORGANIZATION_MEMBER]
      orderBy: { field: PUSHED_AT, direction: DESC }
    ) { nodes { ${REPOSITORY} } }
  }
}`
const ONE = `query One($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { ${REPOSITORY} }
}`

/** Whether this person can work with its issues. */
const isOpen = ({ viewerPermission, hasIssuesEnabled, isArchived }: Found): boolean =>
  hasIssuesEnabled && !isArchived && ['ADMIN', 'MAINTAIN', 'WRITE'].includes(viewerPermission ?? '')

export const createGithubSources = (send: Send, saved: Saved<Repository[]>): SourceStore => {
  const toSources = (found: readonly (Found | null)[]): Source[] =>
    found
      .filter((one) => one !== null)
      .filter((one) => isOpen(one))
      .map(({ databaseId, nameWithOwner, viewerPermission }) =>
        sourceFrom({ id: String(databaseId), name: nameWithOwner }, viewerPermission),
      )
  /**
   * The hundred with the latest work. Someone can still name any other one. `null` is one that an
   * organization keeps from the `gh` program.
   */
  let mine: Promise<Source[]> | undefined
  const loadMine = async (): Promise<Source[]> => {
    const answer = await noThrow(async () =>
      send<{ viewer: { repositories: { nodes: (Found | null)[] } } }>(MINE, {}),
    )
    if (isNormalizedError(answer)) {
      mine = undefined
      throw answer
    }
    return toSources(answer.viewer.repositories.nodes)
  }
  const getMine = async (): Promise<Source[]> => {
    mine ??= loadMine()
    return mine
  }
  return {
    one: 'repository',
    many: 'repositories',
    howItWorks:
      'An issue with the label “project” is a project here. Its sub-issues are its issues, in any repository. An issue with the label “support” that belongs to no project is in the support row of the board.',
    findBy: 'Name, or owner/name',
    whenItFails:
      'GitHub did not answer. Is the gh program installed, and signed in with “gh auth login”?',
    sourceIdOf: (id) => id.slice(0, id.lastIndexOf('-')),
    find: async (text) => {
      // Someone can paste the address of its page.
      const wanted = text
        .trim()
        .replace(/^(?:https?:\/\/)?github\.com\//iu, '')
        .toLowerCase()
      // For a new search, someone can have created one since.
      if (wanted === '') {
        mine = undefined
      }
      const all = await getMine()
      const known = all.filter(({ name }) => name.toLowerCase().includes(wanted))
      const [, owner, name] = /^([^/\s]+)\/([^/\s?#]+)/u.exec(wanted) ?? []
      if (
        owner === undefined ||
        name === undefined ||
        known.some((one) => one.name.toLowerCase() === `${owner}/${name}`)
      ) {
        return known
      }
      const { repository } = await send<{ repository: Found | null }>(ONE, { owner, name })
      return [...(repository ? toSources([repository]) : []), ...known]
    },
    add: async ({ id, name }) => {
      const repos = await saved.load()
      if (repos.some((one) => one.id === id && isChosen(one))) {
        return
      }
      const others = repos.filter((one) => one.id !== id)
      await saved.save(
        [...others, { id, name }].toSorted((one, other) => one.name.localeCompare(other.name)),
      )
    },
    remove: async (id) => {
      const repos = await saved.load()
      await saved.save(repos.map((one) => (one.id === id ? { ...one, isRemoved: true } : one)))
    },
    loadRemoved: async () => {
      const repos = await saved.load()
      return repos.filter((one) => !isChosen(one)).map((repository) => sourceFrom(repository, null))
    },
  }
}
