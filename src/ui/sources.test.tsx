// @vitest-environment happy-dom
/** Chooses where the issues come from, and where new ones go, the way a person does. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { addDays } from '../core/day.ts'
import type { Source } from '../core/model.ts'
import { Refusal } from '../ports.ts'
import { issueHref, projectHref } from './route.ts'
import { allProjects, open, projectCalled, services, setUp, slowAnswer, TODAY } from './testing.tsx'

setUp()

const ACCESS = 'https://github.com/acme/web-app/settings/access'

/** What the tracker says about its sources, for what the sample does not have. */
const withSources = (change: (sources: Source[]) => Source[]): void => {
  const { load } = services.tracker
  services.tracker.load = async () => {
    const answer = await load()
    return { ...answer, sources: change(answer.sources) }
  }
}
const withoutSources = async (): Promise<void> => {
  const { sources } = await services.tracker.load()
  for (const { id } of sources) {
    await services.sources.remove(id)
  }
}

/** Those with projects on a plan ask first. */
const removeSource = async (user: UserEvent, name: string): Promise<void> => {
  await user.click(await screen.findByRole('button', { name: `Remove ${name}` }))
  await user.click(screen.getByRole('button', { name: 'Remove' }))
}

it('adds a repository, and removes one with its projects', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('link', { name: 'Sources' }))
  await screen.findByRole('heading', { level: 1, name: 'Sources' })
  const field = screen.getByLabelText('Add a repository')
  await user.type(field, 'acme')
  // Those that are there already come last, and cannot be added again.
  await screen.findByText('4 repositories found')
  expect(
    within(screen.getByRole('listbox', { name: 'repositories' }))
      .getAllByRole('option')
      .map((one) => [one.textContent, one.getAttribute('aria-disabled')]),
  ).toStrictEqual([
    ['acme/website', 'false'],
    ['acme/data-platform', 'false'],
    ['acme/web-appAlready added', 'true'],
    ['acme/mobile-appAlready added', 'true'],
  ])
  await user.keyboard('{Enter}')
  await screen.findByText('Added acme/website.')
  screen.getByText('1 project')

  const before = (await allProjects()).length
  await removeSource(user, 'acme/mobile-app')
  await screen.findByText(
    'Removed acme/mobile-app. Its projects are hidden until you add it again.',
  )
  expect((await allProjects()).length).toBeLessThan(before)
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByRole('button', { name: 'Remove acme/mobile-app' })
  // Back in its place.
  expect((await services.tracker.load()).sources.map(({ id }) => id)).toStrictEqual([
    'web-app',
    'mobile-app',
    'website',
  ])
  expect(await allProjects()).toHaveLength(before)
})

it('says that it is busy while the tracker reads, and closes the list', async () => {
  const user = await open('#sources', 'Sources')
  const { answer, finish } = slowAnswer()
  const { add } = services.sources
  services.sources.add = async (source) => {
    await answer
    await add(source)
  }
  await user.click(screen.getByLabelText('Add a repository'))
  await user.click(await screen.findByRole('option', { name: 'acme/website' }))
  screen.getByText('Adding acme/website…')
  expect(screen.queryByText('Recent')).toBeNull()
  finish()
  await screen.findByRole('button', { name: 'Remove acme/website' })
  expect(screen.queryByText('Adding acme/website…')).toBeNull()
})

it('goes on at the next repository after one is removed', async () => {
  const user = await open('#sources', 'Sources')
  await removeSource(user, 'acme/web-app')
  await screen.findByText(/^Removed acme/u)
  expect(document.activeElement).toBe(
    screen.getByRole('button', { name: 'Remove acme/mobile-app' }),
  )
})

it('goes to the search when the next repository is being removed too', async () => {
  withSources(([web, mobile]) =>
    web && mobile ? [web, mobile, { ...web, id: 'last', name: 'acme/last' }] : [],
  )
  const user = await open('#sources', 'Sources')
  const { answer, finish } = slowAnswer()
  const gone = new Set<string>()
  services.sources.remove = async (id) => {
    await answer
    gone.add(id)
    withSources((sources) => sources.filter((one) => !gone.has(one.id)))
  }
  await removeSource(user, 'acme/mobile-app')
  await user.click(screen.getByRole('button', { name: 'Remove acme/last' }))
  finish()
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Add a repository'))
  })
})

