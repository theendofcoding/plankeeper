/** A `PlanStore` over anything that can keep a few lists, such as memory or a file. */
import { type PlanEntry, withEntries } from '../core/history.ts'
import {
  defaultPlan,
  type Member,
  type Person,
  type ProjectPlan,
  type StoredPeriod,
  type Team,
} from '../core/model.ts'
import { defaultMember } from '../core/team.ts'
import type { PlanStore } from '../ports.ts'
import { changeOne, replaceBy } from './lists.ts'

export type Plans = {
  teams: Team[]
  /** Everyone who was ever on a team. */
  people: Person[]
  periods: StoredPeriod[]
  plans: ProjectPlan[]
}

export const createPlanStore = ({
  load,
  update,
  loadHistory,
  updateHistory,
}: {
  load: () => Promise<Plans>
  /** Rejects when `change` throws, or when nothing was kept. */
  update: (change: (now: Plans) => Partial<Plans>) => Promise<void>
  /** Apart, because it only grows, and most changes do not need it. */
  loadHistory: () => Promise<PlanEntry[]>
  updateHistory: (change: (now: PlanEntry[]) => PlanEntry[]) => Promise<void>
}): PlanStore => {
  const updateTeam = async (id: string, fields: (team: Team) => Partial<Team>): Promise<void> =>
    update(({ teams }) => ({ teams: changeOne(teams, (one) => one.id === id, fields) }))
  const updatePeriod = async (
    id: string,
    fields: (period: StoredPeriod) => Partial<StoredPeriod>,
  ): Promise<void> =>
    update(({ periods }) => ({ periods: changeOne(periods, (one) => one.id === id, fields) }))
  const updatePlan = async (
    projectId: string,
    fields: (plan: ProjectPlan) => Partial<ProjectPlan>,
  ): Promise<void> =>
    update(({ plans }) => {
      const isSame = (one: ProjectPlan): boolean => one.projectId === projectId
      const current = plans.find((one) => isSame(one)) ?? defaultPlan(projectId)
      return { plans: replaceBy(plans, isSame, { ...current, ...fields(current) }) }
    })

  return {
    load: async () => {
      const [plans, history] = await Promise.all([load(), loadHistory()])
      return { ...plans, history }
    },
    createTeam: async (team) => update(({ teams }) => ({ teams: [...teams, team] })),
    updateTeam: async (id, fields) => updateTeam(id, () => fields),
    createPeriod: async (period) =>
      update(({ periods }) =>
        periods.some((one) => one.id === period.id) ? {} : { periods: [...periods, period] },
      ),
    updatePeriod: async (id, fields) => updatePeriod(id, () => fields),
    addMember: async (teamId, person) =>
      update(({ teams, people }) => ({
        teams: changeOne(
          teams,
          (one) => one.id === teamId,
          ({ members }) =>
            members.some(({ personId }) => personId === person.id)
              ? {}
              : { members: [...members, defaultMember(person.id)] },
        ),
        people: replaceBy(people, ({ id }) => id === person.id, person),
      })),
    saveMember: async (teamId, personId, fields, place) =>
      updateTeam(teamId, ({ members }) => {
        const isSame = (one: Member): boolean => one.personId === personId
        const current = members.find((one) => isSame(one))
        const next = { ...(current ?? defaultMember(personId)), ...fields }
        return {
          members: current
            ? replaceBy(members, isSame, next)
            : members.toSpliced(place ?? members.length, 0, next),
        }
      }),
    removeMember: async (teamId, personId) =>
      updateTeam(teamId, ({ members }) => ({
        members: members.filter((one) => one.personId !== personId),
      })),
    saveTurn: async (periodId, turn) =>
      updatePeriod(periodId, ({ turns }) => ({
        turns: replaceBy(turns, (one) => one.from === turn.from, turn).toSorted((one, other) =>
          one.from.localeCompare(other.from),
        ),
      })),
    updatePlan: async (projectId, fields) => updatePlan(projectId, () => fields),
    setWorksOn: async (projectId, personId, isOn) =>
      updatePlan(projectId, ({ personIds }) => {
        const others = personIds.filter((id) => id !== personId)
        return { personIds: isOn ? [...others, personId] : others }
      }),
    saveHistory: async (entries) => updateHistory((history) => withEntries(history, entries)),
    saveReason: async (projectId, on, reason) =>
      updateHistory((history) =>
        changeOne(
          history,
          (one) => one.projectId === projectId && one.on === on,
          () => ({ reason }),
        ),
      ),
  }
}
