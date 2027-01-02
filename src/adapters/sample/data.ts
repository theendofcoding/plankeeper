/** A fictional company with two teams. Dates follow today, so the demo is always mid-period. */
import { addDays, type Day, isWorkday, type Span } from '../../core/day.ts'
import type { PlanEntry } from '../../core/history.ts'
import {
  type Comment,
  type Issue,
  type Member,
  type Person,
  plain,
  type Project,
  type ProjectPlan,
  type Source,
  type Status,
  type StoredPeriod,
  type Team,
} from '../../core/model.ts'
import type { Linked } from '../../core/relations.ts'
import { DEFAULT_SETTINGS, defaultMember } from '../../core/team.ts'

/**
 * Everyone in the tracker of the company. The first person is the viewer. The sample below refers to
 * people by their place in this list, and nobody after Mina is on a team.
 */
export const PEOPLE: Person[] = [
  'Priya Nair',
  'Marc Tremblay',
  'Ana Souza',
  'Tom Becker',
  'Wei Chen',
  'Leo Martin',
  'Sara Haddad',
  'Jonas Berg',
  'Mina Park',
  'Ana Lindqvist',
  'Omar Farouk',
  'Julia Novak',
  'Tomás Rivera',
  'Grace Okafor',
  'Henrik Dahl',
  'Yuki Tanaka',
  'Elena Petrova',
  'Sam Whitfield',
  'Fatima Zahra',
  'Lucas Moreau',
  'Ingrid Solberg',
  'Daniel Cohen',
  'Amara Diallo',
  'Victor Santos',
  'Nora Fitzgerald',
  'Rahul Mehta',
  'Chloe Bennett',
  'Mateo Vargas',
  'Hannah Weiss',
  'Kofi Mensah',
  'Isabel Romero',
  'Ben Carter',
  'Li Na Zhou',
].map((name, index) => ({
  id: `person-${index}`,
  name,
  handle: plain(name).replaceAll(' ', '-'),
}))

/** The mobile team has its own. The last two are there to add. */
export const SOURCES: Source[] = ['web-app', 'mobile-app', 'website', 'data-platform'].map(
  (name) => ({ id: name, name: `acme/${name}`, url: null, addPeopleUrl: null, isLost: false }),
)

export const sourceIdOf = (id: string): string => id.slice(0, id.lastIndexOf('-'))
/** The id of a project or an issue, and what people see. */
export const namesFor = (sourceId: string, number: number): { id: string; key: string } => ({
  id: `${sourceId}-${number}`,
  key: `${sourceId}#${number}`,
})

const personId = (index: number): string => {
  const person = PEOPLE[index]
  if (!person) {
    throw new Error(`The sample data has no person ${index}`)
  }
  return person.id
}

type SampleIssue = {
  title: string
  description?: string
  who?: number
  /** Days are counted from today. Negative is in the past. */
  created?: number
  moves?: [day: number, to: Status][]
  comments?: SampleComment[]
  /** The title of an issue that comes before it in this list. */
  blockedBy?: string
  relatedTo?: string
}

type SampleComment = [day: number, time: string, who: number, text: string]

type SampleProject = {
  title: string
  description?: string
  comments?: SampleComment[]
  owner: number | null
  /** Who works on it. */
  on?: number[]
  start: number | null
  due: number | null
  finished?: number
  period: 'core-7' | 'core-8' | 'mobile-4' | null
  /** In weeks, without the buffer. */
  duration: number | null
  isFirm?: boolean
  /** The title of a project that comes before it in this list. */
  blockedBy?: string
  relatedTo?: string
  /** When it is not the one of its team. */
  source?: string
  /** When it came into the plan, if that was after the start. */
  plannedOn?: number
  /** What was different before someone changed the plan on a day, oldest first. */
  changes?: SampleChange[]
  issues: SampleIssue[]
}

type SampleChange = {
  on: number
  was: Partial<Pick<SampleProject, 'start' | 'due' | 'period'>> & { rank?: number; who?: number[] }
  reason?: string
}

const doneOn = (started: number, finished: number): [number, Status][] => [
  [started, 'in-progress'],
  [finished, 'done'],
]

