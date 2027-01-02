/**
 * Projects and issues, both in the issues of GitHub repositories. A project is one with the label
 * "project", in one of the chosen repositories, and its issues are its sub-issues, in any repository.
 * One with the label "support", in a chosen repository and in no project, is a support issue.
 * "Blocked" is a label too, because GitHub has no such status. The rest is what GitHub has: a
 * status, an assignee, comments.
 *
 * GitHub does not tell when a status changed. So each time this looks, it compares every status with
 * the last one it saw, and keeps what changed in `history`. An issue has not changed after its
 * `updatedAt`, so that is when: right for a change that nobody edited the issue after, and
 * otherwise a little late, never too early.
 */
import { RECENTLY_DONE_DAYS } from '../../core/board.ts'
import { addDays, type Day, dayOf } from '../../core/day.ts'
import {
  type Issue,
  type Person,
  type Project,
  shortName,
  type Source,
  type Status,
  STATUS_LABELS,
} from '../../core/model.ts'
import { isNormalizedError, noThrow } from '../../noThrow.ts'
import { type NewImage, Refusal, type Tracker } from '../../ports.ts'
import { GITHUB } from './logo.ts'
import { type Repository, sourceFrom } from './sources.ts'

/** Something kept from one visit to the next. */
export type Saved<T> = { load: () => Promise<T>; save: (next: T) => Promise<void> }

/** By the id of the issue, oldest first. `at` is a moment, not a day. */
export type History = Record<string, { at: string; to: Status }[]>
/**
 * By the id of the issue, what someone chose here. Not every repository has date fields. `finishedOn` is
 * only there when it is another day than the one the issue was closed on.
 */
export type ProjectDates = Record<
  string,
  Partial<Pick<Project, 'startOn' | 'dueOn' | 'finishedOn'>>
>

/**
 * Asks GitHub something. Rejects when GitHub refuses. Only a repository that is gone, or closed to
 * this person, is `null` in the answer.
 */
export type Send = <Answer>(query: string, variables: Record<string, unknown>) => Promise<Answer>

/**
 * Adds a comment, or replaces the description, with images that GitHub does not have yet. The text
 * names each one as a file, "./image-1.png". Only the `gh` program can do this, not the API.
 */
export type Attach = (
  to: { repo: string; number: number; part: 'comment' | 'description'; text: string },
  images: readonly { name: string; file: File }[],
) => Promise<void>

type User = { id: string; login: string; name: string | null }
type GithubIssue = {
  id: string
  number: number
  url: string
  title: string
  body: string
  state: 'OPEN' | 'CLOSED'
  stateReason: string | null
  status: PlanningStatus | null
  createdAt: string
  updatedAt: string
  closedAt: string | null
  viewerCanDelete: boolean
  repository: { databaseId: number; nameWithOwner: string }
  parent: {
    number: number
    repository: { databaseId: number }
    /** Not for a sub-issue that came with its project. */
    labels?: GithubIssue['labels']
  } | null
  labels: { nodes: { name: string }[] }
  assignees: { nodes: User[] }
  /** `null` is one that this person cannot see. */
  blockedBy: { nodes: (Place | null)[] }
  relatesTo: { nodes: (Place | null)[] }
}

const PROJECT = 'project'
const BLOCKED = 'blocked'
const SUPPORT = 'support'
/** What each label looks like when this tool has to add it. */
const COLORS = { [PROJECT]: '0a7480', [BLOCKED]: 'b3261e', [SUPPORT]: '8a5a00' }
/**
 * Giving an issue another parent, or a relation, does not count as a change. So now and then it reads
 * them all.
 */
const READ_ALL_MS = 10 * 60_000

