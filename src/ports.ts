/**
 * The three interfaces between this tool and the outside world. An adapter implements some or all,
 * and nothing else in the code knows which one is in use. README.md explains how to write one.
 *
 * Every change names only what it changes, so two people editing at once do not undo each other's
 * work. A method rejects when nothing was saved, and the screen then tells the person.
 */
import type { Day } from './core/day.ts'
import type { PlanEntry } from './core/history.ts'
import type {
  Comment,
  Issue,
  Member,
  Person,
  Project,
  ProjectPlan,
  Source,
  Status,
  StoredPeriod,
  Team,
  Turn,
} from './core/model.ts'

type IssueFields = Pick<Issue, 'title' | 'description' | 'assigneeId'>
export type ProjectFields = Omit<
  Project,
  'id' | 'key' | 'url' | 'sourceId' | 'canDelete' | 'blockedByIds' | 'relatedIds'
>

/** A change that is not saved, for a reason that someone can do something about. Screens show it. */
export class Refusal extends Error {
  readonly link: { text: string; href: string } | undefined
  constructor(text: string, link?: { text: string; href: string }) {
    super(text)
    this.link = link
  }
}

/** An image that is not in the tracker yet. The text shows it by its address, which only works here. */
export type NewImage = { address: string; file: File }

/** Where issues and projects live: Jira, Linear, GitHub, or sample data. */
export type Tracker = {
  /** What people call it, and its logo: the path of an SVG on a square of 16. */
  name: string
  logo: string
  /**
   * `sources` has every one that someone chose, also a lost one, so that they can remove it. A project
   * of a source comes with all its issues, also those in other sources. Of the support issues, those
   * that were done more than `RECENTLY_DONE_DAYS` ago can be left out.
   *
   * `people` has everyone who has a project or an issue. The teams add the rest, with `findPeople`.
   * Runs again after every change to the tracker, so it has to include each one that was saved. And
   * every minute, for what others changed. An adapter for a slow tracker keeps a copy, and only
   * asks for what is new.
   */
  load: () => Promise<{ projects: Project[]; issues: Issue[]; people: Person[]; sources: Source[] }>
  /** What someone can type to find a person, such as "Name or email address". */
  findPeopleBy: string
  /**
   * The page of the person with this handle, and their picture, or `null` when there is none. A screen
   * asks while it draws, so an adapter that needs a call for this remembers what it has loaded.
   */
  profileOf: (handle: string) => { url: string | null; imageUrl: string | null }
  /** Everyone who can be given an issue in one of the sources and matches this text. */
  findPeople: (text: string) => Promise<Person[]>
  createProject: (sourceId: string, fields: Omit<ProjectFields, 'description'>) => Promise<Project>
  /** Some trackers can only record today as `finishedOn`. */
  updateProject: (
    id: string,
    fields: Partial<ProjectFields>,
    /** Those in the description. The adapter uploads them, and puts their new address in the text. */
    images?: readonly NewImage[],
  ) => Promise<void>
  /** As with a project, rejects with a `Refusal` when the assignee has no access there. */
  createIssue: (
    /** `null` for a support issue. */
    projectId: string | null,
    fields: Pick<IssueFields, 'title' | 'assigneeId'> & { sourceId: string },
  ) => Promise<Issue>
  /** Rejects with a `Refusal` when the new assignee has no access to where the issue lives. */
  updateIssue: (
    id: string,
    fields: Partial<IssueFields>,
    /** Those in the description. The adapter uploads them, and puts their new address in the text. */
    images?: readonly NewImage[],
  ) => Promise<void>
  moveIssue: (id: string, to: Status) => Promise<void>
  /** Gives an issue to another project, or makes it a support issue. It stays in its source. */
  setProject: (id: string, projectId: string | null) => Promise<void>
  /**
   * From here on, `id` can be that of a project too. Says that the other one blocks this one, or not
   * anymore. When that is so already, nothing changes. The screens offer no circle, but a tracker may
   * still refuse one.
   */
  setBlockedBy: (id: string, otherId: string, isBlocked: boolean) => Promise<void>
  /** The same for a link that both have. */
  setRelated: (id: string, otherId: string, isRelated: boolean) => Promise<void>
  /**
   * A canceled one stays in the tracker, and this tool leaves it out. The issues of a canceled
   * project do not change.
   */
  cancel: (id: string) => Promise<void>
  /** Takes back a `cancel`, with the status from before. */
  restore: (id: string) => Promise<void>
  /** For good. Only asked for with `canDelete`. The issues of a deleted project stay in the tracker. */
  remove: (id: string) => Promise<void>
  /**
   * Asked for when someone opens a project or an issue, because most trackers need one call for
   * each, and every minute while it is open. `imageUrls` has where to show an image from, by its
   * address in the text, when that is another place: private images often need an address that soon
   * expires.
   * `tagged` has the handles in the texts that tag someone, without the `@`, written as they are there.
   *
   * `count` is how many comments to give: the newest ones, with the oldest of them first. `older` is
   * how many more there are.
   */
  loadDetails: (
    id: string,
    count: number,
  ) => Promise<{
    comments: Comment[]
    older: number
    imageUrls: Record<string, string>
    tagged: string[]
  }>
  addComment: (id: string, text: string, images?: readonly NewImage[]) => Promise<void>
  /**
   * Without new images, because not every tracker takes them here. Also for a comment of someone
   * else with `canCheck`, when only an item of a checklist is different.
   */
  updateComment: (id: string, commentId: string, text: string) => Promise<void>
}