it('leaves the focus with someone who goes on before a repository is gone', async () => {
  const user = await open('#sources', 'Sources')
  const { answer, finish } = slowAnswer()
  const { remove } = services.sources
  services.sources.remove = async (id) => {
    await answer
    await remove(id)
  }
  await removeSource(user, 'acme/web-app')
  screen.getByText('Removing…')
  const field = screen.getByLabelText('Add a repository')
  await user.click(field)
  finish()
  await screen.findByText(/^Removed acme/u)
  expect(document.activeElement).toBe(field)
})

it('says when no repository matches', async () => {
  const user = await open('#sources', 'Sources')
  await user.type(screen.getByLabelText('Add a repository'), 'zzz')
  await screen.findByText('No repository that you can edit matches “zzz”. Try owner/name.')
  await user.type(screen.getByLabelText('Add a repository'), '/zzz')
  await screen.findByText('No repository that you can edit matches “zzz/zzz”.')
})

it('starts with a repository when there is none', async () => {
  await withoutSources()
  vi.spyOn(services.planStore, 'load').mockResolvedValue({
    teams: [],
    people: [],
    periods: [],
    plans: [],
    history: [],
  })
  const user = await open('', 'Connect your first repository')
  await screen.findByText('Recent')
  expect(document.activeElement).toBe(screen.getByLabelText('Add a repository'))
  await user.click(screen.getByRole('option', { name: 'acme/web-app' }))
  await screen.findByRole('heading', { level: 1, name: 'Create your first team' })
  screen.getByRole('link', { name: 'Sources' })
})

it('keeps the teams and their plans when every repository is removed', async () => {
  const before = await services.planStore.load()
  const user = await open('#sources', 'Sources')
  await removeSource(user, 'acme/mobile-app')
  await screen.findByText(/^Removed acme\/mobile-app/u)

  // The team has its people, without the projects.
  await user.selectOptions(screen.getByLabelText('Team'), 'Mobile team')
  await user.click(screen.getByRole('link', { name: 'Team' }))
  await screen.findByRole('heading', { level: 1, name: 'Mobile team' })
  expect(screen.getAllByRole('button', { name: /^Remove /u })).toHaveLength(
    before.teams.find(({ name }) => name === 'Mobile team')?.members.length ?? 0,
  )

  await user.click(screen.getByRole('link', { name: 'Sources' }))
  await removeSource(user, 'acme/web-app')
  await screen.findByRole('heading', { level: 1, name: 'Connect a repository' })
  screen.getByText('Your teams and their plans are still here.')

  // In another order than before.
  const add = async (name: string): Promise<void> => {
    await user.click(screen.getByLabelText('Add a repository'))
    await user.click(await screen.findByRole('option', { name: new RegExp(`^${name}`) }))
    await screen.findByRole('button', { name: `Remove ${name}` })
  }
  await add('acme/mobile-app')
  await add('acme/web-app')
  expect(await services.planStore.load()).toStrictEqual(before)
  expect((await projectCalled('Sign in with a passkey')).period).not.toBeNull()
})