const USER = 'id login name'
const RELATIONS = `
  blockedBy(first: 50) { nodes { number repository { databaseId } } }
  relatesTo(first: 50) { nodes { number repository { databaseId } } }
`
const FIELDS = `
  id number url title body state stateReason createdAt updatedAt closedAt viewerCanDelete
  status { id name category { name } }
  repository { databaseId nameWithOwner }
  parent { number repository { databaseId } }
  labels(first: 20) { nodes { name } }
  assignees(first: 1) { nodes { ${USER} } }
`
const ISSUE = `${FIELDS} ${RELATIONS} parent { labels(first: 20) { nodes { name } } }`
// GitHub allows 100 sub-issues.
const PROJECTS = `query Projects($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    databaseId nameWithOwner viewerPermission
    issues(first: 20, after: $after, filterBy: { labels: ["${PROJECT}"] }) {
      pageInfo { hasNextPage endCursor }
      nodes { ${ISSUE} subIssues(first: 100) { nodes { ${FIELDS} } } }
    }
  }
}`
// GitHub counts what a question could bring. With the relations of every sub-issue that there could be,
// each page of projects would take twice as much of what it allows in an hour.
const RELATED = `query Related($ids: [ID!]!) {
  nodes(ids: $ids) { ... on Issue { id ${RELATIONS} } }
}`
/** How many things GitHub gives by their ids at once. */
const MAX_IDS = 100
const CHANGED = `query Changed($owner: String!, $name: String!, $after: String, $since: DateTime!) {
  repository(owner: $owner, name: $name) {
    issues(first: 100, after: $after, filterBy: { since: $since }) {
      pageInfo { hasNextPage endCursor }
      nodes { ${ISSUE} }
    }
  }
}`
const SUPPORT_ISSUES = `query Support(
  $owner: String!, $name: String!, $after: String, $states: [IssueState!], $since: DateTime
) {
  repository(owner: $owner, name: $name) {
    issues(
      first: 100, after: $after,
      filterBy: { labels: ["${SUPPORT}"], states: $states, since: $since }
    ) {
      pageInfo { hasNextPage endCursor }
      nodes { ${ISSUE} }
    }
  }
}`
const SETUP = `query Setup($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    id
    project: labels(first: 100, query: "${PROJECT}") { nodes { id name } }
    blocked: labels(first: 100, query: "${BLOCKED}") { nodes { id name } }
    support: labels(first: 100, query: "${SUPPORT}") { nodes { id name } }
    planningStatuses(first: 50) { nodes { id name category { name } } }
  }
}`
const NEW_LABEL = `mutation NewLabel($input: CreateLabelInput!) {
  createLabel(input: $input) { label { id } }
}`
const CREATE = `mutation Create($input: CreateIssueInput!) {
  createIssue(input: $input) { issue { ${ISSUE} } }
}`
const UPDATE = `mutation Update($input: UpdateIssueInput!) {
  updateIssue(input: $input) { issue { ${ISSUE} } }
}`
const CANCEL = `mutation Cancel($id: ID!) {
  closeIssue(input: { issueId: $id, stateReason: NOT_PLANNED }) { issue { ${ISSUE} } }
}`
const BLOCK = `mutation Block($id: ID!, $by: ID!) {
  changed: addBlockedBy(input: { issueId: $id, blockingIssueId: $by }) { issue { ${ISSUE} } }
}`
const UNBLOCK = `mutation Unblock($id: ID!, $by: ID!) {
  changed: removeBlockedBy(input: { issueId: $id, blockingIssueId: $by }) { issue { ${ISSUE} } }
}`
const RELATE = `mutation Relate($id: ID!, $to: ID!) {
  changed: addRelatesTo(input: { issueId: $id, relatedIssueId: $to }) {
    issue { ${ISSUE} } relatedIssue { ${ISSUE} }
  }
}`
const UNRELATE = `mutation Unrelate($id: ID!, $to: ID!) {
  changed: removeRelatesTo(input: { issueId: $id, relatedIssueId: $to }) {
    issue { ${ISSUE} } relatedIssue { ${ISSUE} }
  }
}`
const ADD_TO_PROJECT = `mutation AddToProject($id: ID!, $projectId: ID!) {
  changed: addSubIssue(input: { issueId: $projectId, subIssueId: $id, replaceParent: true }) {
    subIssue { ${ISSUE} }
  }
}`
// The label comes first, so that the answer of the last step has it.
const TAKE_OUT = `mutation TakeOut($id: ID!, $projectId: ID!, $labels: [ID!]!) {
  addLabelsToLabelable(input: { labelableId: $id, labelIds: $labels }) { clientMutationId }
  changed: removeSubIssue(input: { issueId: $projectId, subIssueId: $id }) {
    subIssue { ${ISSUE} }
  }
}`
const DELETE = `mutation Delete($id: ID!) {
  deleteIssue(input: { issueId: $id }) { clientMutationId }
}`
// The label comes first, so that the answer of the last step has everything.
const MOVE = `mutation Move(
  $id: ID!, $status: ID!, $labels: [ID!]!, $isBlocked: Boolean!, $wasBlocked: Boolean!
) {
  addLabelsToLabelable(input: { labelableId: $id, labelIds: $labels })
    @include(if: $isBlocked) { clientMutationId }
  removeLabelsFromLabelable(input: { labelableId: $id, labelIds: $labels })
    @include(if: $wasBlocked) { clientMutationId }
  updateIssue(input: { id: $id, statusId: $status }) { issue { ${ISSUE} } }
}`
const PEOPLE = `query People($owner: String!, $name: String!, $text: String!) {
  repository(owner: $owner, name: $name) {
    assignableUsers(first: 100, query: $text) { nodes { ${USER} } }
  }
}`
const LOGIN = `query Login($id: ID!) { node(id: $id) { ... on User { login name } } }`
const COMMENTS = `query Comments(
  $owner: String!, $name: String!, $number: Int!, $count: Int!, $before: String
) {
  repository(owner: $owner, name: $name) {
    issue(number: $number) {
      bodyHTML
      comments(last: $count, before: $before) {
        totalCount
        pageInfo { hasPreviousPage startCursor }
        nodes {
          id body bodyHTML createdAt viewerDidAuthor viewerCanUpdate
          author { login ... on User { name } }
        }
      }
    }
  }
}`
const COMMENT = `mutation Comment($input: AddCommentInput!) {
  addComment(input: $input) { clientMutationId }
}`
const EDIT_COMMENT = `mutation EditComment($input: UpdateIssueCommentInput!) {
  updateIssueComment(input: $input) { clientMutationId }
}`

type PlanningStatus = { id: string; name: string; category: { name: string } }

const isReview = ({ name }: { name: string }): boolean => /review/iu.test(name)
/** For GitHub, "Project" and "project" are the same label. */
const hasLabel = ({ labels }: Pick<GithubIssue, 'labels'>, name: string): boolean =>
  labels.nodes.some((one) => one.name.toLowerCase() === name)
const isLeftOut = ({ stateReason }: GithubIssue): boolean =>
  stateReason === 'NOT_PLANNED' || stateReason === 'DUPLICATE'

type Place = { number: number; repository: { databaseId: number } }
/**
 * The id of an issue here. A repository keeps its number when someone renames it, and two of them can
 * have an issue with the same number. `sourceIdOf` in `sources.ts` takes it apart.
 */
const idOf = ({ number, repository }: Place): string => `${repository.databaseId}-${number}`
const repositoryOf = ({ repository }: Place): string => String(repository.databaseId)

