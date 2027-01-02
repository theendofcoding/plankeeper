/** Finds people in the tracker, and adds them to a team. */
import type { ReactElement } from 'react'
import { type Person, shortName, type Team } from '../core/model.ts'
import { Finder } from './Finder.tsx'
import { listOf, peopleCount } from './parts.tsx'
import type { Workspace } from './useWorkspace.ts'

/** People with work in the tracker who are not on this team yet, those with the most first. */
const suggestedFor = (team: Team, { projects, support, people }: Workspace): Person[] => {
  const counts = new Map<string, number>()
  const all = [
    ...projects.map(({ project, issues }) => [
      project.ownerId,
      ...issues.map(({ assigneeId }) => assigneeId),
    ]),
    support.map(({ assigneeId }) => assigneeId),
  ]
  for (const some of all) {
    const ids = new Set(some)
    for (const id of ids) {
      if (id !== null) {
        counts.set(id, (counts.get(id) ?? 0) + 1)
      }
    }
  }
  const countOf = ({ id }: Person): number => counts.get(id) ?? 0
  return people
    .filter((one) => countOf(one) > 0 && team.members.every(({ personId }) => personId !== one.id))
    .toSorted((one, other) => countOf(other) - countOf(one))
}

export const PersonFinder = ({
  team,
  workspace,
}: {
  team: Team
  workspace: Workspace
}): ReactElement => {
  const { tracker, planStore, run, teams, sources, sourceStore } = workspace
  const isOn = (one: Team, person: Person): boolean =>
    one.members.some(({ personId }) => personId === person.id)
  const [only] = sources.length === 1 ? sources : []
  const names = sources.map(({ name }) => name)
  /** Where someone who is missing gets access. */
  const help = sources.flatMap(({ name, addPeopleUrl: href }) =>
    href === null ? [] : { text: `Give access to ${shortName(name, names)}`, href },
  )
  return (
    <Finder
      label="Add someone"
      name="who"
      placeholder={tracker.findPeopleBy}
      things="People"
      suggested={suggestedFor(team, workspace)}
      suggestedTitle="Already have work in your tracker"
      find={async (text) => tracker.findPeople(text)}
      show={(person) => {
        const others = teams.filter((one) => one.id !== team.id && isOn(one, person))
        const alsoOn = `Also on ${listOf(others.map(({ name }) => name))}`
        return {
          name: person.name,
          // Without a name of their own, their name already is the username.
          detail: person.handle === person.name ? null : person.handle,
          note: isOn(team, person) ? 'Already on the team' : others.length > 0 ? alsoOn : null,
        }
      }}
      isAdded={(person) => isOn(team, person)}
      countText={peopleCount}
      nobodyText={(text) =>
        `No one with access to ${only?.name ?? `your ${sourceStore.many}`} matches “${text}”.${help.length === 0 ? ` A ${sourceStore.one} admin can let them in.` : ' Someone you invited has to accept first.'}`
      }
      help={help}
      failedText="The search did not work."
      onAdd={(person) => {
        void run(async () => planStore.addMember(team.id, person), {
          notice: {
            text: `Added ${person.name} to ${team.name}.`,
            undo: async () => run(async () => planStore.removeMember(team.id, person.id)),
          },
        })
      }}
    />
  )
}