/** Which places of the tracker this tool looks at. The tracker reads them again after a change. */
export type SourceStore = {
  /** What people call one, and several, such as "repository" and "repositories". */
  one: string
  many: string
  /** How this tool tells what is a project there, and what is an issue. */
  howItWorks: string
  /** What someone can type to find one, such as "Name, or owner/name". */
  findBy: string
  /** What to look at when the search fails. */
  whenItFails: string
  /** Where a project or an issue with this id lives, also when nobody chose that source. */
  sourceIdOf: (id: string) => string
  /** Those that someone can change and that match this text. Without a text, the ones used last. */
  find: (text: string) => Promise<Source[]>
  /** The same one again changes nothing. */
  add: (source: Source) => Promise<void>
  /** What this tool knows about its projects stays, for when someone adds it again. */
  remove: (id: string) => Promise<void>
  /** Those, so that nobody has to search for them. */
  loadRemoved: () => Promise<Source[]>
}

export type PlanFields = Omit<ProjectPlan, 'projectId' | 'personIds'>
export type PeriodFields = Omit<StoredPeriod, 'id' | 'teamId'>
export type TeamFields = Omit<Team, 'id' | 'members'>
export type MemberFields = Omit<Member, 'personId'>

/** Where teams, periods, and the plan of each project live. */
export type PlanStore = {
  /**
   * `people` has everyone who was ever added to a team, as `addMember` was given them. They can be
   * in the plan without any work in the tracker, which then does not name them.
   */
  load: () => Promise<{
    teams: Team[]
    people: Person[]
    periods: StoredPeriod[]
    plans: ProjectPlan[]
    history: PlanEntry[]
  }>
  createTeam: (team: Team) => Promise<void>
  updateTeam: (id: string, fields: Partial<TeamFields>) => Promise<void>
  /** Adds a person with `defaultMember`. */
  addMember: (teamId: string, person: Person) => Promise<void>
  /**
   * Someone who was removed from the team comes back, starting from `defaultMember`, at this place
   * in the list or else at its end.
   */
  saveMember: (
    teamId: string,
    personId: string,
    fields: Partial<MemberFields>,
    place?: number,
  ) => Promise<void>
  removeMember: (teamId: string, personId: string) => Promise<void>
  /** Does nothing when there is one with this id: two people can be the first to use a period. */
  createPeriod: (period: StoredPeriod) => Promise<void>
  updatePeriod: (id: string, fields: Partial<PeriodFields>) => Promise<void>
  /** Creates the turn that starts on this day, or replaces it. */
  saveTurn: (periodId: string, turn: Turn) => Promise<void>
  /** A project without a plan starts from `defaultPlan`. */
  updatePlan: (projectId: string, fields: Partial<PlanFields>) => Promise<void>
  /** Puts one person on a project, or takes them off it. */
  setWorksOn: (projectId: string, personId: string, isOn: boolean) => Promise<void>
  /** An entry of the same project and day takes the place of the other, and keeps its reason. */
  saveHistory: (entries: readonly PlanEntry[]) => Promise<void>
  /** Why the plan of a project changed on a day. An empty text takes the reason away. */
  saveReason: (projectId: string, on: Day, reason: string) => Promise<void>
}

export type Services = {
  tracker: Tracker
  sources: SourceStore
  planStore: PlanStore
  today: () => Day
}