const PROJECTS: SampleProject[] = [
  {
    title: 'Security audit export',
    description: [
      'Customers with an auditor can export who did what, without asking us.',
      '',
      '**Done means** that the auditor of our first customer has accepted a file.',
      '',
      'Left out for now: exports by API, and a file for each department.',
      '',
      '## Why now',
      '',
      'Two customers have an audit in the first quarter. Today, someone from support puts their file together by hand, and that takes a day each time.',
      '',
      '## What is in the file',
      '',
      '- Who got access, and who lost it',
      '- Who changed a permission, and what it was before',
      '- Every sign-in, with the day and the time',
      '- Every export of data, with how many rows it had',
      '',
      '## What we agreed with the auditor',
      '',
      '1. One file for each month, for the last twelve months.',
      '2. No names or email addresses, only roles.',
      '3. They look at a first file before we build the rest.',
    ].join('\n'),
    comments: [
      [-33, '09:12', 1, 'I asked the auditor for an example of a file that they accepted before.'],
      [-32, '16:40', 0, 'Good idea. Can they also say what was wrong with the ones they refused?'],
      [-27, '11:03', 1, 'Mostly missing sign-ins, and files that were too big to open.'],
      [
        -21,
        '13:55',
        3,
        'The biggest customer has about 40,000 rows for each month. That still opens.',
      ],
      [
        -14,
        '10:31',
        4,
        'Access logs are in. The date range follows the time zone of the customer.',
      ],
      [
        -9,
        '15:18',
        3,
        'Without names, two people with the same role look like one. Is that a problem?',
      ],
      [-8, '09:47', 1, 'Not for the auditor. They only check that the role was allowed to do it.'],
      [-6, '10:05', 1, 'The auditor needs two weeks to look at a file, so the format comes first.'],
      [-5, '14:20', 0, '@marc-tremblay Then let us send them a first file this week.'],
    ],
    owner: 1,
    on: [1, 3],
    start: -34,
    due: 12,
    period: 'core-7',
    duration: 5,
    isFirm: true,
    changes: [
      { on: -30, was: { rank: 2.5, due: 5 }, reason: 'A customer needs it for their own audit.' },
      { on: -12, was: { due: 5 }, reason: 'The auditor asked for one more file format.' },
    ],
    issues: [
      {
        title: 'List the evidence the auditor asks for',
        who: 1,
        moves: doneOn(-34, -31),
      },
      {
        title: 'Record who changed which permission',
        who: 3,
        moves: doneOn(-31, -20),
      },
      {
        title: 'Export access logs for a date range',
        who: 4,
        moves: doneOn(-28, -14),
      },
      {
        title: 'Remove personal data from exports',
        who: 3,
        description: [
          'The auditor gets the export, so it must not say **who** did something, only which role they have.',
          '',
          '- [x] Names and email addresses',
          '- [x] IP addresses',
          '- [ ] Free text, such as the reason for a change',
          '',
          'Use the rules in `privacy/masks.yaml`. The [guide of the auditor](https://example.com/audit) lists every field.',
        ].join('\n'),
        moves: [
          [-13, 'in-progress'],
          [-3, 'in-review'],
        ],
        comments: [
          [
            -3,
            '16:42',
            3,
            'Ready for review. Please check:\n\n- [x] the masking rules for **shared accounts**\n- [ ] the export of last year',
          ],
          [-2, '09:15', 0, '@tom-becker Will do. Is `support@` one of them?'],
        ],
      },
      {
        title: 'Get the auditor to approve the format',
        who: 1,
        moves: [
          [-9, 'in-progress'],
          [-5, 'blocked'],
        ],
        comments: [[-5, '11:30', 1, 'Waiting for their reply. They promised one this week.']],
      },
      {
        title: 'Schedule a weekly export',
        who: 4,
        relatedTo: 'Export access logs for a date range',
        moves: [[-4, 'in-progress']],
      },
      {
        title: 'Test the export with a full year of data',
        created: -12,
        blockedBy: 'Remove personal data from exports',
      },
      {
        title: 'Write the guide for the support team',
        created: -9,
        blockedBy: 'Get the auditor to approve the format',
      },
    ],
  },
  {
    title: 'Team invitations without support',
    description:
      'Admins invite their own team. Today they write to support, and wait a day for each person.',
    owner: 0,
    on: [0],
    start: -24,
    due: 14,
    period: 'core-7',
    duration: 4.5,
    issues: [
      { title: 'Invite people by email', who: 0, moves: doneOn(-24, -19) },
      { title: 'Choose a role when inviting', who: 2, moves: doneOn(-22, -16) },
      { title: 'Resend an invitation', who: 0, moves: doneOn(-15, -13) },
      { title: 'Cancel a pending invitation', who: 2, moves: doneOn(-14, -10) },
      { title: 'Expire invitations after 14 days', who: 0, moves: doneOn(-9, -6) },
      { title: 'Show who invited each person', who: 2, moves: doneOn(-6, -2) },
      {
        title: 'Limit invitations per day',
        who: 0,
        moves: [
          [-3, 'in-progress'],
          [-1, 'in-review'],
        ],
      },
      {
        title: 'Invite a whole company domain',
        who: 2,
        moves: [[-1, 'in-progress']],
        description: [
          'Admins can let anyone with a company email address join.',
          '',
          'What it needs:',
          '- a list of domains in the settings',
          '- a check that the company owns the domain',
          '- a message to the admins when someone joins',
          '',
          'Personal addresses, such as those of free mail services, are never allowed.',
        ].join('\n'),
      },
      { title: 'Update the help page', created: -10 },
    ],
  },
  {
    title: 'Search that forgives typos',
    owner: 2,
    on: [2],
    start: -27,
    due: null,
    period: 'core-7',
    duration: 4,
    changes: [{ on: -3, was: { who: [2, 3] } }],
    issues: [
      { title: 'Collect searches with no results', who: 2, moves: doneOn(-27, -23) },
      { title: 'Match words with one wrong letter', who: 4, moves: doneOn(-22, -15) },
      { title: 'Rank exact matches first', who: 4, moves: doneOn(-15, -11) },
      {
        title: 'Suggest a spelling',
        who: 2,
        moves: [[-10, 'in-progress']],
        comments: [[-9, '14:08', 2, 'Paused to help with the audit export.']],
      },
      { title: 'Compare results before and after' },
      { title: 'Release to 10% of customers' },
    ],
  },
  {
    title: 'File uploads on the new storage',
    owner: 4,
    on: [4],
    start: -13,
    due: 30,
    period: 'core-7',
    duration: 5,
    changes: [{ on: -5, was: { due: 23 }, reason: 'Large customers have to move one at a time.' }],
    issues: [
      { title: 'Write new files to both places', who: 4, moves: doneOn(-13, -6) },
      { title: 'Copy existing files', who: 3, moves: [[-5, 'in-progress']] },
      { title: 'Compare both copies every night', who: 4, moves: [[-4, 'in-progress']] },
      { title: 'Read from the new storage', blockedBy: 'Compare both copies every night' },
      { title: 'Move large customers one at a time' },
      { title: 'Tell customers about the new limits' },
      { title: 'Stop writing to the old storage' },
      { title: 'Delete the old copies' },
      { title: 'Keep old download links working', created: -5 },
      { title: 'Handle files with the same name', created: -3 },
    ],
  },
  {
    title: 'New billing emails',
    owner: 0,
    on: [0, 2],
    start: -44,
    due: -22,
    finished: -21,
    period: 'core-7',
    duration: 2.5,
    issues: [
      { title: 'Rewrite the receipt', who: 0, moves: doneOn(-44, -38) },
      { title: 'Warn before a card expires', who: 2, moves: doneOn(-40, -33) },
      { title: 'Explain a failed payment', who: 0, moves: doneOn(-37, -30) },
      { title: 'Translate into French', who: 1, moves: doneOn(-31, -24) },
      { title: 'Release to all customers', who: 0, moves: doneOn(-23, -21) },
    ],
  },
  {
    title: 'Sign in with a passkey',
    owner: 3,
    on: [3],
    start: 14,
    due: 38,
    period: 'core-7',
    duration: 3,
    changes: [{ on: -5, was: { start: 7, due: 31 } }],
    issues: [
      { title: 'Create a passkey from settings' },
      { title: 'Sign in with a passkey' },
      { title: 'Recover an account without one' },
    ],
  },
  {
    title: 'Import from spreadsheets',
    owner: 2,
    start: null,
    due: null,
    period: 'core-7',
    duration: 4,
    issues: [],
  },
  {
    title: 'Activity history for admins',
    blockedBy: 'Team invitations without support',
    owner: null,
    start: null,
    due: null,
    period: 'core-7',
    duration: 3,
    issues: [],
  },
  {
    title: 'Sharing outside the company',
    owner: 1,
    start: null,
    due: null,
    period: 'core-8',
    duration: 6,
    changes: [
      { on: -2, was: { period: 'core-7' }, reason: 'It does not fit next to the new storage.' },
    ],
    issues: [],
  },
  {
    title: 'Dark mode for reports',
    owner: 0,
    start: null,
    due: null,
    period: null,
    duration: 1,
    issues: [],
  },
  {
    title: 'Import from other tools',
    relatedTo: 'Import from spreadsheets',
    owner: 4,
    start: null,
    due: null,
    period: 'core-7',
    duration: 8,
    plannedOn: -4,
    issues: [],
  },
  {
    title: 'Offline access on phones',
    owner: 6,
    on: [6, 7],
    start: -16,
    due: 20,
    period: 'mobile-4',
    duration: 4,
    issues: [
      { title: 'Keep the last 30 days on the phone', who: 6, moves: doneOn(-16, -9) },
      { title: 'Show what is not synced yet', who: 7, moves: doneOn(-12, -4) },
      { title: 'Sync when the phone is back online', who: 6, moves: [[-8, 'in-progress']] },
      { title: 'Choose between two edits of the same item', who: 7, moves: [[-3, 'in-progress']] },
      { title: 'Test with a slow connection' },
    ],
  },
  {
    title: 'Faster start of the app',
    owner: 7,
    on: [8],
    start: -10,
    due: 3,
    period: 'mobile-4',
    duration: 1.5,
    changes: [{ on: -4, was: { due: -3 } }],
    issues: [
      { title: 'Measure the start on old phones', who: 8, moves: doneOn(-10, -6) },
      { title: 'Load the news after the first screen', who: 8, moves: doneOn(-6, -1) },
      { title: 'Shrink the pictures', who: 8, moves: [[-1, 'in-progress']] },
    ],
  },
  {
    title: 'Prices that explain themselves',
    owner: null,
    start: null,
    due: null,
    period: null,
    duration: 2,
    source: 'website',
    issues: [{ title: 'Compare the plans side by side' }, { title: 'Answer the top questions' }],
  },
]