it('says what happens to the plans before it removes a repository', async () => {
  const { project } = await projectCalled('Security audit export')
  await services.tracker.createIssue(project.id, {
    title: 'Ask for it on the phone',
    assigneeId: null,
    sourceId: 'mobile-app',
  })
  const user = await open('#sources', 'Sources')
  await user.click(screen.getByRole('button', { name: 'Remove acme/mobile-app' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Remove acme/mobile-app?' }))
  dialog.getByText('This hides 2 projects:')
  expect(dialog.getByRole('listitem').textContent).toBe(
    'Mobile teamOffline access on phones and Faster start of the app',
  )
  dialog.getByText(/ will look less busy than they are\.$/u)
  dialog.getByText('1 issue there stays, because its project is in another repository.')
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect((await services.tracker.load()).sources).toHaveLength(2)

  await user.click(screen.getByRole('button', { name: 'Remove acme/web-app' }))
  // Neither the ones in the backlog, nor the delivered ones.
  const planned = (await allProjects()).filter(
    (one) =>
      one.project.sourceId === 'web-app' && one.period !== null && one.project.finishedOn === null,
  )
  screen.getByText(
    `This hides 11 projects. ${planned.length} of them are on a plan and not finished:`,
  )
})

it('takes the projects and issues of a repository that was removed from every screen', async () => {
  const user = await open('#sources', 'Sources')
  const { project, plan, issues } = await projectCalled('Faster start of the app')
  // The search does not offer it anymore, such as after someone archived it.
  vi.spyOn(services.sources, 'find').mockResolvedValue([])
  await removeSource(user, 'acme/mobile-app')
  await screen.findByText(/^Removed acme/u)
  await user.selectOptions(screen.getByLabelText('Team'), 'Mobile team')
  for (const page of ['Plan', 'By person', 'Board']) {
    await user.click(await screen.findByRole('link', { name: page }))
    // The plan is not empty, and its people are not free.
    await screen.findByText(
      /^2 projects on the plan are hidden, because acme\/mobile-app was removed\./u,
    )
    expect(
      screen.queryByText(/^No projects|^No project (now|from|is)|no project now|^Every project/u),
    ).toBeNull()
    if (page === 'By person') {
      screen.getAllByText('1 of their projects is hidden')
    }
    expect(screen.queryByText(project.title)).toBeNull()
    for (const { title } of issues) {
      expect(screen.queryByText(title)).toBeNull()
    }
  }
  globalThis.location.hash = projectHref(project.id)
  await screen.findByRole('heading', { level: 1, name: 'This project is not here' })

  // Neither someone's board nor their team says that they have nothing to do.
  const { people } = await services.planStore.load()
  const [personId = ''] = plan.personIds
  const name = people.find(({ id }) => id === personId)?.name ?? ''
  await user.click(screen.getByRole('link', { name: 'Board' }))
  await screen.findByRole('heading', { level: 1, name: 'Mobile team board' })
  await user.click(screen.getByLabelText('Person'))
  await user.click(screen.getByRole('checkbox', { name }))
  expect(screen.queryByText(/They have no|has no /u)).toBeNull()
  await user.click(screen.getByRole('link', { name: 'Team' }))
  await user.click(await screen.findByRole('button', { name: `Remove ${name}` }))
  await screen.findByText(/Their name is still on 1 hidden project/u)

  // The page says which one to add again.
  await user.click(screen.getByRole('link', { name: 'Sources' }))
  await screen.findByText('Removed. The plan of Mobile team has projects from it.')
  await user.click(screen.getByRole('button', { name: 'Add acme/mobile-app again' }))
  await screen.findByText('Added acme/mobile-app.')
  screen.getByText('2 projects, used by Mobile team')
  await waitFor(() => {
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Remove acme/mobile-app' }),
    )
  })
  expect(screen.queryByRole('button', { name: /again$/u })).toBeNull()
})

it('gives a project that was added while others were hidden a place after them', async () => {
  const user = await open('#sources', 'Sources')
  const hidden = await projectCalled('Faster start of the app')
  const mobile = (await services.tracker.load()).sources.find(({ id }) => id === 'mobile-app')
  if (!mobile) {
    throw new Error('No mobile-app')
  }
  await removeSource(user, 'acme/mobile-app')
  await screen.findByText(/^Removed acme/u)
  await user.selectOptions(screen.getByLabelText('Team'), 'Mobile team')
  await user.click(screen.getByRole('link', { name: 'Plan' }))
  await user.click(await screen.findByRole('button', { name: 'Add project' }))
  const dialog = within(screen.getByRole('dialog'))
  // It can only go to the one that is left, which is not where the team has its projects.
  expect(dialog.getByLabelText('Repository')).toHaveProperty('value', 'web-app')
  await user.type(dialog.getByLabelText(/weeks/iu), '1')
  await user.type(dialog.getByLabelText('Name: what will customers get?'), 'Fewer emails{Enter}')
  await screen.findByText('Added “Fewer emails” to web-app.')
  const inOrder = async (): Promise<string[]> =>
    (await services.planStore.load()).plans
      .filter((one) => one.periodId === hidden.period?.id)
      .toSorted((one, other) => one.rank - other.rank)
      .map(({ projectId }) => services.sources.sourceIdOf(projectId))
  expect(await inOrder()).toStrictEqual(['mobile-app', 'mobile-app', 'web-app'])
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  within(screen.getByRole('dialog')).getByText(/^2 projects on the plan are hidden,/u)
  within(screen.getByRole('dialog')).getAllByText(
    / may have room, but 1 of their projects is hidden\./u,
  )
  await user.click(screen.getByRole('button', { name: 'Close' }))
  // Nobody knows whether they have room.
  await user.click(screen.getByRole('link', { name: 'Open project' }))
  await screen.findByRole('heading', { level: 1, name: 'Fewer emails' })
  expect(screen.getAllByText('1 of their projects is hidden')).toHaveLength(3)
  screen.getByText(/^2 projects on the plan are hidden,/u)
  // Also for someone who is on it.
  await user.click(screen.getByRole('checkbox', { name: /^Sara Haddad/u }))
  await screen.findByText(/^Sara Haddad is now on/u)
  expect(screen.getAllByText('1 of their projects is hidden')).toHaveLength(3)
  expect(screen.queryByText(/^Could finish/u)).toBeNull()
  // What nobody sees cannot make time for it.
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: addDays(TODAY, 2) } })
  fireEvent.blur(screen.getByLabelText('Ends'))
  expect(await screen.findAllByText(/^No time for all of it by/u)).toHaveLength(3)
  await services.sources.add(mobile)
  const added = await projectCalled('Fewer emails')
  expect(added.project.sourceId).toBe('web-app')
  expect(added.plan.rank).toBeGreaterThan(hidden.plan.rank)
})

