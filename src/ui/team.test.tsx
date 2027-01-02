// @vitest-environment happy-dom
/** Uses the team the way a person does. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { createSampleServices } from '../adapters/sample/services.ts'
import type { Member, StoredPeriod, Team } from '../core/model.ts'
import { projectHref } from './route.ts'
import { open, projectCalled, services, setUp, slowAnswer, TODAY } from './testing.tsx'

setUp()

const dataTeam = async (): Promise<{ team: Team | undefined; periods: StoredPeriod[] }> => {
  const { teams, periods } = await services.planStore.load()
  const team = teams.find(({ name }) => name === 'Data team')
  return { team, periods: periods.filter(({ teamId }) => teamId === team?.id) }
}

it('empties the turns to come when their length changes, and undoes it', async () => {
  await services.planStore.saveTurn('core-7', {
    from: '2026-04-09',
    to: '2026-04-22',
    personIds: ['person-1'],
  })
  const user = await open('#team', 'Core team')
  const turnCount = async (): Promise<number | undefined> =>
    (await services.planStore.load()).periods[0]?.turns.length
  const weeks = screen.getByLabelText('Weeks in a turn')
  await user.clear(weeks)
  await user.type(weeks, '1{Enter}')
  await screen.findByText('Support turns in Cycle 7 that had not started are cleared.')
  expect(await turnCount()).toBe(4)
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await turnCount()).toBe(5)
  })
})

it('adds time off, and offers the later end it causes', async () => {
  const user = await open('#team', 'Core team')
  await user.click(screen.getByRole('button', { name: 'Edit Priya Nair' }))
  fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2026-04-06' } })
  fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2026-04-10' } })
  const form = screen.getByLabelText('Last day off').closest('form')
  if (!form) {
    throw new Error('No form')
  }
  await user.click(within(form).getByRole('button', { name: 'Add' }))
  await within(screen.getByRole('dialog')).findByText('Apr 6 to Apr 10')
  cleanup()

  const { project } = await projectCalled('Team invitations without support')
  const again = await open(projectHref(project.id), project.title)
  await again.click(screen.getByRole('button', { name: /^Use Apr/u }))
  await waitFor(async () => {
    const { dueOn } = (await projectCalled(project.title)).project
    expect(dueOn !== null && project.dueOn !== null && dueOn > project.dueOn).toBe(true)
  })
  expect(screen.queryByRole('button', { name: /^Use Apr/u })).toBeNull()
})

it('sets up a new team and its people, and has a period ready for it', async () => {
  const user = await open('#team', 'Core team')
  await user.selectOptions(screen.getByLabelText('Team'), 'New team…')
  await user.type(within(screen.getByRole('dialog')).getByLabelText('Team name'), 'Data team')
  await user.click(screen.getByRole('button', { name: 'Create team' }))
  await screen.findByRole('heading', { level: 1, name: 'Data team' })
  expect(globalThis.location.hash).toBe('#team-data-team')

  await user.type(screen.getByLabelText('Add someone'), 'wei')
  await user.click(await screen.findByRole('option', { name: /^Wei Chen.*Also on Core team$/u }))
  await screen.findByText('Added Wei Chen to Data team.')
  expect((await dataTeam()).team?.members.map(({ personId }) => personId)).toStrictEqual([
    'person-4',
  ])

  // The period is there, and stored only once something is in it.
  await user.click(screen.getByRole('link', { name: 'Plan' }))
  await screen.findByRole('heading', { level: 1, name: 'Q2 2026' })
  expect((await dataTeam()).periods).toStrictEqual([])
  await user.click(screen.getByRole('button', { name: 'Add to Q2 2026: Dark mode for reports' }))
  await screen.findByText('Moved “Dark mode for reports” to Q2 2026.')
  expect((await dataTeam()).periods.map(({ id }) => id)).toStrictEqual(['data-team-2026-04-01'])
  expect((await projectCalled('Dark mode for reports')).period?.name).toBe('Q2 2026')
})

it('starts from nothing with a first team', async () => {
  const sample = createSampleServices(() => TODAY)
  services.planStore = {
    ...sample.planStore,
    load: async () => {
      const plan = await sample.planStore.load()
      const teams = plan.teams.filter(({ id }) => id !== 'core' && id !== 'mobile')
      return { teams, people: [], periods: [], plans: [], history: [] }
    },
  }
  const user = await open('', 'Create your first team')
  await user.type(screen.getByLabelText('Team name'), 'Our team')
  await user.click(screen.getByRole('button', { name: 'Create team' }))
  await screen.findByRole('heading', { level: 1, name: 'Our team' })
  screen.getByText('Nobody yet')
})

it('finds people in the tracker by name or username, and adds them one after the other', async () => {
  const user = await open('#team', 'Core team')
  const field = screen.getByLabelText('Add someone')
  await user.type(field, 'tomas riv')
  await screen.findByText('1 person found')
  await user.keyboard('{Enter}')
  await screen.findByText('Added Tomás Rivera to Core team.')
  expect(document.activeElement).toBe(field)

  // A second Enter must not add the first of the people who are suggested next.
  await user.keyboard('{Enter}')

  // Two people called Ana: one is on the team already, and cannot be added twice.
  await user.type(field, 'ana')
  await screen.findByText('2 people found')
  const here = screen.getByRole('option', { name: /^Ana Souza.*Already on the team$/u })
  expect(here.getAttribute('aria-disabled')).toBe('true')
  await user.click(here)
  await user.keyboard('{ArrowUp}{Enter}')
  await screen.findByText('Added Ana Lindqvist to Core team.')
  const added = async (): Promise<string[] | undefined> =>
    (await services.planStore.load()).teams[0]?.members.slice(6).map(({ personId }) => personId)
  expect(await added()).toStrictEqual(['person-12', 'person-9'])

  // They have no work in the tracker, so the plan is what knows their names.
  screen.getByText('Ana Lindqvist', { selector: '.members b' })
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await added()).toStrictEqual(['person-12'])
  })
})

it('offers people who have work, and says so when it finds nobody or cannot search', async () => {
  const user = await open('#team', 'Core team')
  const field = screen.getByLabelText('Add someone')
  await user.click(field)
  screen.getByText('Already have work in your tracker')
  const list = within(screen.getByRole('listbox', { name: 'People' }))
  expect(
    list.getAllByRole('option').map((one) => one.querySelector('b')?.textContent),
  ).toStrictEqual(['Jonas Berg', 'Sara Haddad', 'Mina Park'])
  await user.type(field, 'zzz')
  await screen.findByText(
    'No one with access to your repositories matches “zzz”. A repository admin can let them in.',
  )

  vi.spyOn(console, 'error').mockReturnValueOnce(undefined)
  vi.spyOn(services.tracker, 'findPeople').mockRejectedValueOnce(new Error('Offline'))
  await user.type(field, 'z')
  await screen.findByText('The search did not work. Press Enter to try again.')
  await user.keyboard('{Enter}')
  await screen.findByText(
    'No one with access to your repositories matches “zzzz”. A repository admin can let them in.',
  )
  await user.keyboard('{Escape}')
  expect(screen.queryByText(/^No one with access/u)).toBeNull()
  // A browser would also empty the field, unless the key is stopped.
  expect(fireEvent.keyDown(field, { key: 'Escape' })).toBe(false)
})

it('shows the answer to what someone typed last', async () => {
  const { answer, finish } = slowAnswer()
  const user = await open('#team', 'Core team')
  const find = vi.spyOn(services.tracker, 'findPeople').mockImplementationOnce(async () => {
    await answer
    return [{ id: 'person-10', name: 'Omar Farouk', handle: null }]
  })
  await user.type(screen.getByLabelText('Add someone'), 'omar')
  await waitFor(() => {
    expect(find).toHaveBeenCalledWith('omar')
  })
  await user.clear(screen.getByLabelText('Add someone'))
  await user.type(screen.getByLabelText('Add someone'), 'julia')
  await screen.findByRole('option', { name: /^Julia Novak/u })
  await act(async () => {
    finish()
    await find.mock.results[0]?.value
  })
  expect(
    within(screen.getByRole('listbox', { name: 'People' })).queryByText('Omar Farouk'),
  ).toBeNull()
  screen.getByRole('option', { name: /^Julia Novak/u })
})

it('gives a second team with the same name its own link', async () => {
  const user = await open('#team', 'Core team')
  for (const id of ['', '-2']) {
    await user.selectOptions(screen.getByLabelText('Team'), 'New team…')
    await user.type(within(screen.getByRole('dialog')).getByLabelText('Team name'), 'Data team')
    await user.click(screen.getByRole('button', { name: 'Create team' }))
    await waitFor(() => {
      expect(globalThis.location.hash).toBe(`#team-data-team${id}`)
    })
  }
})

it('removes a person, whose projects keep their name, and puts them back', async () => {
  const user = await open('#team', 'Core team')
  const before = (await services.planStore.load()).teams[0]?.members
  await user.click(screen.getByRole('button', { name: 'Remove Wei Chen' }))
  await screen.findByText(
    'Removed Wei Chen from Core team. Their name is still on “File uploads on the new storage”.',
  )
  expect((await projectCalled('File uploads on the new storage')).plan.personIds).toStrictEqual([
    'person-4',
  ])

  await user.click(screen.getByRole('link', { name: 'See what everyone works on' }))
  await screen.findByRole('heading', { level: 1, name: 'Cycle 7' })
  screen.getByText('Not on the team')
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(() => {
    expect(screen.queryByText('Not on the team')).toBeNull()
  })
  // In the same place as before, with their time off.
  expect((await services.planStore.load()).teams[0]?.members).toStrictEqual(before)
})

it('goes to the search after the last person is removed', async () => {
  const user = await open('#team', 'Core team')
  const buttons = (): HTMLElement[] => screen.queryAllByRole('button', { name: /^Remove /u })
  for (let left = buttons().length; left > 0; left -= 1) {
    const [first] = buttons()
    if (first) {
      await user.click(first)
    }
    await waitFor(() => {
      expect(buttons()).toHaveLength(left - 1)
    })
  }
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Add someone'))
  })
})

it('saves the settings of a team, but not a value that is out of range', async () => {
  const user = await open('#team', 'Core team')
  const settings = async (): Promise<Team | undefined> => (await services.planStore.load()).teams[0]
  const type = async (label: string, value: string): Promise<void> => {
    const input = screen.getByLabelText(label)
    await user.clear(input)
    await user.type(input, value)
    await user.keyboard('{Enter}')
  }
  await type('Buffer (%)', '30')
  screen.getByText(/One exception: Leo Martin has 1\.$/u)
  await type('Projects at once, per person', '3')
  await waitFor(async () => {
    expect(await settings()).toMatchObject({ bufferShare: 0.3, projectsAtOnce: 3 })
  })
  screen.getByText(/5 weeks become 6\.5 weeks\./u)
  expect(screen.getAllByText(/^Up to 3 projects at once, takes support turns/u)).toHaveLength(5)
  screen.getByText('Up to 1 project at once (the team’s default is 3), takes no support turns')
  await type('Buffer (%)', '300')
  await screen.findByRole('alert')
  expect(await settings()).toMatchObject({ bufferShare: 0.3 })
})

it('works with a plan store that is a class', async () => {
  // Its methods are not its own then, but those of its class. So this one starts as a copy, to have
  // the right type without a cast, and then only inherits them.
  const { planStore } = services
  const instance = { ...planStore }
  for (const name of Object.keys(planStore)) {
    Reflect.deleteProperty(instance, name)
  }
  Object.setPrototypeOf(instance, planStore)
  services.planStore = instance
  const user = await open('#team', 'Core team')
  await user.click(screen.getByRole('button', { name: 'Remove Wei Chen' }))
  await screen.findByText(/^Removed Wei Chen from Core team\./u)
})

it('saves time off when someone closes without "Add"', async () => {
  const user = await open('#team', 'Core team')
  await user.click(screen.getByRole('button', { name: 'Edit Priya Nair' }))
  fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2026-04-06' } })
  const last = screen.getByLabelText('Last day off')
  await user.click(last)
  fireEvent.change(last, { target: { value: '2026-04-10' } })
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await screen.findByText(/off Apr 6 to Apr 10/u)
  cleanup()
  const { project } = await projectCalled('Security audit export')
  await open(projectHref(project.id), project.title)
  screen.getByText(/Off Apr 6 to Apr 10/u)
})

it('says what changed for a person, and undoes it', async () => {
  const user = await open('#team', 'Core team')
  await user.click(screen.getByRole('button', { name: 'Edit Ana Souza' }))
  const limit = screen.getByLabelText('Projects at once')
  const { id } = (await services.tracker.findPeople('ana souza'))[0] ?? {}
  const ana = async (): Promise<Member | undefined> =>
    (await services.planStore.load()).teams[0]?.members.find((one) => one.personId === id)
  const before = await ana()
  await user.type(limit, '1{Enter}')
  await screen.findByText('Ana Souza can have up to 1 project at once now.')
  expect(await ana()).toMatchObject({ projectsAtOnce: 1 })
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => {
    expect(await ana()).toStrictEqual(before)
  })
})

it('closes the dialog of a person when another team is on screen, and leaves it closed', async () => {
  const user = await open('#team-core', 'Core team')
  await user.click(screen.getByRole('button', { name: 'Edit Ana Souza' }))
  globalThis.location.hash = '#team-mobile'
  await screen.findByRole('heading', { level: 1, name: 'Mobile team' })
  expect(screen.queryByRole('dialog')).toBeNull()
  globalThis.location.hash = '#team-core'
  await screen.findByRole('heading', { level: 1, name: 'Core team' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('lets the first dates of a new team say how long its periods are', async () => {
  const user = await open('#team', 'Core team')
  await user.selectOptions(screen.getByLabelText('Team'), 'New team…')
  await user.type(within(screen.getByRole('dialog')).getByLabelText('Team name'), 'Data team')
  await user.click(screen.getByRole('button', { name: 'Create team' }))
  await screen.findByRole('heading', { level: 1, name: 'Data team' })
  await user.click(screen.getByRole('link', { name: 'Plan' }))
  await user.click(await screen.findByRole('button', { name: 'Edit period' }))
  const type = (label: string, value: string): void => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  type('Name', 'Sprint 1')
  type('First day', '2026-04-06')
  // Starting a few days into the quarter does not say that every period is that short.
  screen.getByText('After it comes Q3 2026, Jul 1 to Sep 30.')
  type('Last day', '2026-04-19')
  screen.getByText('After it comes Sprint 2, Apr 20 to May 3.')
  await user.click(screen.getByRole('button', { name: 'Save period' }))
  await screen.findByRole('heading', { level: 1, name: 'Sprint 1' })
  screen.getByRole('link', { name: 'Next period: Sprint 2' })
})

it('replaces time off when someone fills in new dates and removes the old ones', async () => {
  const timeOff = [{ from: '2026-04-06', to: '2026-04-10' }]
  await services.planStore.saveMember('core', 'person-0', { timeOff })
  const user = await open('#team', 'Core team')
  await user.click(screen.getByRole('button', { name: 'Edit Priya Nair' }))
  fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2026-05-04' } })
  const last = screen.getByLabelText('Last day off')
  await user.click(last)
  fireEvent.change(last, { target: { value: '2026-05-08' } })
  await user.click(screen.getByRole('button', { name: 'Remove Apr 6 to Apr 10' }))
  await waitFor(async () => {
    const { teams } = await services.planStore.load()
    expect(teams[0]?.members[0]?.timeOff).toStrictEqual([{ from: '2026-05-04', to: '2026-05-08' }])
  })
})

it('leads a team without people to its first step', async () => {
  const { teams } = await services.planStore.load()
  const members = teams.find(({ id }) => id === 'core')?.members ?? []
  for (const { personId } of members) {
    await services.planStore.removeMember('core', personId)
  }
  const user = await open('#plan-core-7', 'Cycle 7')
  expect(screen.queryByRole('button', { name: 'Suggest a schedule' })).toBeNull()
  await user.click(screen.getByRole('link', { name: 'Add people' }))
  await screen.findByRole('heading', { level: 1, name: 'Core team' })
  cleanup()
  const { project } = await projectCalled('Security audit export')
  await open(projectHref(project.id), project.title)
  screen.getByRole('link', { name: 'Add people' })
  expect(screen.queryByRole('link', { name: 'See what everyone works on' })).toBeNull()
})

it('shows a username once for someone without a name', async () => {
  const user = await open('#team', 'Core team')
  vi.spyOn(services.tracker, 'findPeople').mockResolvedValueOnce([
    { id: 'person-20', name: 'octo-dev', handle: 'octo-dev' },
  ])
  await user.type(screen.getByLabelText('Add someone'), 'o')
  const option = await screen.findByRole('option', { name: /octo-dev/u })
  expect(within(option).getAllByText('octo-dev')).toHaveLength(1)
})