/** Work that came in and belongs to no project, for the team with a support rotation. */
const SUPPORT: SampleIssue[] = [
  {
    title: 'Invoice shows the old company name',
    created: -1,
    description: 'A customer moved to a new legal entity last week. Their invoices have to follow.',
  },
  { title: 'Customer cannot open an export from last year', created: 0 },
  {
    title: 'Reset link expires too early',
    who: 0,
    created: -3,
    moves: [[-1, 'in-progress']],
    comments: [[-1, '15:20', 0, 'The mail server of this customer holds messages for an hour.']],
  },
  {
    title: 'Two accounts with the same email address',
    who: 0,
    created: -4,
    moves: [
      [-3, 'in-progress'],
      [-2, 'blocked'],
    ],
    comments: [[-2, '10:12', 0, 'Waiting for the customer to say which one they want to keep.']],
  },
  { title: 'Wrong time zone in a report', who: 0, created: -5, moves: doneOn(-4, -2) },
]

/** Canceled, so only the history still has it. */
const CANCELED = {
  title: 'Logo of the customer on invoices',
  on: -4,
  reason: 'Only one asked for it.',
}
/** When the history starts. */
const KNOWN_FROM = -42

const member = (person: number, own: Partial<Omit<Member, 'personId'>> = {}): Member => ({
  ...defaultMember(personId(person)),
  ...own,
})