/** Also those that are not here. The rest of the tool only counts the ones it knows. */
const idsOf = ({ nodes }: GithubIssue['blockedBy']): string[] =>
  nodes.flatMap((one) => (one === null ? [] : idOf(one)))
const relationsOf = ({
  blockedBy,
  relatesTo,
}: GithubIssue): Pick<Issue, 'blockedByIds' | 'relatedIds'> => ({
  blockedByIds: idsOf(blockedBy),
  relatedIds: idsOf(relatesTo),
})

const statusOf = (issue: GithubIssue): Status => {
  if (issue.state === 'CLOSED') {
    return 'done'
  }
  if (hasLabel(issue, BLOCKED)) {
    return 'blocked'
  }
  if (issue.status?.category.name !== 'Started') {
    return 'todo'
  }
  return isReview(issue.status) ? 'in-review' : 'in-progress'
}

const personFrom = ({ id, login, name }: User): Person => ({
  id,
  name: name ?? login,
  handle: login,
})
const assigneeOf = ({ assignees }: GithubIssue): string | null => assignees.nodes[0]?.id ?? null
const toDay = (moment: string): Day => dayOf(new Date(moment))

/** A project that someone starts in GitHub has started, also when nobody gave it a start here. */
const startedOn = (issue: GithubIssue, history: History): Day | null => {
  if (statusOf(issue) === 'todo') {
    return null
  }
  const changes = history[idOf(issue)] ?? []
  const start = changes[changes.findLastIndex(({ to }) => to === 'todo') + 1]
  return start === undefined ? null : toDay(start.at)
}

const projectFrom = (
  issue: GithubIssue,
  key: string,
  dates: ProjectDates,
  history: History,
): Project => {
  const id = idOf(issue)
  return {
    id,
    key,
    url: issue.url,
    sourceId: repositoryOf(issue),
    title: issue.title,
    description: issue.body,
    canDelete: issue.viewerCanDelete,
    ownerId: assigneeOf(issue),
    startOn: startedOn(issue, history),
    dueOn: null,
    ...dates[id],
    finishedOn: issue.closedAt === null ? null : (dates[id]?.finishedOn ?? toDay(issue.closedAt)),
    ...relationsOf(issue),
  }
}

const issueFrom = (
  issue: GithubIssue,
  key: string,
  projectId: string | null,
  history: History,
): Issue => ({
  id: idOf(issue),
  key,
  url: issue.url,
  projectId,
  title: issue.title,
  description: issue.body,
  canDelete: issue.viewerCanDelete,
  assigneeId: assigneeOf(issue),
  createdOn: toDay(issue.createdAt),
  createdAt: issue.createdAt,
  statusChanges: (history[idOf(issue)] ?? []).map(({ at, to }) => ({ on: toDay(at), to })),
  ...relationsOf(issue),
})

/**
 * GitHub only shows an image of a private repository from an address that expires in a few minutes.
 * It is in the page that GitHub makes of a text, and both addresses have the id of the image.
 */
const IMAGE_ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/u
/** Until 2024, an address had the repository and a number in it. */
const IMAGE_ADDRESS = new RegExp(
  String.raw`https://github\.com/(?:user-attachments/assets|[\w.-]+/[\w.-]+/assets/\d+)/${IMAGE_ID.source}`,
  'gu',
)
const imageUrlsIn = (text: string, page: string): [address: string, url: string][] => {
  const urls = [...page.matchAll(/<img[^>]* src="([^"]+)"/gu)].map(([, url = '']) =>
    url.replaceAll('&amp;', '&'),
  )
  return (text.match(IMAGE_ADDRESS) ?? []).flatMap((address) => {
    const id = IMAGE_ID.exec(address)?.[0] ?? ''
    const url = urls.find((one) => one.includes(id))
    return url === undefined ? [] : [[address, url]]
  })
}
/** It makes a link of the name of someone who has an account, and not of the name of a package. */
const taggedIn = (page: string): string[] =>
  [...page.matchAll(/<a [^>]*\buser-mention\b[^>]*>@([^<]+)<\/a>/gu)].map(
    ([, handle = '']) => handle,
  )
/** What GitHub takes. */
const MAX_IMAGE_MB = 10

/** In a repository that is gone, or closed to this person. */
class Lost extends Error {}

/** A description with new images goes with them, in `saveImages`. */
const bodyFor = (
  description: string | undefined,
  images: readonly NewImage[],
): { body?: string } =>
  description !== undefined && images.length === 0 ? { body: description } : {}

