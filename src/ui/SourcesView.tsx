/** Where the issues come from. */
import { type ReactElement, useEffect, useState } from 'react'
import type { PlannedProject, Source } from '../core/model.ts'
import { projectState } from '../core/planning.ts'
import { isNormalizedError, noThrow } from '../noThrow.ts'
import { Finder } from './Finder.tsx'
import { Dialog, goToNeighbor, hiddenNow, listOf, once, plural, tabFor } from './parts.tsx'
import { elementWithId, focusSoon, HOME_HREF } from './route.ts'
import type { Outcome, Workspace } from './useWorkspace.ts'

/** "2 repositories" */
const countOf = ({ one, many }: Workspace['sourceStore'], count: number): string =>
  `${count} ${count === 1 ? one : many}`

export const sourcesText = ({ sources }: Workspace): string => {
  const lost = sources.filter(({ isLost }) => isLost).length
  return lost === 0 ? 'Sources' : `Sources, ${lost} cannot be read`
}

const addSource = async ({ sourceStore, run }: Workspace, source: Source): Promise<Outcome> =>
  run(async () => sourceStore.add(source), {
    notice: {
      text: `Added ${source.name}.`,
      undo: async () => run(async () => sourceStore.remove(source.id)),
    },
  })

/** The teams with projects on a plan there that nobody can see now. */
const teamsMissing = (workspace: Workspace, { id }: Source): string[] => {
  const { teams, periods, sourceStore } = workspace
  const plans = hiddenNow(workspace).filter(
    ({ projectId }) => sourceStore.sourceIdOf(projectId) === id,
  )
  return teams
    .filter((team) =>
      periods.some(
        (one) => one.teamId === team.id && plans.some((plan) => plan.periodId === one.id),
      ),
    )
    .map(({ name }) => name)
}

const SourceFinder = ({ workspace }: { workspace: Workspace }): ReactElement => {
  const { sources, removed, sourceStore } = workspace
  const { one, findBy, whenItFails } = sourceStore
  /** A tracker can need a moment to read all projects. */
  const [adding, setAdding] = useState<string | null>(null)
  const [latest, setLatest] = useState<Source[] | 'failed' | null>(null)
  useEffect(() => {
    let isCurrent = true
    const show = (next: Source[] | 'failed'): void => {
      if (isCurrent) {
        setLatest(next)
      }
    }
    const findRecent = async (): Promise<void> => {
      const found = await noThrow(async () => sourceStore.find(''))
      if (isNormalizedError(found)) {
        console.error(found.cause)
        show('failed')
        return
      }
      show(found)
    }
    void findRecent()
    return () => {
      isCurrent = false
    }
  }, [sourceStore])
  const isChosen = ({ id }: Source): boolean => sources.some((source) => source.id === id)
  const missing = removed.filter((source) => teamsMissing(workspace, source).length > 0)
  const isMissing = ({ id }: Source): boolean => missing.some((source) => source.id === id)
  return (
    <>
      <Finder
        label={`Add a ${one}`}
        name="source"
        placeholder={adding === null ? findBy : `Adding ${adding}…`}
        things={sourceStore.many}
        suggested={
          Array.isArray(latest)
            ? [...missing, ...latest.filter((source) => !isChosen(source) && !isMissing(source))]
            : latest
        }
        suggestedTitle="Recent"
        find={async (text) => sourceStore.find(text)}
        show={(source) => ({
          name: source.name,
          note: isChosen(source) ? 'Already added' : isMissing(source) ? 'Removed' : null,
        })}
        isAdded={isChosen}
        countText={(count) => countOf(sourceStore, count)}
        nobodyText={(text) =>
          `No ${one} that you can edit matches “${text}”.${text.includes('/') ? '' : ' Try owner/name.'}`
        }
        failedText={whenItFails}
        onAdd={(source) => {
          setAdding(source.name)
          void addSource(workspace, source).then(() => {
            // Not when another one is being added by now.
            setAdding((now) => (now === source.name ? null : now))
          })
        }}
      />
      <p role="status" className="unseen">
        {adding !== null && `Adding ${adding}…`}
      </p>
    </>
  )
}