export type SampleData = {
  history: PlanEntry[]
  projects: Project[]
  issues: Issue[]
  teams: Team[]
  periods: StoredPeriod[]
  plans: ProjectPlan[]
  /** By the id of their project or issue. */
  comments: Record<string, Comment[]>
}

/** From titles to ids. A link is on both sides, so the one from before gets it too. */
const relationsOf = (
  id: string,
  { blockedBy, relatedTo }: Pick<SampleIssue, 'blockedBy' | 'relatedTo'>,
  before: readonly (Issue | Project)[],
): Omit<Linked, 'id'> => {
  const related = before.filter(({ title }) => title === relatedTo)
  for (const one of related) {
    one.relatedIds.push(id)
  }
  return {
    blockedByIds: before.filter(({ title }) => title === blockedBy).map((one) => one.id),
    relatedIds: related.map((one) => one.id),
  }
}

export const createSampleData = (today: Day): SampleData => {
  const day = (offset: number): Day => addDays(today, offset)
  /** Work starts and ends on working days, whatever day of the week it is today. */
  const workday = (offset: number): Day => {
    const found = day(offset)
    return isWorkday(found) ? found : workday(offset - 1)
  }
  const span = (from: number, to: number): Span => ({
    from: day(from),
    to: day(to),
  })
  /** Leo has just joined: one project at a time, and no support yet. */
  const coreTeam = [
    member(0),
    member(1, { timeOff: [span(20, 29)] }),
    member(2),
    member(3),
    member(4, { timeOff: [span(16, 24)] }),
    member(5, { projectsAtOnce: 1, takesTurns: false }),
  ]

  const data: SampleData = {
    projects: [],
    issues: [],
    teams: [
      {
        ...DEFAULT_SETTINGS,
        id: 'core',
        name: 'Core team',
        members: coreTeam,
        periodLength: { count: 91, unit: 'day' },
      },
      {
        ...DEFAULT_SETTINGS,
        id: 'mobile',
        name: 'Mobile team',
        members: [6, 7, 8].map((person) => member(person)),
        periodLength: { count: 42, unit: 'day' },
        supportPeople: 0,
      },
    ],
    periods: [
      {
        id: 'core-7',
        teamId: 'core',
        name: 'Cycle 7',
        startOn: day(-47),
        endOn: day(43),
        turns: [
          { ...span(-47, -34), personIds: [personId(1)] },
          { ...span(-33, -20), personIds: [personId(4)] },
          { ...span(-19, -6), personIds: [personId(3)] },
          { ...span(-5, 8), personIds: [personId(0)] },
        ],
      },
      {
        id: 'core-8',
        teamId: 'core',
        name: 'Cycle 8',
        startOn: day(44),
        endOn: day(134),
        turns: [],
      },
      {
        id: 'mobile-4',
        teamId: 'mobile',
        name: 'Cycle 4',
        startOn: day(-18),
        endOn: day(23),
        turns: [],
      },
    ],
    plans: [],
    comments: {},
    history: [],
  }

  /** In the time zone of the viewer. */
  const momentOf = (on: Day, time: string): string => new Date(`${on}T${time}`).toISOString()
  const commentsFrom = (comments: readonly SampleComment[] = []): Comment[] =>
    comments.map(([on, time, who, text], index) => ({
      id: `comment-${index}`,
      author: PEOPLE[who]?.name ?? '',
      authorHandle: PEOPLE[who]?.handle ?? null,
      isMine: who === 0,
      canCheck: true,
      at: momentOf(day(on), time),
      text,
    }))

  let nextNumber = 101
  const addIssue = (
    one: SampleIssue,
    sourceId: string,
    projectId: string | null,
    createdOn: Day,
  ): void => {
    const names = namesFor(sourceId, nextNumber++)
    data.issues.push({
      ...names,
      url: null,
      projectId,
      title: one.title,
      description: one.description ?? '',
      canDelete: true,
      assigneeId: one.who === undefined ? null : personId(one.who),
      createdOn,
      createdAt: momentOf(createdOn, '09:30'),
      statusChanges: (one.moves ?? []).map(([on, to]) => ({ on: day(on), to })),
      ...relationsOf(names.id, one, data.issues),
    })
    data.comments[names.id] = commentsFrom(one.comments)
  }

  /** What the tool would have kept, had it been there all along. */
  const historyOf = (
    { period, plannedOn = KNOWN_FROM, changes = [], ...sample }: SampleProject,
    projectId: string,
  ): PlanEntry[] => {
    const issues = data.issues.filter((one) => one.projectId === projectId)
    const first = day(plannedOn)
    const moments = [
      first,
      ...changes.map(({ on }) => day(on)),
      ...issues.map(({ createdOn }) => createdOn),
      ...(sample.finished === undefined ? [] : [day(sample.finished)]),
    ]
    const days = [...new Set(moments)]
      .filter((on) => on >= first)
      .toSorted((one, other) => one.localeCompare(other))
    const rank = data.plans.length
    const isPlanned = period !== null || changes.length > 0
    return (isPlanned ? days : []).map((on) => {
      // Of what was different until a later day, the first one to end counts.
      const was = changes
        .filter((one) => day(one.on) > on)
        .reduceRight<SampleChange['was']>((all, one) => ({ ...all, ...one.was }), {})
      const now = {
        start: sample.start,
        due: sample.due,
        period,
        rank,
        who: sample.on ?? [],
        ...was,
      }
      return {
        projectId,
        on,
        title: sample.title,
        periodId: now.period,
        rank: now.rank,
        startOn: now.start === null ? null : workday(now.start),
        dueOn: now.due === null ? null : workday(now.due),
        finishedOn:
          sample.finished !== undefined && day(sample.finished) <= on ? day(sample.finished) : null,
        personIds: now.who.map((index) => personId(index)),
        issueIds: issues.filter(({ createdOn }) => createdOn <= on).map(({ id }) => id),
        isGone: false,
        reason: changes.find((one) => day(one.on) === on)?.reason ?? '',
      }
    })
  }

  for (const sample of PROJECTS) {
    const sourceId = sample.source ?? (sample.period === 'mobile-4' ? 'mobile-app' : 'web-app')
    const { id: projectId, key } = namesFor(sourceId, nextNumber++)
    data.projects.push({
      id: projectId,
      key,
      url: null,
      sourceId,
      title: sample.title,
      description: sample.description ?? '',
      canDelete: true,
      ownerId: sample.owner === null ? null : personId(sample.owner),
      startOn: sample.start === null ? null : workday(sample.start),
      dueOn: sample.due === null ? null : workday(sample.due),
      finishedOn: sample.finished === undefined ? null : day(sample.finished),
      ...relationsOf(projectId, sample, data.projects),
    })
    data.comments[projectId] = commentsFrom(sample.comments)
    data.plans.push({
      projectId,
      periodId: sample.period,
      personIds: (sample.on ?? []).map((index) => personId(index)),
      rank: data.plans.length + 1,
      durationWeeks: sample.duration,
      firmOn: sample.isFirm === true && sample.due !== null ? workday(sample.due) : null,
      firstDueOn: null,
      leftPeriodIds: [],
      suggested: null,
    })
    for (const one of sample.issues) {
      const createdOn =
        one.created === undefined ? workday(Math.min(sample.start ?? 0, -1)) : day(one.created)
      addIssue(one, sourceId, projectId, createdOn)
    }
    data.history.push(...historyOf(sample, projectId))
  }
  const canceled: PlanEntry = {
    projectId: namesFor('web-app', 100).id,
    on: day(KNOWN_FROM),
    title: CANCELED.title,
    periodId: 'core-7',
    rank: 5.5,
    startOn: null,
    dueOn: null,
    finishedOn: null,
    personIds: [],
    issueIds: [],
    isGone: false,
    reason: '',
  }
  data.history.push(canceled, {
    ...canceled,
    on: day(CANCELED.on),
    isGone: true,
    reason: CANCELED.reason,
  })
  for (const one of SUPPORT) {
    addIssue(one, 'web-app', null, day(one.created ?? 0))
  }
  return data
}
