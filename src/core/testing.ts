/** Small pieces of a plan for the tests of the core. */
import { addDays, type Day } from './day.ts'
import {
  defaultPlan,
  type Period,
  type PlannedProject,
  type Project,
  type ProjectPlan,
  type StoredPeriod,
  type Team,
  type WholePlan,
} from './model.ts'
import { DEFAULT_SETTINGS, defaultMember } from './team.ts'

/** A Monday. */
export const TODAY = '2026-03-02'
export const inDays = (days: number): Day => addDays(TODAY, days)

/** What a test can say about a period and its team, all in one place. */
export type Extra = Partial<StoredPeriod & Omit<Team, 'id' | 'name'>>

/** Ten weeks, two people, two projects at once, no buffer, and support only when it has turns. */
export const period = ({
  id = 'p',
  teamId = 't',
  name = 'P',
  startOn = TODAY,
  endOn = inDays(69),
  turns,
  ...team
}: Extra = {}): Period => ({
  id,
  teamId,
  name,
  startOn,
  endOn,
  turns: turns ?? [],
  team: {
    ...DEFAULT_SETTINGS,
    id: teamId,
    name: teamId,
    members: [defaultMember('ana'), defaultMember('tom')],
    bufferShare: 0,
    supportPeople: turns ? 1 : 0,
    ...team,
  },
})

let nextNumber = 1

/** A project that Ana works on from today, without an end date. */
export const planned = (
  project: Partial<Project> = {},
  plan: Partial<ProjectPlan> = {},
  own: Period | null = period(),
): PlannedProject => {
  // Of the same length, because the ids decide between projects with the same rank.
  const id = `E-${String(nextNumber++).padStart(4, '0')}`
  return {
    project: {
      id,
      key: `KEY-${id}`,
      sourceId: 's',
      url: null,
      title: id,
      description: '',
      canDelete: true,
      ownerId: null,
      startOn: TODAY,
      dueOn: null,
      finishedOn: null,
      blockedByIds: [],
      relatedIds: [],
      ...project,
    },
    plan: { ...defaultPlan(id), periodId: own?.id ?? null, personIds: ['ana'], ...plan },
    period: own,
    issues: [],
  }
}

/** What a test can say about a project and its plan, all in one place. */
export type Fields = Partial<
  Project & Pick<ProjectPlan, 'durationWeeks' | 'firmOn' | 'personIds' | 'rank' | 'suggested'>
> & { waitsFor?: readonly PlannedProject[] }

/** A project of one week that nobody has planned. The number in its title is its place in the list. */
export const idea = (
  title: string,
  {
    durationWeeks = 1,
    firmOn = null,
    personIds = [],
    rank = Number(title.replaceAll(/\D/gu, '')),
    suggested = null,
    waitsFor = [],
    ...project
  }: Fields = {},
): PlannedProject =>
  planned(
    { title, startOn: null, blockedByIds: waitsFor.map((one) => one.project.id), ...project },
    { durationWeeks, firmOn, personIds, rank, suggested },
  )

export const wholePlan = (
  own: Period,
  projects: PlannedProject[],
  extra: Partial<WholePlan> = {},
): WholePlan => ({
  periods: [own],
  projects: projects.map((one) => ({
    ...one,
    period: one.period?.id === own.id ? own : one.period,
  })),
  today: TODAY,
  ...extra,
})