/** "Search, Sign-in, Reports, and 4 more" */
const firstOf = (names: readonly string[]): string =>
  listOf(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)

/** The plan would only look wrong later, so this says what changes before it does. */
const RemoveDialog = ({
  source,
  count,
  planned,
  workspace,
  onRemove,
  onClose,
}: {
  source: Source
  /** How many projects it has. */
  count: number
  /** The projects that are on a plan, and not finished. */
  planned: readonly PlannedProject[]
  workspace: Workspace
  onRemove: () => void
  onClose: () => void
}): ReactElement => {
  const { projects, teams, sourceStore, nameOf } = workspace
  const personIds = new Set(planned.flatMap(({ plan }) => plan.personIds))
  const people = [...personIds].map((personId) => nameOf(personId))
  const left = projects
    .filter(({ project }) => project.sourceId !== source.id)
    .flatMap(({ issues }) => issues)
    .filter(({ id }) => sourceStore.sourceIdOf(id) === source.id).length
  return (
    <Dialog title={`Remove ${source.name}?`} closeText="Cancel" onClose={onClose}>
      <p>
        This hides {plural(count, 'project')}
        {planned.length < count &&
          `. ${planned.length} of them ${planned.length === 1 ? 'is' : 'are'} on a plan and not finished`}
        :
      </p>
      <ul className="changes">
        {teams.map((team) => {
          const own = planned.filter(({ period }) => period?.teamId === team.id)
          return (
            own.length > 0 && (
              <li key={team.id}>
                <b>{team.name}</b>
                <span>{firstOf(own.map(({ project }) => project.title))}</span>
              </li>
            )
          )
        })}
      </ul>
      {people.length > 0 && <p>{firstOf(people)} will look less busy than they are.</p>}
      {left > 0 && (
        <p>
          {left === 1
            ? `1 issue there stays, because its project is in another ${sourceStore.one}.`
            : `${left} issues there stay, because their projects are in other ${sourceStore.many}.`}
        </p>
      )}
      <p>Nothing is deleted. Add it again, and all of it comes back.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onRemove()
        }}
      >
        <div className="sticky">
          <button type="submit" className="primary">
            Remove
          </button>
        </div>
      </form>
    </Dialog>
  )
}

const removeId = ({ id }: Source): string => `remove-${id}`

const SourceItem = ({
  source,
  workspace,
}: {
  source: Source
  workspace: Workspace
}): ReactElement => {
  const { projects, teams, sourceStore, run, today } = workspace
  const { id, name, url, addPeopleUrl, isLost } = source
  const [isLeaving, setIsLeaving] = useState(false)
  /** The button that asked to remove it. */
  const [asking, setAsking] = useState<HTMLElement | null>(null)
  const own = projects.filter(({ project }) => project.sourceId === id)
  const count = own.length
  const planned = own.filter(
    ({ project, period }) => period !== null && projectState(project, today) !== 'finished',
  )
  // Every team shares the sources, which nothing else here says.
  const users = teams
    .filter((team) => planned.some(({ period }) => period?.teamId === team.id))
    .map((team) => team.name)
  const remove = (button: HTMLElement): void => {
    const goOn = goToNeighbor(button, 'source')
    setIsLeaving(true)
    void run(async () => sourceStore.remove(id), {
      notice: {
        text:
          count === 0
            ? `Removed ${name}.`
            : `Removed ${name}. Its ${count === 1 ? 'project is' : 'projects are'} hidden until you add it again.`,
        undo: async () => run(async () => sourceStore.add(source)),
      },
    }).then((outcome) => {
      if (outcome === 'saved') {
        goOn()
      } else {
        setIsLeaving(false)
      }
    })
  }
  return (
    <li>
      <div className="what">
        <b>
          {url === null ? (
            name
          ) : (
            <a href={url} {...tabFor(url)}>
              {name}
            </a>
          )}
        </b>
        <small className={isLost ? 'lost' : undefined}>
          {isLeaving
            ? 'Removing…'
            : isLost
              ? 'Cannot be read. It is gone, or you have no access to it anymore.'
              : count === 0
                ? 'No projects yet'
                : [
                    plural(count, 'project'),
                    ...(users.length === 0 ? [] : [`used by ${listOf(users)}`]),
                  ].join(', ')}
        </small>
      </div>
      <div className="actions">
        {addPeopleUrl !== null && !isLost && (
          <a href={addPeopleUrl} {...tabFor(addPeopleUrl)} aria-label={`Manage access to ${name}`}>
            Manage access
          </a>
        )}
        <button
          type="button"
          className="quiet"
          id={removeId(source)}
          aria-label={`Remove ${name}`}
          onClick={once((button) => {
            if (planned.length === 0) {
              remove(button)
            } else {
              setAsking(button)
            }
          })}
        >
          Remove
        </button>
      </div>
      {asking && (
        <RemoveDialog
          source={source}
          count={count}
          planned={planned}
          workspace={workspace}
          onRemove={() => {
            setAsking(null)
            remove(asking)
          }}
          onClose={() => {
            setAsking(null)
          }}
        />
      )}
    </li>
  )
}