it('plans with people who have no hidden projects first', async () => {
  const user = await open('#sources', 'Sources')
  await removeSource(user, 'acme/web-app')
  await screen.findByText(/^Removed acme/u)
  await user.click(screen.getByRole('link', { name: 'Plan' }))
  for (const name of ['Fewer emails', 'Shorter emails']) {
    await user.click(await screen.findByRole('button', { name: 'Add project' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText(/weeks/iu), '1')
    await user.type(dialog.getByLabelText('Name: what will customers get?'), name)
    await user.keyboard('{Enter}')
    await screen.findByText(`Added “${name}” to mobile-app.`)
  }
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  within(screen.getByRole('dialog')).getAllByText(/^Leo Martin has room, and no hidden projects\./u)
  await user.click(screen.getByRole('button', { name: 'Close' }))

  // A new first place is before the hidden projects too, and never the same as one of theirs.
  await user.click(screen.getByRole('link', { name: 'Open project' }))
  await user.selectOptions(await screen.findByLabelText('Priority'), '0')
  await screen.findByText(/^“Shorter emails” is now number 1\./u)
  const { plan } = await projectCalled('Shorter emails')
  const { plans } = await services.planStore.load()
  const ranks = plans.filter((one) => one.periodId === plan.periodId).map(({ rank }) => rank)
  expect(ranks.filter((rank) => rank <= plan.rank)).toHaveLength(1)
})

it('shows a repository that is lost, so that someone can remove it', async () => {
  withSources((sources) => sources.map((one) => ({ ...one, isLost: one.id === 'mobile-app' })))
  const user = await open('#sources', 'Sources')
  screen.getByRole('link', { name: 'Sources, 1 cannot be read' })
  screen.getByText('Cannot be read. It is gone, or you have no access to it anymore.')
  screen.getByRole('button', { name: 'Remove acme/mobile-app' })
  globalThis.location.hash = '#plan'
  await screen.findByRole('heading', { level: 1, name: 'Cycle 7' })
  expect(screen.queryByText(/are hidden/u)).toBeNull()
  await user.selectOptions(screen.getByLabelText('Team'), 'Mobile team')
  await screen.findByText(
    /^2 projects on the plan are hidden, because acme\/mobile-app cannot be read\./u,
  )
})

it('leads from a search for a person to the page that gives access', async () => {
  withSources(([web]) => (web ? [{ ...web, addPeopleUrl: ACCESS }] : []))
  const user = await open('#team', 'Core team')
  await user.type(screen.getByLabelText('Add someone'), 'zzz')
  await screen.findByText(
    'No one with access to acme/web-app matches “zzz”. Someone you invited has to accept first.',
  )
  const link = screen.getByRole('link', { name: 'Give access to web-app' })
  expect(link.getAttribute('href')).toBe(ACCESS)
  // The list stays open for someone who gets there with the keyboard.
  await user.tab()
  expect(document.activeElement).toBe(link)
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(screen.getByLabelText('Add someone'))
  expect(screen.queryByRole('link', { name: 'Give access to web-app' })).toBeNull()
})

it('leads to each repository that a person could get access to', async () => {
  withSources((sources) => sources.map((one) => ({ ...one, addPeopleUrl: ACCESS + one.id })))
  const user = await open('#team', 'Core team')
  await user.type(screen.getByLabelText('Add someone'), 'zzz')
  await screen.findByRole('link', { name: 'Give access to web-app' })
  screen.getByRole('link', { name: 'Give access to mobile-app' })
})

it('removes only one with a double-click', async () => {
  const user = await open('#sources', 'Sources')
  for (const name of ['acme/website', 'acme/data-platform']) {
    await user.click(screen.getByLabelText('Add a repository'))
    await user.click(await screen.findByRole('option', { name }))
    await screen.findByRole('button', { name: `Remove ${name}` })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Remove acme/website' }), { detail: 1 })
  await screen.findByText('Removed acme/website. Its project is hidden until you add it again.')
  fireEvent.click(screen.getByRole('button', { name: 'Remove acme/data-platform' }), { detail: 2 })
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => {
    expect((await services.tracker.load()).sources).toHaveLength(4)
  })
})

it('creates a project where someone wants it, and keeps the choice for the next one', async () => {
  const user = await open('#plan', 'Cycle 7')
  const fillIn = async (name: string): Promise<HTMLElement> => {
    await user.click(screen.getByRole('button', { name: 'Add project' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name: what will customers get?'), name)
    return dialog
  }
  const first = within(await fillIn('Fewer emails'))
  await user.selectOptions(first.getByLabelText('Repository'), 'mobile-app')
  await user.click(first.getByRole('button', { name: 'Add project' }))
  await waitFor(async () => {
    expect((await projectCalled('Fewer emails')).project.sourceId).toBe('mobile-app')
  })
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  const second = within(await fillIn('Shorter emails'))
  expect(second.getByLabelText('Repository')).toHaveProperty('value', 'mobile-app')
})

it('creates a project where the others of the team are', async () => {
  const user = await open('#plan-mobile-4', 'Cycle 4')
  await user.click(screen.getByRole('button', { name: 'Add project' }))
  expect(within(screen.getByRole('dialog')).getByLabelText('Repository')).toHaveProperty(
    'value',
    'mobile-app',
  )
})

it('creates an issue next to its project, unless someone chooses another place', async () => {
  const createIssue = vi.spyOn(services.tracker, 'createIssue')
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.click(screen.getByLabelText('Add another'))
  const add = async (title: string): Promise<void> => {
    await user.type(screen.getByLabelText('Title'), title)
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(screen.getByLabelText('Title')).toHaveProperty('value', '')
    })
  }
  await add('Here')
  await user.selectOptions(screen.getByLabelText('Repository'), 'mobile-app')
  await add('There')
  expect(createIssue.mock.calls.map(([, { title, sourceId }]) => [title, sourceId])).toStrictEqual([
    ['Here', 'web-app'],
    ['There', 'mobile-app'],
  ])
})

it('asks for no repository when there is only one', async () => {
  await services.sources.remove('mobile-app')
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Add project' }))
  expect(within(screen.getByRole('dialog')).queryByLabelText('Repository')).toBeNull()
  await user.type(
    within(screen.getByRole('dialog')).getByLabelText('Name: what will customers get?'),
    'Fewer emails{Enter}',
  )
  await screen.findByText(/^Added “Fewer emails” as number \d+\.$/u)
})

it('says why someone cannot get an issue, with the way to solve it', async () => {
  vi.spyOn(console, 'error').mockReturnValue()
  const { issues } = await projectCalled('Security audit export')
  const user = await open(issueHref(issues[0]?.id ?? ''), issues[0]?.title ?? '')
  const text = 'Tom Reed has no access to acme/web-app, so they cannot get work there.'
  services.tracker.updateIssue = async () => {
    throw new Refusal(text, { text: 'Give them access', href: ACCESS })
  }
  await user.selectOptions(screen.getByLabelText('Assignee'), 'Ana Souza')
  await screen.findByText(text)
  expect(screen.getByRole('link', { name: 'Give them access' }).getAttribute('href')).toBe(ACCESS)
})
