import { useState } from 'react'
import type { Period, Team } from '../core/model.ts'
import { currentPeriod } from '../core/periods.ts'
import { type Grouping, type Screen, slugFor } from './route.ts'
import type { Workspace } from './useWorkspace.ts'

/** The team and period on screen, and how its plan is grouped. */
export type Selection = {
  team: Team
  period: Period
  /** The team's periods, oldest first. */
  periods: Period[]
  by: Grouping
  /** Whose issues the board shows, as in its link. */
  who: string | null
}

type Asked = { teamId?: string | undefined; periodId?: string | undefined }

/** What a link says about the team and the period. */
const askedBy = (screen: Screen, { teams, periods, projects, support }: Workspace): Asked => {
  const { view, slug } = screen
  if (slug === null) {
    return {}
  }
  if (view === 'project' || view === 'issues') {
    const period = projects.find(({ project }) => slugFor(project.id) === slug)?.period
    return { teamId: period?.teamId, periodId: period?.id }
  }
  if (view === 'issue') {
    const period = projects.find(({ issues }) =>
      issues.some(({ id }) => slugFor(id) === slug),
    )?.period
    const assigneeId = support.find(({ id }) => slugFor(id) === slug)?.assigneeId
    const [team, ...others] = teams.filter(({ members }) =>
      members.some(({ personId }) => personId === assigneeId),
    )
    const supportTeam = others.length === 0 ? team : undefined
    return { teamId: period?.teamId ?? supportTeam?.id, periodId: period?.id }
  }
  const period =
    view === 'plan' || view === 'changes' || view === 'report'
      ? periods.find(({ id }) => slugFor(id) === slug)
      : undefined
  if (period) {
    return { teamId: period.teamId, periodId: period.id }
  }
  // A period that is gone still says which team it was for. The longest name is the closest one.
  const [team] = teams
    .filter(({ id }) => `${slug}-`.startsWith(`${slugFor(id)}-`))
    .toSorted((one, other) => other.id.length - one.id.length)
  return { teamId: team?.id }
}

/**
 * Follows the link. What a link does not say stays as it was: someone who plans the next quarter, and
 * opens the Team screen in between, comes back to the next quarter. `null` when there is no team yet.
 */
export const useSelection = (screen: Screen, workspace: Workspace): Selection | null => {
  const { teams, periods: all, today } = workspace
  const [last, setLast] = useState<Asked & Pick<Selection, 'by' | 'who'>>({
    by: 'priority',
    who: null,
  })
  const asked = askedBy(screen, workspace)
  const isPlan = screen.view === 'plan'
  const by = isPlan ? screen.by : last.by
  const team = teams.find(({ id }) => id === (asked.teamId ?? last.teamId)) ?? teams[0]
  const isBoard = screen.view === 'board' || screen.view === 'issues'
  const lastWho = team?.id === last.teamId ? last.who : null
  const who = isBoard ? screen.who : lastWho
  // Someone who looks for an issue that nobody has comes back to their own board.
  const nextWho = isBoard ? (screen.taker ?? who) : who
  const periods = all.filter(({ teamId }) => teamId === team?.id)
  const periodId = asked.periodId ?? (isPlan ? undefined : last.periodId)
  const period = periods.find(({ id }) => id === periodId) ?? currentPeriod(periods, today)
  if (
    last.teamId !== team?.id ||
    last.periodId !== period?.id ||
    last.by !== by ||
    last.who !== nextWho
  ) {
    setLast({ teamId: team?.id, periodId: period?.id, by, who: nextWho })
  }
  return team && period ? { team, period, periods, by, who } : null
}