/** One that was removed while teams have projects there: what the plan leads to when it hides some. */
const RemovedItem = ({
  source,
  workspace,
}: {
  source: Source
  workspace: Workspace
}): ReactElement => {
  const [isAdding, setIsAdding] = useState(false)
  const teams = teamsMissing(workspace, source)
  return (
    <li>
      <div className="what">
        <b>{source.name}</b>
        <small className={isAdding ? undefined : 'lost'}>
          {isAdding
            ? 'Adding…'
            : `Removed. ${teams.length === 1 ? 'The plan' : 'The plans'} of ${listOf(teams)} ${teams.length === 1 ? 'has' : 'have'} projects from it.`}
        </small>
      </div>
      <div className="actions">
        <button
          type="button"
          aria-label={`Add ${source.name} again`}
          onClick={once((button) => {
            setIsAdding(true)
            void addSource(workspace, source).then((outcome) => {
              if (outcome !== 'saved') {
                setIsAdding(false)
                return
              }
              // This button is gone, unless someone went on to something else.
              const { activeElement, body } = document
              if (activeElement === button || activeElement === body) {
                focusSoon(() => elementWithId(removeId(source)))
              }
            })
          })}
        >
          Add again
        </button>
      </div>
    </li>
  )
}

export const SourcesView = ({ workspace }: { workspace: Workspace }): ReactElement => {
  const { sources, removed, sourceStore, teams } = workspace
  const missing = removed.filter((source) => teamsMissing(workspace, source).length > 0)
  return (
    <main>
      <section className="band">
        <div className="page">
          <div className="heading">
            <div>
              <h1>Sources</h1>
            </div>
          </div>
        </div>
      </section>
      <div className="page team">
        <section>
          <p>{sourceStore.howItWorks}</p>
          <SourceFinder workspace={workspace} />
          <ul className="members">
            {sources.map((source) => (
              <SourceItem key={source.id} source={source} workspace={workspace} />
            ))}
            {missing.map((source) => (
              <RemovedItem key={source.id} source={source} workspace={workspace} />
            ))}
          </ul>
          {teams.length === 0 && (
            <p>
              <a href={HOME_HREF}>Create your first team</a>
            </p>
          )}
        </section>
      </div>
    </main>
  )
}

export const connectText = ({ teams, sourceStore: { one } }: Workspace): string =>
  `Connect ${teams.length === 0 ? 'your first' : 'a'} ${one}`

/** Nothing works without one. */
export const FirstSource = ({
  workspace,
  sampleHref,
}: {
  workspace: Workspace
  sampleHref: string | null
}): ReactElement => {
  const { howItWorks } = workspace.sourceStore
  const hasTeams = workspace.teams.length > 0
  useEffect(() => {
    focusSoon('source')
  }, [])
  return (
    <main className="page first">
      <h1>{connectText(workspace)}</h1>
      {hasTeams && <p>Your teams and their plans are still here.</p>}
      <p>{howItWorks}</p>
      {!hasTeams && sampleHref !== null && (
        <p>
          Just looking? <a href={sampleHref}>Try it with sample data</a>.
        </p>
      )}
      <SourceFinder workspace={workspace} />
    </main>
  )
}