export const createGithubTracker = ({
  send,
  attach,
  repos: savedRepos,
  history: savedHistory,
  dates: savedDates,
  now = () => new Date(),
}: {
  send: Send
  attach: Attach
  /** The ones that someone chose. */
  repos: { load: () => Promise<Repository[]> }
  history: Saved<History>
  dates: Saved<ProjectDates>
  now?: () => Date
}): Tracker => {
  type Setup = {
    id: string
    project: { nodes: { id: string; name: string }[] }
    blocked: { nodes: { id: string; name: string }[] }
    support: { nodes: { id: string; name: string }[] }
    planningStatuses: { nodes: PlanningStatus[] }
  }
  const ask = async <T>(
    repository: string,
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<T> => {
    const [owner, name] = repository.split('/', 2)
    const answer = await send<{ repository: T | null }>(query, { owner, name, ...variables })
    if (answer.repository === null) {
      throw new Lost(`No access to ${repository}`)
    }
    return answer.repository
  }
  type Page<Node> = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Node[] }
  type Issues<Found> = {
    databaseId: number
    nameWithOwner: string
    viewerPermission: string | null
    issues: Page<Found>
  }
  /** `found` has those of every page. */
  const issuesOf = async <Found>(
    repository: string,
    query: string,
    variables: Record<string, unknown> = {},
  ): Promise<Issues<Found> & { found: Found[] }> => {
    const found: Found[] = []
    let answer: Issues<Found>
    let after: string | null = null
    do {
      answer = await ask<Issues<Found>>(repository, query, { ...variables, after })
      found.push(...answer.issues.nodes)
      after = answer.issues.pageInfo.hasNextPage ? answer.issues.pageInfo.endCursor : null
    } while (after !== null)
    return { ...answer, found }
  }
  /** `null` for a repository that is lost. Any other problem is worth another try, so it rejects. */
  const unlessLost = async <T>(question: Promise<T>): Promise<T | null> => {
    const answer = await noThrow(async () => question)
    if (!isNormalizedError(answer)) {
      return answer
    }
    if (answer.cause instanceof Lost) {
      return null
    }
    throw answer
  }

  let sources: Source[] = []
  /** What GitHub said last, by id, in its order. */
  let copy = new Map<string, GithubIssue>()
  let readAllAt = 0
  /**
   * For each repository, by its id. The next look starts at the last change it has read. A change
   * made here does not count: someone else can have changed something right before it.
   */
  let readUpTo: ReadonlyMap<string, { repo: string; since: string }> = new Map()
  /** After a change made here, the copy already has it. */
  let isFresh = false

  /**
   * GitHub does not count a relation, or another parent, as a change, so the copy can miss what
   * someone did there.
   */
  const sendUnseen = async <T>(
    question: string,
    variables: Record<string, string | string[]>,
  ): Promise<T> => {
    const answer = await noThrow(async () => send<T>(question, variables))
    if (isNormalizedError(answer)) {
      // It refuses what is not as the copy says. The next look at everything finds that out.
      readAllAt = 0
      throw answer
    }
    return answer
  }
  type Related = { changed: { issue: GithubIssue; relatedIssue?: GithubIssue } }
  const relate = async (question: string, variables: Record<string, string>): Promise<Related> =>
    sendUnseen<Related>(question, variables)

  const noteRead = (issues: readonly GithubIssue[]): void => {
    for (const issue of issues) {
      const last = readUpTo.get(repositoryOf(issue))
      if (last && issue.updatedAt > last.since) {
        last.since = issue.updatedAt
      }
    }
  }

  type SubIssue = Omit<GithubIssue, 'blockedBy' | 'relatesTo'>
  const withRelations = async (issues: readonly SubIssue[]): Promise<GithubIssue[]> => {
    const starts = Array.from(
      { length: Math.ceil(issues.length / MAX_IDS) },
      (_, page) => page * MAX_IDS,
    )
    type Found = Pick<GithubIssue, 'id' | 'blockedBy' | 'relatesTo'>
    const answers = await Promise.all(
      starts.map(async (start) =>
        send<{ nodes: (Found | null)[] }>(RELATED, {
          ids: issues.slice(start, start + MAX_IDS).map(({ id }) => id),
        }),
      ),
    )
    const found = new Map(
      answers.flatMap(({ nodes }) => nodes).flatMap((one) => (one ? [[one.id, one]] : [])),
    )
    const none = { blockedBy: { nodes: [] }, relatesTo: { nodes: [] } }
    return issues.map((issue) => ({ ...issue, ...none, ...found.get(issue.id) }))
  }
  const readAll = async (repos: readonly Repository[]): Promise<void> => {
    const at = now().getTime()
    // A day more, because a day starts at another moment in another time zone.
    const doneSince = `${addDays(dayOf(now()), -RECENTLY_DONE_DAYS - 1)}T00:00:00Z`
    const answers = await Promise.all(
      repos.map(async (repository) => {
        // `null` is an issue in a repository that this person cannot see.
        type Found = GithubIssue & { subIssues: { nodes: (SubIssue | null)[] } }
        const { name } = repository
        const [answer, open, done] = await Promise.all([
          unlessLost(issuesOf<Found>(name, PROJECTS)),
          unlessLost(issuesOf<GithubIssue>(name, SUPPORT_ISSUES, { states: ['OPEN'] })),
          unlessLost(
            issuesOf<GithubIssue>(name, SUPPORT_ISSUES, { states: ['CLOSED'], since: doneSince }),
          ),
        ])
        // Someone else can have taken the name of a repository that is gone.
        return answer && String(answer.databaseId) === repository.id
          ? { ...answer, support: [...(open?.found ?? []), ...(done?.found ?? [])] }
          : null
      }),
    )
    const found = answers
      .flatMap((answer) => answer?.found ?? [])
      .map(({ subIssues, ...project }) => ({
        project,
        subIssues: subIssues.nodes.filter((one) => one !== null),
      }))
    const issues = [
      ...found.map(({ project }) => project),
      ...(await withRelations(found.flatMap(({ subIssues }) => subIssues))),
      ...answers.flatMap((answer) => answer?.support ?? []),
    ]
    sources = repos.map((repository, index) => {
      const answer = answers[index]
      // By its new name, when it has one.
      const name = answer?.nameWithOwner ?? repository.name
      return sourceFrom({ ...repository, name }, answer?.viewerPermission ?? null, !answer)
    })
    // Older changes are in what it has just read. The clock of this computer can be a few minutes off.
    const since = new Date(at - READ_ALL_MS).toISOString()
    readUpTo = new Map([
      ...issues.map(({ repository: { databaseId, nameWithOwner: repository } }) => {
        return [String(databaseId), { repo: repository, since }] as const
      }),
      ...sources
        .filter(({ isLost }) => !isLost)
        .map(({ id, name: repository }) => [id, { repo: repository, since }] as const),
    ])
    noteRead(issues)
    copy = new Map(issues.map((issue) => [idOf(issue), issue]))
    readAllAt = at
  }
  /** A project counts in the repositories that someone chose. Its issues can be in any. */
  const isProject = (issue: GithubIssue): boolean =>
    hasLabel(issue, PROJECT) && sources.some(({ id }) => id === repositoryOf(issue))
  const isSupport = (issue: GithubIssue): boolean =>
    hasLabel(issue, SUPPORT) && sources.some(({ id }) => id === repositoryOf(issue))
  const isWork = (issue: GithubIssue): boolean =>
    isProject(issue) || isSupport(issue) || (issue.parent !== null && copy.has(idOf(issue.parent)))
  /** It can come with issues that did not change. */
  const isNewProject = (issue: GithubIssue): boolean => {
    const known = copy.get(idOf(issue))
    return isProject(issue) && !(known && isProject(known))
  }
  const readChanges = async (repos: readonly Repository[]): Promise<void> => {
    const answers = await Promise.all(
      [...readUpTo.values()].map(async ({ repo, since }) =>
        unlessLost(issuesOf<GithubIssue>(repo, CHANGED, { since })),
      ),
    )
    const changed = answers.flatMap((answer) => answer?.found ?? [])
    if (answers.includes(null) || changed.some((issue) => isNewProject(issue))) {
      await readAll(repos)
    } else {
      noteRead(changed)
      for (const issue of changed) {
        if (isWork(issue)) {
          copy.set(idOf(issue), issue)
        } else {
          copy.delete(idOf(issue))
        }
      }
    }
  }

  /** "#12", or "shop#12" when there are several repositories. */
  const getKeyOf = (): ((issue: GithubIssue) => string) => {
    const names = new Set([
      ...sources.map(({ name }) => name),
      ...[...copy.values()].map(({ repository }) => repository.nameWithOwner),
    ])
    return ({ number, repository: { nameWithOwner } }) =>
      `${names.size < 2 ? '' : shortName(nameWithOwner, names)}#${number}`
  }

  const recordHistory = async (issues: readonly GithubIssue[]): Promise<History> => {
    const history = await savedHistory.load()
    const next = { ...history }
    for (const issue of issues) {
      const id = idOf(issue)
      const before = next[id] ?? []
      const last = before.at(-1) ?? { at: '', to: 'todo' }
      const change = { at: issue.closedAt ?? issue.updatedAt, to: statusOf(issue) }
      // An older one is what another window has seen since.
      if (change.to !== last.to && change.at >= last.at) {
        next[id] = [...before, change]
      }
    }
    if (JSON.stringify(next) === JSON.stringify(history)) {
      return history
    }
    await savedHistory.save(next)
    return next
  }

  const keep = (issue: GithubIssue): GithubIssue => {
    copy.set(idOf(issue), issue)
    isFresh = true
    return issue
  }
  const githubIssueWith = (id: string): GithubIssue => {
    const issue = copy.get(id)
    if (!issue) {
      throw new Error(`There is no issue ${id} here`)
    }
    return issue
  }
  const nameOfRepository = (id: string): string => {
    const name = readUpTo.get(id)?.repo
    if (name === undefined) {
      throw new Error(`There is no repository ${id} here`)
    }
    return name
  }

  const setups = new Map<string, Promise<Setup>>()
  const loadSetup = async (sourceId: string): Promise<Setup> => {
    const setup = await noThrow(async () => ask<Setup>(nameOfRepository(sourceId), SETUP))
    if (isNormalizedError(setup)) {
      setups.delete(sourceId)
      throw setup
    }
    return setup
  }
  const getSetup = async (sourceId: string): Promise<Setup> => {
    const known = setups.get(sourceId)
    if (known) {
      return known
    }
    const setup = loadSetup(sourceId)
    setups.set(sourceId, setup)
    return setup
  }
  /** The first time someone needs one of the labels, it may not exist yet. */
  const labelId = async (
    sourceId: string,
    label: typeof PROJECT | typeof BLOCKED | typeof SUPPORT,
  ): Promise<string> => {
    const { id: repositoryId, ...labels } = await getSetup(sourceId)
    // GitHub finds one by its exact name only, but refuses a new “support” next to “Support”.
    const known = labels[label].nodes.find(({ name }) => name.toLowerCase() === label)
    if (known) {
      return known.id
    }
    // Also when that fails: someone may have added it in GitHub by now.
    setups.delete(sourceId)
    const input = { repositoryId, name: label, color: COLORS[label] }
    const { createLabel } = await send<{ createLabel: { label: { id: string } } }>(NEW_LABEL, {
      input,
    })
    return createLabel.label.id
  }
  const statusId = async (sourceId: string, to: Exclude<Status, 'blocked'>): Promise<string> => {
    const { planningStatuses } = await getSetup(sourceId)
    const inCategory = (category: string): PlanningStatus[] =>
      planningStatuses.nodes.filter((one) => one.category.name === category)
    const started = inCategory('Started')
    const found = {
      todo: inCategory('Planned')[0],
      'in-progress': started.find((one) => !isReview(one)),
      'in-review': started.find((one) => isReview(one)),
      done: inCategory('Completed')[0],
    }[to]
    if (!found) {
      // Someone may add one now.
      setups.delete(sourceId)
      throw new Refusal(
        `${nameOfRepository(sourceId)} has no status in GitHub for “${STATUS_LABELS[to]}”.`,
      )
    }
    return found.id
  }

  /**
   * GitHub can have several statuses for one of the five here, such as Backlog and Todo. So this is
   * the one that each issue had, by its id, for when it goes back.
   */
  const before = new Map<string, Partial<Record<Status, string>>>()
  const remember = (issue: GithubIssue): void => {
    if (!issue.status) {
      return
    }
    const id = idOf(issue)
    before.set(id, { ...before.get(id), [statusOf(issue)]: issue.status.id })
  }
  /** The same for the projects that someone delivers here, and for whatever someone cancels here. */
  const delivered = new Map<string, string>()
  const canceled = new Map<string, string>()
  const statusIdFor = async (issue: GithubIssue, to: Status): Promise<string> => {
    // The label says that it is blocked, so it keeps the status it has.
    if (to === 'blocked' && issue.state === 'OPEN' && issue.status) {
      return issue.status.id
    }
    return (
      before.get(idOf(issue))?.[to] ??
      (await statusId(repositoryOf(issue), to === 'blocked' ? 'in-progress' : to))
    )
  }

  /** By their id. */
  const people = new Map<string, Person>()
  const meet = (users: readonly User[]): Person[] => {
    const met = users.map((user) => personFrom(user))
    for (const person of met) {
      people.set(person.id, person)
    }
    return met
  }
  const search = async (repository: string, text: string): Promise<User[]> => {
    const { assignableUsers } = await ask<{ assignableUsers: { nodes: User[] } }>(
      repository,
      PEOPLE,
      {
        text,
      },
    )
    return assignableUsers.nodes
  }
  /**
   * Who can get an issue, and where: "repository person", or "issue person" for someone who had that
   * one. Someone who only commented on an issue can get that one, and no other.
   */
  const access = new Set<string>()
  /**
   * GitHub says nothing when it cannot assign someone, and takes away the person who had the issue.
   * So this has to know before.
   */
  const assignees = async (
    sourceId: string,
    id: string | null,
    issue?: GithubIssue,
  ): Promise<string[]> => {
    if (id === null) {
      return []
    }
    const both = `${sourceId} ${id}`
    if (!access.has(both) && !(issue && access.has(`${idOf(issue)} ${id}`))) {
      let person = people.get(id)
      if (!person) {
        const { node } = await send<{ node: Omit<User, 'id'> | null }>(LOGIN, { id })
        ;[person] = node ? meet([{ ...node, id }]) : []
      }
      const repository = nameOfRepository(sourceId)
      const found = person ? await search(repository, person.handle ?? '') : []
      if (found.every((user) => user.id !== id)) {
        const href = sources.find((source) => source.id === sourceId)?.addPeopleUrl ?? null
        throw new Refusal(
          `${person?.name ?? 'This person'} has no access to ${repository}, so they cannot get work there.`,
          href === null ? undefined : { text: 'Give them access', href },
        )
      }
      access.add(both)
    }
    return [id]
  }

  const create = async (sourceId: string, input: Record<string, unknown>): Promise<GithubIssue> => {
    const { id: repositoryId } = await getSetup(sourceId)
    const { createIssue } = await send<{ createIssue: { issue: GithubIssue } }>(CREATE, {
      input: { repositoryId, statusId: await statusId(sourceId, 'todo'), ...input },
    })
    return keep(createIssue.issue)
  }
  const update = async (
    issue: GithubIssue,
    input: Record<string, unknown>,
  ): Promise<GithubIssue> => {
    const { updateIssue } = await send<{ updateIssue: { issue: GithubIssue } }>(UPDATE, {
      input: { id: issue.id, ...input },
    })
    return keep(updateIssue.issue)
  }
  const saveDates = async (issue: GithubIssue, fields: ProjectDates[string]): Promise<void> => {
    const [dates, history] = await Promise.all([savedDates.load(), savedHistory.load()])
    const id = idOf(issue)
    const { startOn, ...others } = { ...dates[id], ...fields }
    // Without a start, it starts when someone starts it in GitHub. When that has happened, someone
    // can still say here that it has not.
    const isChosen = startOn !== undefined && (startOn ?? startedOn(issue, history)) !== null
    await savedDates.save({
      ...dates,
      [id]: isChosen ? { ...others, startOn } : others,
    })
    isFresh = true
  }

  const saveWithImages = async (
    issue: GithubIssue,
    part: 'comment' | 'description',
    text: string,
    images: readonly NewImage[],
  ): Promise<void> => {
    const large = images.find(({ file }) => file.size > MAX_IMAGE_MB * 1024 * 1024)
    if (large) {
      throw new Refusal(
        `“${large.file.name}” is larger than the ${MAX_IMAGE_MB} MB that GitHub takes.`,
      )
    }
    const files = images.map(({ address, file }, index) => {
      const [, kind = 'png'] = /^image\/([a-z]+)/u.exec(file.type) ?? []
      return { address, file, name: `image-${index + 1}.${kind}` }
    })
    const named = files.reduce(
      (all, { address, name }) => all.replaceAll(address, () => `./${name}`),
      text,
    )
    const { number, repository } = issue
    return attach({ repo: repository.nameWithOwner, number, part, text: named }, files)
  }

  const saveImages = async (
    issue: GithubIssue,
    description: string | undefined,
    images: readonly NewImage[],
  ): Promise<void> => {
    if (description === undefined || images.length === 0) {
      return
    }
    await saveWithImages(issue, 'description', description, images)
    // The copy does not have the new addresses.
    isFresh = false
  }

  return {
    ...GITHUB,
    load: async () => {
      const repos = await savedRepos.load()
      const isOther =
        repos.length !== sources.length || repos.some(({ id }, index) => id !== sources[index]?.id)
      if (isOther || now().getTime() - readAllAt > READ_ALL_MS) {
        await readAll(repos)
      } else if (!isFresh) {
        await readChanges(repos)
      }
      isFresh = false

      const issues = [...copy.values()].filter((issue) => !isLeftOut(issue))
      // The oldest first, whichever repository they are in.
      const projects = issues
        .filter((issue) => isProject(issue))
        .toSorted((one, other) => one.createdAt.localeCompare(other.createdAt))
      const projectIds = new Set(projects.map((issue) => idOf(issue)))
      type Work = { issue: GithubIssue; projectId: string | null }
      const work = issues.flatMap((issue): Work | Work[] => {
        if (projectIds.has(idOf(issue))) {
          return []
        }
        const parentId = issue.parent && idOf(issue.parent)
        if (parentId !== null && projectIds.has(parentId)) {
          return { issue, projectId: parentId }
        }
        // Work of a project that is canceled, or that is not here, did not come in from outside.
        const parent = (parentId === null ? undefined : copy.get(parentId)) ?? issue.parent
        const { labels = { nodes: [] } } = parent ?? {}
        const isOfProject = hasLabel({ labels }, PROJECT)
        return !isOfProject && isSupport(issue) ? { issue, projectId: null } : []
      })
      const all = [...projects, ...work.map(({ issue }) => issue)]
      const [history, dates] = await Promise.all([recordHistory(all), savedDates.load()])
      for (const issue of all) {
        const assignee = assigneeOf(issue)
        if (assignee !== null) {
          access.add(`${idOf(issue)} ${assignee}`)
        }
      }
      const met = meet(all.flatMap(({ assignees: { nodes } }) => nodes))
      const keyOf = getKeyOf()
      return {
        projects: projects.map((project) => projectFrom(project, keyOf(project), dates, history)),
        issues: work.map(({ issue, projectId }) =>
          issueFrom(issue, keyOf(issue), projectId, history),
        ),
        people: [...new Map(met.map((person) => [person.id, person])).values()],
        sources,
      }
    },
    findPeopleBy: 'Name or GitHub username',
    profileOf: (handle) => {
      const url = `https://github.com/${encodeURIComponent(handle)}`
      return { url, imageUrl: `${url}.png?size=96` }
    },
    findPeople: async (text) => {
      const open = sources.filter(({ isLost }) => !isLost)
      const answers = await Promise.all(
        open.map(async ({ id, name }) => {
          const users = (await unlessLost(search(name, text))) ?? []
          for (const user of users) {
            access.add(`${id} ${user.id}`)
          }
          return meet(users)
        }),
      )
      return [...new Map(answers.flat().map((person) => [person.id, person])).values()]
    },
    createProject: async (sourceId, { title, ownerId, startOn, dueOn }) => {
      const issue = await create(sourceId, {
        title,
        assigneeIds: await assignees(sourceId, ownerId),
        labelIds: [await labelId(sourceId, PROJECT)],
      })
      const dates = { startOn, dueOn }
      await saveDates(issue, dates)
      return projectFrom(issue, getKeyOf()(issue), { [idOf(issue)]: dates }, {})
    },
    updateProject: async (id, { title, description, ownerId, ...dates }, images = []) => {
      const issue = githubIssueWith(id)
      const sourceId = repositoryOf(issue)
      const { finishedOn } = dates
      const isFinished = finishedOn !== undefined && finishedOn !== null
      const isMoved = finishedOn !== undefined && isFinished !== (issue.state === 'CLOSED')
      const input = {
        ...(title !== undefined && { title }),
        ...bodyFor(description, images),
        ...(ownerId !== undefined && {
          assigneeIds: await assignees(sourceId, ownerId, issue),
        }),
        ...(isMoved && {
          statusId: isFinished
            ? await statusId(sourceId, 'done')
            : (delivered.get(id) ?? (await statusId(sourceId, 'in-progress'))),
        }),
      }
      const latest = Object.keys(input).length > 0 ? await update(issue, input) : issue
      if (isMoved && isFinished && issue.status) {
        delivered.set(id, issue.status.id)
      }
      await saveImages(issue, description, images)
      if (Object.keys(dates).length === 0) {
        return
      }
      const closedOn = latest.closedAt === null ? null : toDay(latest.closedAt)
      await saveDates(latest, {
        ...dates,
        ...(finishedOn !== undefined && {
          finishedOn: finishedOn === closedOn ? null : finishedOn,
        }),
      })
    },
    createIssue: async (projectId, { title, assigneeId, sourceId }) => {
      const issue = await create(sourceId, {
        title,
        ...(projectId === null
          ? { labelIds: [await labelId(sourceId, SUPPORT)] }
          : { parentIssueId: githubIssueWith(projectId).id }),
        assigneeIds: await assignees(sourceId, assigneeId),
      })
      return issueFrom(issue, getKeyOf()(issue), projectId, {})
    },
    updateIssue: async (id, { title, description, assigneeId }, images = []) => {
      const issue = githubIssueWith(id)
      const input = {
        ...(title !== undefined && { title }),
        ...bodyFor(description, images),
        ...(assigneeId !== undefined && {
          assigneeIds: await assignees(repositoryOf(issue), assigneeId, issue),
        }),
      }
      if (Object.keys(input).length > 0) {
        await update(issue, input)
      }
      await saveImages(issue, description, images)
    },
    moveIssue: async (id, to) => {
      const issue = githubIssueWith(id)
      const wasBlocked = hasLabel(issue, BLOCKED)
      const isBlocked = to === 'blocked'
      const { updateIssue } = await send<{ updateIssue: { issue: GithubIssue } }>(MOVE, {
        id: issue.id,
        status: await statusIdFor(issue, to),
        labels: isBlocked || wasBlocked ? [await labelId(repositoryOf(issue), BLOCKED)] : [],
        isBlocked,
        wasBlocked: wasBlocked && !isBlocked,
      })
      remember(issue)
      keep(updateIssue.issue)
    },
    setProject: async (id, projectId) => {
      const issue = githubIssueWith(id)
      const parentId = issue.parent && idOf(issue.parent)
      // Support that is the sub-issue of something that is not here.
      const isHere = parentId !== null && copy.has(parentId)
      if (projectId === null && !isHere) {
        return
      }
      const { changed } = await sendUnseen<{ changed: { subIssue: GithubIssue } }>(
        projectId === null ? TAKE_OUT : ADD_TO_PROJECT,
        {
          id: issue.id,
          projectId: githubIssueWith(projectId ?? parentId ?? '').id,
          ...(projectId === null && { labels: [await labelId(repositoryOf(issue), SUPPORT)] }),
        },
      )
      keep(changed.subIssue)
    },
    setBlockedBy: async (id, otherId, isBlocked) => {
      const issue = githubIssueWith(id)
      // GitHub refuses the same one twice.
      if (idsOf(issue.blockedBy).includes(otherId) === isBlocked) {
        return
      }
      const { changed } = await relate(isBlocked ? BLOCK : UNBLOCK, {
        id: issue.id,
        by: githubIssueWith(otherId).id,
      })
      keep(changed.issue)
    },
    setRelated: async (id, otherId, isRelated) => {
      const issue = githubIssueWith(id)
      if (idsOf(issue.relatesTo).includes(otherId) === isRelated) {
        return
      }
      const { changed } = await relate(isRelated ? RELATE : UNRELATE, {
        id: issue.id,
        to: githubIssueWith(otherId).id,
      })
      keep(changed.issue)
      if (changed.relatedIssue) {
        keep(changed.relatedIssue)
      }
    },
    cancel: async (id) => {
      const issue = githubIssueWith(id)
      const { closeIssue } = await send<{ closeIssue: { issue: GithubIssue } }>(CANCEL, {
        id: issue.id,
      })
      if (issue.status) {
        canceled.set(id, issue.status.id)
      }
      keep(closeIssue.issue)
    },
    restore: async (id) => {
      const issue = githubIssueWith(id)
      await update(issue, {
        statusId: canceled.get(id) ?? (await statusId(repositoryOf(issue), 'todo')),
      })
    },
    remove: async (id) => {
      await send(DELETE, { id: githubIssueWith(id).id })
      copy.delete(id)
      const without = ({ nodes }: GithubIssue['blockedBy']): GithubIssue['blockedBy'] => ({
        nodes: nodes.filter((one) => one === null || idOf(one) !== id),
      })
      for (const [key, { blockedBy, relatesTo, ...one }] of copy) {
        copy.set(key, { ...one, blockedBy: without(blockedBy), relatesTo: without(relatesTo) })
      }
      isFresh = true
    },
    loadDetails: async (id, count) => {
      type Found = {
        id: string
        body: string
        bodyHTML: string
        createdAt: string
        viewerDidAuthor: boolean
        viewerCanUpdate: boolean
        author: { login: string; name?: string | null } | null
      }
      const { number, repository, body: description } = githubIssueWith(id)
      type CommentPage = {
        totalCount: number
        pageInfo: { hasPreviousPage: boolean; startCursor: string | null }
        nodes: Found[]
      }
      let comments: Found[] = []
      let page: { bodyHTML: string; comments: CommentPage }
      let startCursor: string | null = null
      do {
        const { issue }: { issue: typeof page } = await ask(repository.nameWithOwner, COMMENTS, {
          number,
          // GitHub gives a hundred at a time.
          count: Math.min(count - comments.length, 100),
          before: startCursor,
        })
        page = issue
        comments = [...page.comments.nodes, ...comments]
        startCursor = page.comments.pageInfo.startCursor
      } while (page.comments.pageInfo.hasPreviousPage && comments.length < count)
      const texts = [{ body: description, bodyHTML: page.bodyHTML }, ...comments]
      return {
        older: page.comments.totalCount - comments.length,
        comments: comments.map(({ id: commentId, author, ...one }) => ({
          id: commentId,
          // GitHub calls someone who is gone a ghost.
          author: author?.name ?? author?.login ?? 'ghost',
          // Only a person has a name there, which can be empty.
          authorHandle: author?.name === undefined ? null : author.login,
          isMine: one.viewerDidAuthor,
          canCheck: one.viewerCanUpdate,
          at: one.createdAt,
          text: one.body,
        })),
        imageUrls: Object.fromEntries(
          texts.flatMap(({ body, bodyHTML }) => imageUrlsIn(body, bodyHTML)),
        ),
        tagged: texts.flatMap(({ bodyHTML }) => taggedIn(bodyHTML)),
      }
    },
    addComment: async (id, text, images = []) => {
      const issue = githubIssueWith(id)
      if (images.length > 0) {
        await saveWithImages(issue, 'comment', text, images)
      } else {
        await send(COMMENT, { input: { subjectId: issue.id, body: text } })
      }
    },
    updateComment: async (_, id, text) => {
      await send(EDIT_COMMENT, { input: { id, body: text } })
    },
  }
}
