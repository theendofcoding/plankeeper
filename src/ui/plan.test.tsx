// @vitest-environment happy-dom
/** Uses the plan the way a person does. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { plannedEnd } from '../core/calendar.ts'
import { addDays, formatDay, isWorkday } from '../core/day.ts'
import {
  currentStatus,
  type PeriodLength,
  type Project,
  type ProjectPlan,
  type StoredPeriod,
  type Turn,
} from '../core/model.ts'
import { allPeriods } from '../core/periods.ts'
import { DEFAULT_SETTINGS } from '../core/team.ts'
import { DRAGGED_PROJECT } from './ByPriority.tsx'
import { spanText } from './parts.tsx'
import { elementWithId, projectHref } from './route.ts'
import {
  allProjects,
  open,
  pause,
  projectCalled,
  services,
  setUp,
  slowAnswer,
  TODAY,
} from './testing.tsx'
import { barId } from './useBarDrag.ts'

setUp()

/** The test browser has no layout: here, one pixel is one day, and the pointer is over `row`. */
const dragBar = (
  bar: HTMLElement,
  days: number,
  row: HTMLElement | null,
  part: 'start' | 'end' | null = null,
): void => {
  const track = bar.closest('.track')
  if (!track) {
    throw new Error('No track')
  }
  track.getBoundingClientRect = () => new DOMRect(0, 0, 91, 60)
  bar.setPointerCapture = vi.fn()
  // As if a message covers it.
  document.elementsFromPoint = () => [document.createElement('p'), ...(row ? [row] : [])]
  const at = (clientX: number): PointerEventInit => ({
    clientX,
    clientY: 300,
    button: 0,
    pointerType: 'mouse',
  })
  const held = part === null ? bar : bar.querySelector(`.pull.${part}`)
  if (!held) {
    throw new Error('Nothing to pull')
  }
  fireEvent.pointerDown(held, at(100))
  fireEvent.pointerMove(bar, at(100 + days))
}
const rowOf = (name: string): HTMLElement => screen.getByText(name, { selector: 'b, .name' })
const barOf = (title: string): HTMLElement =>
  screen.getByRole('link', {
    name: new RegExp(String.raw`^${title}, (not planned yet|no end date|\w+ \d)`),
  })

it('suggests a schedule, applies it only when accepted, and undoes it', async () => {
  const user = await open('#plan', 'Cycle 7')
  const before = await services.planStore.load()
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Suggested schedule' }))
  dialog.getByText('Ana Souza owns it. It can start right away.')
  dialog.getByText(/It starts right after “Team invitations without support”, which blocks it\./u)
  dialog.getByText(
    /^8 weeks plus the buffer is longer than what is left of Cycle 7 from the next working day\. Make it smaller/u,
  )
  dialog.getByRole('button', { name: 'Move to Cycle 8: Import from other tools' })
  expect(await services.planStore.load()).toStrictEqual(before)

  await user.click(dialog.getByRole('button', { name: 'Use this schedule' }))
  await screen.findByText('The schedule for Cycle 7 is in place.')
  // Suggesting again finds nothing, although one project still does not fit.
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const again = within(screen.getByRole('dialog', { name: 'Suggested schedule' }))
  again.getByText(
    /^The tool has nothing to change by itself, but this needs a decision from you\./u,
  )
  again.getByText('Import from other tools')
  expect(again.queryByRole('button', { name: 'Use this schedule' })).toBeNull()
  await user.click(again.getByRole('button', { name: 'Close' }))
  const planned = await projectCalled('Import from spreadsheets')
  expect(planned.plan.personIds).toStrictEqual(['person-2'])
  expect(planned.project.startOn).toBe('2026-04-01')
  expect((await projectCalled('Import from other tools')).project.startOn).toBeNull()
  expect((await services.planStore.load()).periods[0]?.turns).toHaveLength(7)

  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    const { project, plan } = await projectCalled('Import from spreadsheets')
    expect([project.startOn, project.dueOn, plan.personIds, plan.suggested]).toStrictEqual([
      null,
      null,
      [],
      null,
    ])
  })
  const turns = (await services.planStore.load()).periods[0]?.turns ?? []
  expect(turns.filter(({ personIds }) => personIds.length > 0)).toHaveLength(4)
})

it('takes back a suggestion that no longer fits, and undo brings it all back', async () => {
  const { project } = await projectCalled('Import from other tools')
  const suggested = { startOn: '2026-04-20', dueOn: '2026-05-01', personId: 'person-4' }
  await services.tracker.updateProject(project.id, { startOn: '2026-04-20', dueOn: '2026-05-01' })
  await services.planStore.updatePlan(project.id, { suggested })
  await services.planStore.setWorksOn(project.id, 'person-4', true)
  await services.planStore.updateTeam('core', { supportPeople: 2 })
  type Saved = { projects: Project[]; plans: ProjectPlan[]; turns: Turn[] | undefined }
  const load = async (): Promise<Saved> => {
    const plan = await services.planStore.load()
    const { projects } = await services.tracker.load()
    const turns = plan.periods[0]?.turns.filter(({ personIds }) => personIds.length > 0)
    return { projects, plans: plan.plans, turns }
  }
  const before = await load()

  // Only what the tool chose goes away.
  await services.planStore.updatePlan(project.id, { suggested: { ...suggested, personId: null } })
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  screen.getByText(/Its suggested dates go away\.$/u)
  cleanup()
  await services.planStore.updatePlan(project.id, { suggested })
  await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  screen.getByText(/Its suggested dates and person go away\.$/u)
  await user.click(screen.getByRole('button', { name: 'Use this schedule' }))
  await screen.findByText('The schedule for Cycle 7 is in place.')
  const after = await projectCalled(project.title)
  expect([
    after.project.startOn,
    after.project.dueOn,
    after.plan.personIds,
    after.plan.suggested,
  ]).toStrictEqual([null, null, [], null])

  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await load()).toStrictEqual(before)
  })
})

it('asks for a new end date for projects that should be finished', async () => {
  const { project } = await projectCalled('Team invitations without support')
  await services.tracker.updateProject(project.id, { dueOn: '2026-03-30' })
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const section = screen.getByText('First, check these end dates').closest('section')
  if (!section) {
    throw new Error('No section')
  }
  within(section).getByRole('link', { name: project.title })
})

it('starts the next period right after this one, empties its turns, and undoes it', async () => {
  const turn = { from: '2026-05-18', to: '2026-05-31', personIds: ['person-1'] }
  await services.planStore.saveTurn('core-8', turn)
  const next = async (): Promise<StoredPeriod | undefined> =>
    (await services.planStore.load()).periods.find(({ id }) => id === 'core-8')
  const before = await next()
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Edit period' }))
  expect(screen.queryByLabelText('First day')).not.toBeNull()
  fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2026-05-19' } })
  await user.click(screen.getByRole('button', { name: 'Save period' }))
  await screen.findByText(
    /^Cycle 7 now ends May 19\. Cycle 8 is now May 20 to .+\. Support turns in Cycle 8 that had not started are cleared\.$/u,
  )
  expect(await next()).toMatchObject({ startOn: '2026-05-20', endOn: before?.endOn, turns: [] })
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await next()).toStrictEqual(before)
  })
})

it('saves one change at a time', async () => {
  const { planStore } = services
  const log: string[] = []
  services.planStore = {
    ...planStore,
    updatePlan: async (key, fields) => {
      log.push('start')
      await new Promise((resolve) => {
        setTimeout(resolve, 20)
      })
      await planStore.updatePlan(key, fields)
      log.push('end')
    },
  }
  const user = await open('#plan', 'Cycle 7')
  screen.getByRole('button', { name: /: Security audit export\./u }).focus()
  await user.keyboard('{ArrowDown}{ArrowDown}')
  await waitFor(() => {
    expect(log).toStrictEqual(['start', 'end', 'start', 'end'])
  })
})

it('changes the priority by dragging, and with the arrow keys', async () => {
  const user = await open('#plan', 'Cycle 7')
  const order = (): string[] =>
    screen.getAllByRole('button', { name: /^Priority/u }).map((one) => one.textContent)
  const grip = (title: string): HTMLElement =>
    screen.getByRole('button', { name: new RegExp(String.raw`: ${title}\.`) })
  const last = 'Import from other tools'
  expect(grip(last).textContent).toBe('8')

  const dataTransfer = { setData: vi.fn() }
  const first = grip('Security audit export').closest('li')
  if (!first) {
    throw new Error('No row')
  }
  fireEvent.dragStart(grip(last), { dataTransfer })
  fireEvent.dragOver(first, { dataTransfer })
  fireEvent.drop(first, { dataTransfer })
  await waitFor(() => {
    expect(grip(last).textContent).toBe('1')
  })

  grip(last).focus()
  await user.keyboard('{ArrowUp}{ArrowDown}')
  await waitFor(() => {
    expect(grip(last).textContent).toBe('2')
  })
  expect(document.activeElement).toBe(grip(last))
  expect(order()).toStrictEqual(['1', '2', '3', '4', '5', '6', '7', '8'])
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(() => {
    expect(grip(last).textContent).toBe('1')
  })
})

it('warns about someone put on support by hand, without stopping it', async () => {
  const user = await open('#people', 'Cycle 7')
  const [, turn] = screen.getAllByLabelText(/^On support/u)
  if (!turn) {
    throw new Error('No turn')
  }
  await user.selectOptions(turn, 'Leo Martin')
  await screen.findByText('Leo Martin is not in the rotation.')
  expect((await services.planStore.load()).periods[0]?.turns.at(-1)?.personIds).toStrictEqual([
    'person-5',
  ])
})

it('opens on the period that includes today', async () => {
  const [current] = (await services.planStore.load()).periods
  if (!current) {
    throw new Error('No period in the sample data')
  }
  await services.planStore.createPeriod({
    ...current,
    id: 'old',
    name: 'Last quarter',
    startOn: '2025-01-01',
    endOn: '2025-03-31',
  })
  await open('#plan', 'Cycle 7')
  screen.getByRole('heading', { level: 1, name: 'Cycle 7' })
})

it('keeps unfinished projects in sight when their period is over', async () => {
  const { periods } = await services.planStore.load()
  const next = periods.find((one) => one.id === 'core-8')
  if (!next) {
    throw new Error('No next period')
  }
  services.today = () => next.startOn
  const user = await open('#plan', 'Cycle 8')
  screen.getByRole('heading', { name: 'Not finished in earlier periods' })
  const row = screen.getByRole('link', { name: 'Security audit export' }).closest('li')
  if (!row) {
    throw new Error('No row')
  }
  await user.click(within(row).getByRole('button', { name: /^Add to Cycle 8/u }))
  await waitFor(async () => {
    expect((await projectCalled('Security audit export')).period?.id).toBe('core-8')
  })
  expect(screen.queryByRole('link', { name: 'New billing emails' })).toBeNull()
  const { plan } = await projectCalled('Security audit export')
  const others = (await allProjects()).filter(
    (one) => one.period?.id === 'core-8' && one.project.title !== 'Security audit export',
  )
  expect(others.every((one) => one.plan.rank < plan.rank)).toBe(true)

  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect((await projectCalled('Security audit export')).period?.id).toBe('core-7')
  })
})

it('leaves delivered projects out of the backlog', async () => {
  const { project } = await projectCalled('Dark mode for reports')
  await services.tracker.updateProject(project.id, { finishedOn: TODAY })
  await open('#plan', 'Cycle 7')
  expect(screen.queryByRole('link', { name: project.title })).toBeNull()
})

it('adds a project to the backlog', async () => {
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Add project' }))
  const dialog = within(screen.getByRole('dialog'))
  await user.type(dialog.getByLabelText('Name: what will customers get?'), 'Fewer emails')
  await user.selectOptions(dialog.getByLabelText('Period'), 'Backlog')
  await user.click(dialog.getByRole('button', { name: 'Add project' }))
  await screen.findByRole('link', { name: 'Fewer emails' })
  expect((await projectCalled('Fewer emails')).period).toBeNull()
})

it('says so when a change is not saved, and does not offer an undo', async () => {
  vi.spyOn(console, 'error').mockReturnValue()
  const title = 'Dark mode for reports'
  services.planStore = {
    ...services.planStore,
    updatePlan: async () => {
      throw new Error('Offline')
    },
  }
  const user = await open('#plan', 'Cycle 7')
  const row = screen.getByRole('link', { name: title }).closest('li')
  if (!row) {
    throw new Error('No row')
  }
  await user.click(within(row).getByRole('button'))
  await screen.findByText('That change could not be saved. Try again.')
  expect(screen.queryByRole('button', { name: 'Undo', hidden: true })).toBeNull()
})

it('adds a project once, also when someone presses Enter twice', async () => {
  const user = await open('#plan', 'Cycle 7')
  const { answer, finish } = slowAnswer()
  const { createProject } = services.tracker
  const create = vi.spyOn(services.tracker, 'createProject').mockImplementation(async (...args) => {
    await answer
    return createProject(...args)
  })
  await user.click(screen.getByRole('button', { name: 'Add project' }))
  const dialog = within(screen.getByRole('dialog'))
  const name = dialog.getByLabelText('Name: what will customers get?')
  await user.type(name, 'Fewer emails{Enter}{Enter}')
  expect(dialog.getByRole('button', { name: 'Saving…' })).toHaveProperty('disabled', true)
  finish()
  await screen.findByText(/^Added “Fewer emails”/u)
  expect(create).toHaveBeenCalledTimes(1)
})

it('leaves a new dialog open when the one before it is saved', async () => {
  const user = await open('#plan', 'Cycle 7')
  const { answer, finish } = slowAnswer()
  const { createProject } = services.tracker
  services.tracker.createProject = async (...args) => {
    await answer
    return createProject(...args)
  }
  const name = (): HTMLElement => screen.getByLabelText('Name: what will customers get?')
  await user.click(screen.getByRole('button', { name: 'Add project' }))
  await user.type(name(), 'One{Enter}')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(screen.getByRole('button', { name: 'Add project' }))
  await user.type(name(), 'Two')
  finish()
  await screen.findByText(/^Added “One”/u)
  expect(name()).toHaveProperty('value', 'Two')
})

it('keeps the dialog and its text when the save fails', async () => {
  vi.spyOn(console, 'error').mockReturnValue()
  const user = await open('#plan', 'Cycle 7')
  services.tracker.createProject = async () => {
    throw new Error('Offline')
  }
  await user.click(screen.getByRole('button', { name: 'Add project' }))
  const dialog = within(screen.getByRole('dialog'))
  await user.type(dialog.getByLabelText('Name: what will customers get?'), 'Fewer emails')
  await user.click(dialog.getByRole('button', { name: 'Add project' }))
  await screen.findByText('That change could not be saved. Try again.')
  expect(dialog.getByLabelText('Name: what will customers get?')).toHaveProperty(
    'value',
    'Fewer emails',
  )
  screen.getByRole('dialog')
  // To try again.
  expect(dialog.getByRole('button', { name: 'Add project' })).toHaveProperty('disabled', false)
})

it('saves what is set for a person, and empties a support turn', async () => {
  const timeOff = [{ from: '2026-04-13', to: '2026-04-17' }]
  await services.planStore.saveMember('core', 'person-4', { projectsAtOnce: 3, timeOff })
  const turnsOfWei = async (): Promise<Turn[] | undefined> =>
    (await services.planStore.load()).periods[0]?.turns.filter(({ personIds }) =>
      personIds.includes('person-4'),
    )
  const before = (await turnsOfWei()) ?? []
  const user = await open('#people', 'Cycle 7')
  const [turn] = screen.getAllByLabelText<HTMLSelectElement>(/^On support/u).slice(-1)
  if (!turn) {
    throw new Error('No support turn')
  }
  await user.selectOptions(turn, 'Wei Chen')
  await waitFor(async () => {
    expect(await turnsOfWei()).toHaveLength(before.length + 1)
  })
  await user.selectOptions(turn, 'Nobody')
  await waitFor(async () => {
    expect(await turnsOfWei()).toStrictEqual(before)
  })

  await user.click(screen.getByRole('link', { name: 'Team' }))
  await user.click(await screen.findByRole('button', { name: 'Edit Wei Chen' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Wei Chen' }))
  await user.clear(dialog.getByLabelText('Projects at once'))
  await user.click(dialog.getByLabelText('Takes support turns'))
  await user.click(dialog.getByRole('button', { name: /^Remove Apr/u }))
  await waitFor(async () => {
    const { teams, periods } = await services.planStore.load()
    const member = teams[0]?.members.find(({ personId }) => personId === 'person-4')
    expect(member).toMatchObject({ projectsAtOnce: null, takesTurns: false, timeOff: [] })
    expect(periods[0]?.turns.flatMap(({ personIds }) => personIds)).not.toContain('')
  })
})

it('has a link for every page, and goes back and forward', async () => {
  const user = await open('#plan-core-8', 'Cycle 8')
  screen.getByRole('link', { name: 'Previous period: Cycle 7' })
  await user.click(screen.getByRole('link', { name: 'By person' }))
  await waitFor(() => {
    expect(globalThis.location.hash).toBe('#people-core-8')
  })
  expect(document.title).toBe('Cycle 8, Core team · Plankeeper')

  // The Team page says nothing about a period, so the plan is still on the same one after it.
  await user.click(screen.getByRole('link', { name: 'Team' }))
  await screen.findByRole('heading', { level: 1, name: 'Core team' })
  await user.click(screen.getByRole('link', { name: 'Plan' }))
  await screen.findByRole('heading', { level: 1, name: 'Cycle 8' })
  expect(globalThis.location.hash).toBe('#people-core-8')

  await user.click(screen.getByRole('link', { name: 'Next period: Cycle 9' }))
  await screen.findByRole('heading', { level: 1, name: 'Cycle 9' })
  expect((await services.planStore.load()).periods.some(({ name }) => name === 'Cycle 9')).toBe(
    false,
  )
})

it('shows only the periods and the work of the chosen team', async () => {
  const user = await open('#people', 'Cycle 7')
  await user.selectOptions(screen.getByLabelText('Team'), 'Mobile team')
  await screen.findByRole('heading', { level: 1, name: 'Cycle 4' })
  screen.getByText('Mina Park')
  expect(screen.queryByText('Leo Martin')).toBeNull()

  await user.click(screen.getByRole('link', { name: 'Board' }))
  await screen.findByRole('heading', { level: 1, name: 'Mobile team board' })
  screen.getByText('Test with a slow connection')
  expect(screen.queryByText('Remove personal data from exports')).toBeNull()
  await user.selectOptions(screen.getByLabelText('Team'), 'Core team')
  await screen.findByText('Remove personal data from exports')
  expect(globalThis.location.hash).toBe('#board-core')
})

it('opens the period of today for a link to one that is gone', async () => {
  await open('#plan-mobile-2020-01-01', 'Cycle 4')
  screen.getByRole('heading', { level: 1, name: 'Cycle 4' })
})

it('says when a project only misses a start date', async () => {
  const { project } = await projectCalled('Sharing outside the company')
  await services.planStore.setWorksOn(project.id, 'person-5', true)
  await open('#people-core-8', 'Cycle 8')
  screen.getByText('On 1 project without a start date')
})

it('moves a project to someone else by dragging it, and undoes it', async () => {
  const user = await open('#people', 'Cycle 7')
  const title = 'Import from spreadsheets'
  const before = await projectCalled(title)
  dragBar(barOf(title), 48, rowOf('Leo Martin'))
  await screen.findByText(/^May 19 to .* Leo Martin, owned by Ana Souza$/u)
  expect(await projectCalled(title)).toStrictEqual(before)
  fireEvent.pointerUp(barOf(title))

  await screen.findByText(
    /^“Import from spreadsheets” is now May 19 to .*, with Leo Martin\. It ends after Cycle 7\.$/u,
  )
  const { project, plan } = await projectCalled(title)
  expect([project.startOn, plan.personIds]).toStrictEqual(['2026-05-19', ['person-5']])
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await projectCalled(title)).toStrictEqual(before)
  })
})

it('pulls the end of a project, and says how much later it is', async () => {
  await open('#plan', 'Cycle 7')
  const title = 'Team invitations without support'
  const { project } = await projectCalled(title)
  dragBar(barOf(title), 7, null, 'end')
  await screen.findByText(/ends 5 working days later/u)
  fireEvent.pointerUp(barOf(title))
  await waitFor(async () => {
    const now = (await projectCalled(title)).project
    expect(now.startOn).toBe(project.startOn)
    expect(now.dueOn !== null && project.dueOn !== null && now.dueOn > project.dueOn).toBe(true)
  })
})

it('warns when a shorter bar leaves less time than the project needs', async () => {
  await open('#people', 'Cycle 7')
  const { project } = await projectCalled('Team invitations without support')
  dragBar(barOf(project.title), -14, null, 'end')
  await screen.findByText(/^Needs \S+ weeks?, but its dates leave only \S+$/u, {
    selector: '.draft-label strong',
  })
})

it('opens what the plan knows about a person from their name, and names the projects to check', async () => {
  const user = await open('#people', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Priya Nair' }))
  const type = (label: string, value: string): void => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  type('First day off', '2026-04-01')
  type('Last day off', '2026-04-10')
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByText(
    /^Changed the time off of Priya Nair\. It overlaps with “Team invitations without support”/u,
  )
})

it('says who is on support after a change, and undoes it', async () => {
  const user = await open('#people', 'Cycle 7')
  const [turn] = screen.getAllByLabelText(/^On support, /u)
  if (!(turn instanceof HTMLSelectElement)) {
    throw new Error('No turn')
  }
  const before = turn.value
  await user.selectOptions(turn, 'Leo Martin')
  await screen.findByText(/^Leo Martin is on support .+ now\.$/u)
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(() => {
    expect(turn.value).toBe(before)
  })
})

it('says how far an overdue project moves from its real end', async () => {
  const { project } = await projectCalled('Team invitations without support')
  await services.tracker.updateProject(project.id, { dueOn: '2026-03-20' })
  await open('#people', 'Cycle 7')
  dragBar(barOf(project.title), -7, null)
  await screen.findByText(/ · 5 working days earlier$/u)
})

it('gives an overdue project a new end where its edge is dropped, not before today', async () => {
  const { project } = await projectCalled('Team invitations without support')
  await services.tracker.updateProject(project.id, { dueOn: '2026-03-13' })
  await open('#people', 'Cycle 7')
  dragBar(barOf(project.title), 7, null, 'end')
  await screen.findByText(/ to Apr 7 · ends 17 working days later$/u)
  fireEvent.pointerUp(barOf(project.title))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.dueOn).toBe('2026-04-07')
  })
})

it('shows the end that follows when the start of a project without an end date moves', async () => {
  await open('#people', 'Cycle 7')
  const title = 'Search that forgives typos'
  dragBar(barOf(title), 7, null, 'start')
  await screen.findByText(/^from \w+ \d+ · /u)
  const width = (selector: string): string | undefined =>
    document.querySelector<HTMLElement>(selector)?.style.width
  const shown = width('.bar.draft')
  fireEvent.pointerUp(barOf(title))
  await screen.findByText(/^“Search that forgives typos” is now /u)
  await waitFor(() => {
    expect(document.querySelector('.bar.draft')).toBeNull()
  })
  expect(barOf(title).style.width).toBe(shown)
})

it('takes away what was set for a project that the tool cannot place, once accepted', async () => {
  const { project } = await projectCalled('Import from other tools')
  await services.tracker.updateProject(project.id, { startOn: '2026-04-06', dueOn: '2026-05-01' })
  await services.planStore.setWorksOn(project.id, 'person-4', true)
  const user = await open('#plan-core-7', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  await user.click(screen.getByText(/the way (it was|they were) set$/u))
  await user.click(
    screen.getByRole('button', { name: `Let the tool plan this project: ${project.title}` }),
  )
  screen.getByText(/ What you set for it goes away\.$/u)
  await user.click(screen.getByRole('button', { name: 'Use this schedule' }))
  await screen.findByText('The schedule for Cycle 7 is in place.')
  const now = await projectCalled(project.title)
  expect(now.project).toMatchObject({ startOn: null, dueOn: null })
  expect(now.plan.personIds).toStrictEqual([])
})

it('changes nothing when Escape stops a drag, or when it was a click', async () => {
  await open('#plan', 'Cycle 7')
  const title = 'Sign in with a passkey'
  const before = await projectCalled(title)
  dragBar(barOf(title), 10, null)
  await screen.findByText(/working days later/u)
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByText(/working days later/u)).toBeNull()
  fireEvent.pointerUp(barOf(title))
  expect(fireEvent.click(barOf(title))).toBe(false)

  dragBar(barOf(title), 2, null)
  fireEvent.pointerUp(barOf(title))
  expect(screen.queryByText(/working days later/u)).toBeNull()
  expect(fireEvent.click(barOf(title))).toBe(true)
  expect(await projectCalled(title)).toStrictEqual(before)
})

it('leaves a project without dates alone when its bar comes back to where it was', async () => {
  await open('#plan', 'Cycle 7')
  const title = 'Import from other tools'
  const before = await projectCalled(title)
  dragBar(barOf(title), 10, null)
  fireEvent.pointerMove(barOf(title), { clientX: 100, clientY: 300 })
  fireEvent.pointerUp(barOf(title))
  await pause(50)
  expect(await projectCalled(title)).toStrictEqual(before)
})

it('moves a bar with the keyboard, and keeps the focus on it', async () => {
  const user = await open('#people', 'Cycle 7')
  const title = 'Sign in with a passkey'
  const { project } = await projectCalled(title)
  barOf(title).focus()
  // Tom Becker is above Wei Chen.
  await user.keyboard('{ArrowRight}{ArrowRight}{Shift>}{ArrowRight}{/Shift}{ArrowDown}')
  const said = screen.getByText(/Enter to keep it, Escape to cancel\./u)
  expect(said.textContent).toMatch(/Wei Chen/u)
  await user.keyboard('{Enter}')
  await screen.findByText(/^“Sign in with a passkey” is now .*, with Wei Chen\. Its end was /u)
  const now = await projectCalled(title)
  expect(now.plan.personIds).toStrictEqual(['person-4'])
  expect(now.project.startOn !== null && now.project.startOn > (project.startOn ?? '')).toBe(true)
  await waitFor(() => {
    expect(document.activeElement).toBe(barOf(title))
  })
})

it('warns when a move would give someone too many projects at once', async () => {
  await open('#people', 'Cycle 7')
  dragBar(barOf('Team invitations without support'), 0, rowOf('Leo Martin'))
  fireEvent.pointerUp(barOf('Team invitations without support'))
  await screen.findByText(/is now .*, with Leo Martin\.$/u)
  dragBar(barOf('Import from spreadsheets'), 0, rowOf('Leo Martin'))
  await screen.findByText('Leo Martin would have 2 projects at once')
})

it('changes only the person when the mouse drifts sideways, and starts tomorrow at the earliest', async () => {
  await open('#people', 'Cycle 7')
  const title = 'Sign in with a passkey'
  const { project } = await projectCalled(title)
  dragBar(barOf(title), 9, rowOf('Leo Martin'))
  fireEvent.pointerUp(barOf(title))
  await screen.findByText(/is now .*, with Leo Martin\.$/u)
  const now = await projectCalled(title)
  expect([now.project.startOn, now.plan.personIds]).toStrictEqual([project.startOn, ['person-5']])

  dragBar(barOf('Import from spreadsheets'), 0, rowOf('Priya Nair'))
  await screen.findByText(/^Apr 1 to /u)
})

it('pulls the start of work that has started, or moves all of it, and undoes it', async () => {
  const user = await open('#people', 'Cycle 7')
  const title = 'Team invitations without support'
  const before = await projectCalled(title)
  dragBar(barOf(title), 7, null, 'start')
  await screen.findByText(/ · starts 5 working days later$/u)
  fireEvent.pointerUp(barOf(title))
  await screen.findByText(/^“Team invitations without support” is now /u)
  const pulled = await projectCalled(title)
  expect(pulled.project.startOn).toBe(addDays(before.project.startOn ?? '', 7))
  expect(pulled.project.dueOn).toBe(before.project.dueOn)
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await projectCalled(title)).toStrictEqual(before)
  })

  dragBar(barOf(title), 7, null)
  await screen.findByText(/ · 5 working days later$/u)
  fireEvent.pointerUp(barOf(title))
  await waitFor(async () => {
    const { project } = await projectCalled(title)
    expect([project.startOn, project.dueOn]).toStrictEqual([
      addDays(before.project.startOn ?? '', 7),
      addDays(before.project.dueOn ?? '', 7),
    ])
  })
})

it('says so when a new start means that work has not started, or has', async () => {
  const user = await open('#people', 'Cycle 7')
  const title = 'Team invitations without support'
  dragBar(barOf(title), 60, null, 'start')
  await screen.findByText(/ · no longer counts as started$/u)
  fireEvent.keyDown(document, { key: 'Escape' })
  barOf('Import from spreadsheets').focus()
  await user.keyboard('{Alt>}{ArrowLeft}{/Alt}')
  screen.getByText(/ · counts as started/u, { selector: '.draft-label' })
})

it('takes an end that is beyond the timeline to the pointer', async () => {
  const title = 'Team invitations without support'
  const { project } = await projectCalled(title)
  await services.tracker.updateProject(project.id, { dueOn: '2026-07-31' })
  await open('#plan', 'Cycle 7')
  // Cycle 7 ends on May 13, and the pointer pulls its right edge from there to a Saturday.
  dragBar(barOf(title), -4, null, 'end')
  await screen.findByText(/ to May 8 · ends /u)
})

it('ends up in the same place with the keys, whoever is passed on the way', async () => {
  const user = await open('#people', 'Cycle 7')
  const title = 'Activity history for admins'
  dragBar(barOf(title), 0, rowOf('Leo Martin'))
  const byMouse = (await screen.findByText(/^Apr 15 to .* Leo Martin/u)).textContent
  fireEvent.keyDown(document, { key: 'Escape' })
  barOf(title).focus()
  const steps = '{ArrowDown}'.repeat(6)
  await user.keyboard(steps)
  expect(
    screen.getByText(/^Apr 15 to .* Leo Martin/u, { selector: '.draft-label' }).firstChild
      ?.textContent,
  ).toBe(byMouse)
})

it('sums up how the period is going', async () => {
  await open('#plan', 'Cycle 7')
  const facts = [...document.querySelectorAll('.summary li')].map((one) => one.textContent)
  expect(facts).toStrictEqual([
    '1 of 9 projects delivered',
    '1 late or likely late',
    '1 needs attention',
    '3 not planned yet',
    '1 on track',
    '1 too early to tell',
    '1 not started yet',
    expect.stringMatching(/^Nobody on support from /u),
  ])
  screen.getByText(/^Likely late, \w+ \d+ at best$/u)
})

it('says whether a delivered project was on time, also against a firm date that moved', async () => {
  const { project } = await projectCalled('Security audit export')
  await services.tracker.updateProject(project.id, {
    dueOn: '2026-03-20',
    finishedOn: '2026-03-27',
  })
  await services.planStore.updatePlan(project.id, { firmOn: '2026-03-13' })
  await open('#plan-core-7', 'Cycle 7')
  screen.getByText('Delivered 7 days after its firm end date of Mar 20 (was Mar 13)')
})

it('has one thing to do in an empty period, and names what is still going on', async () => {
  const { project } = await projectCalled('Team invitations without support')
  await services.tracker.updateProject(project.id, { dueOn: '2027-01-15' })
  await open('#plan-core-2026-08-13', 'Cycle 9')
  expect(screen.queryByRole('button', { name: 'Suggest a schedule' })).toBeNull()
  expect(screen.queryByRole('list', { name: 'Legend' })).toBeNull()
  screen.getByText(/^Still going on from other periods:/u)
})

it('keeps the period of today when the next one is used first', async () => {
  const { planStore } = services
  const periodLength = { count: 14, unit: 'day' } as const
  await planStore.createTeam({
    ...DEFAULT_SETTINGS,
    id: 'data',
    name: 'Data team',
    members: [],
    periodLength,
  })
  await planStore.createPeriod({
    id: 'data-1',
    teamId: 'data',
    name: 'Sprint 1',
    startOn: '2026-03-15',
    endOn: '2026-03-28',
    turns: [],
  })
  const user = await open('#plan-data', 'Sprint 2')
  await user.click(screen.getByRole('link', { name: 'Next period: Sprint 3' }))
  await user.click(
    await screen.findByRole('button', { name: 'Add to Sprint 3: Dark mode for reports' }),
  )
  await screen.findByText('Moved “Dark mode for reports” to Sprint 3.')
  await user.click(screen.getByRole('link', { name: 'Previous period: Sprint 2' }))
  await screen.findByRole('heading', { level: 1, name: 'Sprint 2' })
})

it('counts what earlier periods left unfinished, and shows how it is going', async () => {
  await services.planStore.updatePeriod('core-7', { endOn: '2026-03-30' })
  await services.planStore.updatePeriod('core-8', { startOn: TODAY })
  await open('#plan-core-8', 'Cycle 8')
  const toList = screen.getByRole('button', { name: 'not finished from earlier periods' })
  expect(toList.closest('li')?.textContent).toMatch(
    /\(1 late or likely late, \d needs? attention\)$/u,
  )
  expect(screen.queryByText(/of 0 projects/u)).toBeNull()
  const left = screen.getByRole('link', { name: 'Security audit export' }).closest('li')
  if (!left) {
    throw new Error('No row')
  }
  within(left).getByText(/^Marc Tremblay and Tom Becker · .+ to .+, firm$/u)
  within(left).getByText('3 of 8 issues done')
  within(left).getByText(/^Likely late/u)
})

it('starts a new screen at its top, but keeps the place on the way back', async () => {
  const scrollTo = vi.spyOn(globalThis, 'scrollTo').mockReturnValue()
  const user = await open('#plan-core-7', 'Cycle 7')
  await waitFor(() => {
    expect(scrollTo).toHaveBeenCalledTimes(1)
  })
  // The test browser gives a new screen what it kept about the last one.
  globalThis.addEventListener(
    'hashchange',
    () => {
      globalThis.history.replaceState(null, '')
    },
    { once: true, capture: true },
  )
  await user.click(screen.getByRole('link', { name: 'Board' }))
  await screen.findByRole('heading', { level: 1, name: 'Core team board' })
  await waitFor(() => {
    expect(scrollTo).toHaveBeenCalledTimes(2)
  })
  globalThis.history.back()
  await screen.findByRole('heading', { level: 1, name: 'Cycle 7' })
  expect(scrollTo).toHaveBeenCalledTimes(2)
})

it('closes the dialog for a new team with Back, and leaves it closed', async () => {
  const user = await open('#plan-core-7', 'Cycle 7')
  await user.click(screen.getByRole('link', { name: 'Board' }))
  await screen.findByRole('heading', { level: 1, name: 'Core team board' })
  await user.selectOptions(screen.getByLabelText('Team'), 'New team…')
  screen.getByRole('dialog', { name: 'New team' })
  globalThis.history.back()
  await screen.findByRole('heading', { level: 1, name: 'Cycle 7' })
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(screen.getByRole('link', { name: 'Board' }))
  await screen.findByRole('heading', { level: 1, name: 'Core team board' })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('names the other team of a project that keeps someone busy', async () => {
  const { planStore } = services
  const { project } = await projectCalled('Offline access on phones')
  await planStore.setWorksOn(project.id, 'person-1', true)
  await open('#people-core-7', 'Cycle 7')
  screen.getByRole('link', { name: /^Offline access on phones, planned in Mobile/u })
})

it('shows a project without dates only in its own period', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  await services.planStore.updatePlan(project.id, { periodId: 'core-8', durationWeeks: null })
  await services.planStore.setWorksOn(project.id, 'person-1', true)
  await open('#people-core-8', 'Cycle 8')
  screen.getByRole('link', { name: /Say how long it takes/u })
  cleanup()
  await open('#people-core-7', 'Cycle 7')
  expect(screen.queryByRole('link', { name: /Say how long it takes/u })).toBeNull()
})

it('shows what a suggestion replaces, and lets the tool choose again for what was set', async () => {
  const user = await open('#plan-core-7', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  await user.click(screen.getByRole('button', { name: 'Use this schedule' }))
  await screen.findByText('The schedule for Cycle 7 is in place.')
  const { project, plan } = await projectCalled('Import from spreadsheets')
  await services.planStore.setWorksOn(project.id, plan.personIds[0] ?? '', false)
  await services.planStore.setWorksOn(project.id, 'person-4', true)
  await services.planStore.updatePlan(project.id, { suggested: null })
  cleanup()

  const again = await open('#plan-core-7', 'Cycle 7')
  await again.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  await again.click(screen.getByText(/the way (it was|they were) set$/u))
  await again.click(
    screen.getByRole('button', { name: `Let the tool plan this project: ${project.title}` }),
  )
  // Nothing is saved before someone uses the schedule, and what was set can still be kept.
  const expectNoChange = async (): Promise<void> => {
    const now = await projectCalled(project.title)
    expect([now.project, now.plan.personIds]).toStrictEqual([project, ['person-4']])
  }
  await expectNoChange()
  await again.click(screen.getByRole('button', { name: `Keep what you set: ${project.title}` }))
  expect(screen.queryByRole('button', { name: 'Use this schedule' })).toBeNull()
  await again.click(
    screen.getByRole('button', { name: `Let the tool plan this project: ${project.title}` }),
  )
  screen.getByText(/^Was Wei Chen, /u)
  await again.click(screen.getByRole('button', { name: 'Use this schedule' }))
  await screen.findByText('The schedule for Cycle 7 is in place.')
  expect((await projectCalled(project.title)).plan.personIds).toStrictEqual(plan.personIds)
  await again.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => {
    const { project: now, plan: after } = await projectCalled(project.title)
    expect([now, after.personIds]).toStrictEqual([project, ['person-4']])
  })
})

it('names the turns that a shorter period loses, and can make new periods as short', async () => {
  await services.planStore.saveTurn('core-7', {
    from: '2026-04-27',
    to: '2026-05-10',
    personIds: ['person-1'],
  })
  const { periods } = await services.planStore.load()
  if (periods.every(({ id }) => id !== 'core-7')) {
    throw new Error('No period')
  }
  const user = await open('#plan-core-7', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Edit period' }))
  expect(screen.queryByRole('checkbox')).toBeNull()
  fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2026-04-20' } })
  screen.getByText(/^After it comes Cycle 8, Apr 21 to /u)
  await user.click(screen.getByRole('button', { name: 'Save period' }))
  await screen.findByText(/Support turns in Cycle 7 after Apr 20 are removed\./u)
  const lengthNow = async (): Promise<PeriodLength | undefined> =>
    (await services.planStore.load()).teams[0]?.periodLength
  const before = await lengthNow()

  await user.click(screen.getByRole('button', { name: 'Edit period' }))
  await user.click(screen.getByRole('checkbox', { name: /^Make new periods 68 days long too/u }))
  await user.click(screen.getByRole('button', { name: 'Save period' }))
  await screen.findByText('New periods are 68 days long.')
  expect(await lengthNow()).toStrictEqual({ count: 68, unit: 'day' })
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await lengthNow()).toStrictEqual(before)
  })
})

it('brings what is left to the top of the next period at once, and undoes it', async () => {
  await services.planStore.updatePeriod('core-7', { endOn: '2026-03-30' })
  await services.planStore.updatePeriod('core-8', { startOn: TODAY })
  const before = (await services.tracker.load()).projects
  const plansBefore = (await services.planStore.load()).plans
  const user = await open('#plan-core-8', 'Cycle 8')
  await user.click(screen.getByRole('button', { name: 'Add all to Cycle 8' }))
  await screen.findByText(/^Moved 8 projects to the top of Cycle 8\./u)
  expect(screen.queryByRole('heading', { name: 'Not finished in earlier periods' })).toBeNull()
  const titles = [...document.querySelectorAll('.time-row .what a')].map((one) => one.textContent)
  expect(titles[0]).toBe('Security audit export')
  expect(titles.at(-1)).toBe('Sharing outside the company')
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByRole('heading', { name: 'Not finished in earlier periods' })
  expect((await services.tracker.load()).projects).toStrictEqual(before)
  expect((await services.planStore.load()).plans).toStrictEqual(plansBefore)
})

it('gives started projects an end date when all of them move, and says who needs one', async () => {
  await services.planStore.updatePeriod('core-7', { endOn: '2026-03-30' })
  await services.planStore.updatePeriod('core-8', { startOn: TODAY })
  const first = await projectCalled('Security audit export')
  const other = await projectCalled('Search that forgives typos')
  const without = async (id: string, daysAgo: number): Promise<void> => {
    await services.tracker.updateProject(id, { startOn: addDays(TODAY, -daysAgo), dueOn: null })
    await services.planStore.updatePlan(id, { durationWeeks: 4, firmOn: null })
  }
  await without(first.project.id, 5)
  await without(other.project.id, 60)
  const unknown = await projectCalled('File uploads on the new storage')
  await services.tracker.updateProject(unknown.project.id, { dueOn: null })
  await services.planStore.updatePlan(unknown.project.id, { durationWeeks: null })
  const user = await open('#plan-core-8', 'Cycle 8')
  await user.click(screen.getByRole('button', { name: 'Add all to Cycle 8' }))
  await screen.findByText(
    / 1 got an end date\. 1 needs an end date from you\. 1 needs a duration\.$/u,
  )
  expect((await projectCalled(first.project.title)).project.dueOn).not.toBeNull()
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => {
    expect((await projectCalled(first.project.title)).project.dueOn).toBeNull()
  })
})

it('shows the estimate of a started project that has no end date', async () => {
  const { project } = await projectCalled('File uploads on the new storage')
  await services.tracker.updateProject(project.id, { startOn: addDays(TODAY, -5), dueOn: null })
  await services.planStore.updatePlan(project.id, { durationWeeks: 4, firmOn: null })
  await open('#plan-core-7', 'Cycle 7')
  const row = screen.getByRole('link', { name: project.title }).closest<HTMLElement>('.time-row')
  within(row ?? document.body).getByText(/^Expected around .*, at its planned pace$/u)
})

it('counts a project once for support when it moves, so it gets the end that its page offers', async () => {
  await services.planStore.updatePeriod('core-7', { endOn: '2026-03-30' })
  await services.planStore.updatePeriod('core-8', { startOn: TODAY })
  const { project, plan } = await projectCalled('Security audit export')
  const [personId = ''] = plan.personIds
  // Only this project, and support right away in the new period.
  const everything = await allProjects()
  for (const one of everything) {
    for (const id of one.plan.personIds) {
      await services.planStore.setWorksOn(one.project.id, id, false)
    }
  }
  await services.planStore.setWorksOn(project.id, personId, true)
  await services.planStore.saveMember('core', personId, { projectsAtOnce: 2 })
  await services.planStore.saveTurn('core-8', {
    from: addDays(TODAY, 1),
    to: addDays(TODAY, 14),
    personIds: [personId],
  })
  await services.tracker.updateProject(project.id, { startOn: addDays(TODAY, -5), dueOn: null })
  await services.planStore.updatePlan(project.id, { durationWeeks: 4, firmOn: null })
  const user = await open('#plan-core-8', 'Cycle 8')
  await user.click(screen.getByRole('button', { name: 'Add all to Cycle 8' }))
  await screen.findByText(/^Moved 8 projects to the top of Cycle 8\./u)
  const { dueOn } = (await projectCalled(project.title)).project
  expect(dueOn).not.toBeNull()
  await services.tracker.updateProject(project.id, { dueOn: null })
  const stored = await services.planStore.load()
  const { periods } = allPeriods(stored.teams, stored.periods, TODAY)
  const projects = await allProjects()
  const now = projects.find((one) => one.project.id === project.id)
  expect(now && plannedEnd(now, { projects, periods, today: TODAY })).toBe(dueOn)
})

it('keeps count of what a period did not finish, after it moved on', async () => {
  await services.planStore.updatePeriod('core-7', { endOn: '2026-03-30' })
  await services.planStore.updatePeriod('core-8', { startOn: TODAY })
  const user = await open('#plan-core-8', 'Cycle 8')
  await user.click(screen.getByRole('button', { name: 'Add all to Cycle 8' }))
  await screen.findByText(/^Moved 8 projects to the top of Cycle 8\./u)
  expect(screen.getAllByText(/ · from Cycle 7$/u)).toHaveLength(8)
  await user.click(screen.getByRole('link', { name: 'Previous period: Cycle 7' }))
  await screen.findByRole('heading', { level: 1, name: 'Cycle 7' })
  const facts = [...document.querySelectorAll('.summary li')].map((one) => one.textContent)
  expect(facts).toStrictEqual(['1 of 9 projects delivered', '8 not finished, and moved on'])
  screen.getByRole('heading', { name: 'Not finished in this period, and moved on' })
  expect(screen.getAllByText('Now in Core team, Cycle 8')).toHaveLength(8)
  // They are not named a second time as work of another period.
  expect(screen.queryByText(/^Still going on from other periods:/u)).toBeNull()

  // Back in the period that they came from, they never left it.
  await user.click(screen.getByRole('link', { name: 'Security audit export' }))
  await user.selectOptions(await screen.findByLabelText('Period'), 'Core team, Cycle 7')
  await waitFor(async () => {
    const { plan } = await projectCalled('Security audit export')
    expect([plan.periodId, plan.leftPeriodIds]).toStrictEqual(['core-7', []])
  })
})

it('leads from a period that is over to where the rest waits', async () => {
  await services.planStore.updatePeriod('core-7', { endOn: '2026-03-30' })
  await services.planStore.updatePeriod('core-8', { startOn: TODAY })
  const user = await open('#plan-core-7', 'Cycle 7')
  expect(screen.queryByRole('button', { name: 'Add project' })).toBeNull()
  await user.click(screen.getByRole('link', { name: 'See the rest in Cycle 8' }))
  await screen.findByRole('heading', { level: 1, name: 'Cycle 8' })
})

it('does not ask for projects in a period that is over', async () => {
  await services.planStore.updatePeriod('core-7', { endOn: '2026-03-30' })
  const { plans } = await services.planStore.load()
  for (const { projectId, periodId } of plans) {
    if (periodId === 'core-7') {
      await services.planStore.updatePlan(projectId, { periodId: null })
    }
  }
  await open('#plan-core-7', 'Cycle 7')
  await screen.findByText('No projects in this period.')
  expect(screen.queryByText(/^No projects yet/u)).toBeNull()
})

it('says when an unused period starts, because its end moves along', async () => {
  const user = await open('#plan-mobile-4', 'Cycle 4')
  await user.click(screen.getByRole('button', { name: 'Edit period' }))
  fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2026-06-30' } })
  await user.click(screen.getByRole('button', { name: 'Save period' }))
  await screen.findByText('Cycle 4 now ends Jun 30. Cycle 5 is now Jul 1 to Aug 11.')
})

it('says from when, for a project without an end that moved', async () => {
  const { projects } = await services.tracker.load()
  const { id } = projects.find(({ title }) => title === 'Activity history for admins') ?? {}
  if (id === undefined) {
    throw new Error('No project')
  }
  await services.planStore.updatePlan(id, { durationWeeks: null })
  await services.tracker.updateProject(id, { startOn: '2026-04-06' })
  await open('#plan-core-7', 'Cycle 7')
  const bar = screen.getByRole('link', { name: /^Activity history for admins, /u })
  fireEvent.keyDown(bar, { key: 'ArrowRight' })
  fireEvent.keyDown(bar, { key: 'Enter' })
  await screen.findByText(/^“Activity history for admins” is now from Apr \d+\./u)
})

it('names the next period after the new name of this one', async () => {
  const user = await open('#plan-mobile-4', 'Cycle 4')
  await user.click(screen.getByRole('button', { name: 'Edit period' }))
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Sprint 9' } })
  fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2026-04-29' } })
  await user.click(screen.getByRole('button', { name: 'Save period' }))
  await screen.findByText('Sprint 9 now ends Apr 29. Sprint 10 is now Apr 30 to Jun 10.')
  await user.click(screen.getByRole('link', { name: /^Next period/u }))
  await screen.findByRole('heading', { level: 1, name: 'Sprint 10' })
})

it('says what was not finished once a period is over', async () => {
  services.today = () => '2026-06-30'
  await open('#plan-core-7', 'Cycle 7')
  const facts = [...document.querySelectorAll('.summary li')].map((one) => one.textContent)
  expect(facts).toStrictEqual(['1 of 9 projects delivered', '8 not finished'])
})

it('puts what was set by hand and does not work out in the suggested schedule', async () => {
  const { project } = await projectCalled('Sign in with a passkey')
  await services.planStore.saveMember('core', 'person-3', {
    timeOff: [{ from: project.startOn ?? '', to: project.dueOn ?? '' }],
  })
  await services.planStore.updatePlan(project.id, { durationWeeks: 3 })
  const user = await open('#people', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const section = within(
    screen.getByRole('heading', { name: 'These do not work out' }).closest('section') ??
      document.body,
  )
  section.getByRole('link', { name: project.title })
  section.getByText(/^Needs 3 weeks, but its dates leave no time because of time off/u)
  await user.click(
    section.getByRole('button', { name: `Let the tool plan this project: ${project.title}` }),
  )
  await user.click(screen.getByRole('button', { name: `Keep what you set: ${project.title}` }))
  screen.getByRole('heading', { name: 'These do not work out' })
})

it('asks about a project whose issues are all done, also after its end date', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  await services.tracker.updateProject(project.id, { dueOn: '2026-03-27' })
  for (const { id } of issues) {
    await services.tracker.moveIssue(id, 'done')
  }
  services.today = () => '2026-04-14'
  await open('#plan', 'Cycle 7')
  const row = screen.getByRole('link', { name: project.title }).closest('li')
  const how = [...(row?.querySelectorAll(':scope .how small, :scope .how li') ?? [])].map(
    (one) => one.textContent,
  )
  expect(how).toStrictEqual(['All issues are done. Do customers have it?', 'Past its end date'])
})

it('says when a project is expected, also when something else is wrong with it', async () => {
  const title = 'Team invitations without support'
  const { project, issues } = await projectCalled(title)
  const unfinished = issues.find((issue) => currentStatus(issue) !== 'done')
  await services.tracker.moveIssue(unfinished?.id ?? '', 'blocked')
  const early = await projectCalled('File uploads on the new storage')
  const waiting = early.issues.find((issue) => currentStatus(issue) !== 'done')
  await services.tracker.moveIssue(waiting?.id ?? '', 'blocked')
  await open('#plan', 'Cycle 7')
  const row = (): HTMLElement =>
    screen.getByRole('link', { name: title }).closest('li') ?? document.body
  within(row()).getByText('1 issue blocked')
  within(row()).getByText(/^Expected .* to /u)
  cleanup()
  await services.tracker.updateProject(project.id, { dueOn: addDays(TODAY, -1) })
  await open('#plan', 'Cycle 7')
  within(row()).getByText('Past its end date')
  within(row()).getByText(/^Expected .* to /u)
  const young = screen.getByRole('link', { name: early.project.title }).closest('li')
  within(young ?? document.body).getByText('1 issue blocked')
  within(young ?? document.body).getByText(/^Expected around .*, at its planned pace$/u)
  // Here, the signal already says when.
  const late = screen.getByRole('link', { name: 'Security audit export' }).closest('li')
  within(late ?? document.body).getByText(/^Likely late, .* at best$/u)
  expect(within(late ?? document.body).queryByText(/^Expected /u)).toBeNull()
})

it('warns about someone who already has too many projects', async () => {
  await services.planStore.saveMember('core', 'person-0', { projectsAtOnce: 1 })
  const { project } = await projectCalled('Search that forgives typos')
  await services.planStore.setWorksOn(project.id, 'person-0', true)
  await open('#people', 'Cycle 7')
  dragBar(barOf('Sign in with a passkey'), 0, rowOf('Priya Nair'))
  await screen.findByText(/^Priya Nair would have \d projects at once/u)
})

it('takes back a move with the keys before it is saved, and not the one before it', async () => {
  const user = await open('#plan', 'Cycle 7')
  const title = 'Sign in with a passkey'
  const bar = (): HTMLElement => barOf(title)
  bar().focus()
  await user.keyboard('{ArrowRight}{Enter}')
  await screen.findByText(/ is now /u)
  const saved = (await projectCalled(title)).project
  bar().focus()
  await user.keyboard('{ArrowRight}{Control>}z{/Control}')
  await waitFor(() => {
    expect(document.querySelector('.draft')).toBeNull()
  })
  bar().blur()
  expect((await projectCalled(title)).project).toStrictEqual(saved)
})

it('says which started project waits for support when someone on support gets another one', async () => {
  const title = 'Team invitations without support'
  const { plan } = await projectCalled(title)
  const { periods } = await services.planStore.load()
  const own = periods.find(({ id }) => id === plan.periodId)
  const [personId = ''] = plan.personIds
  await services.planStore.updatePeriod(own?.id ?? '', {
    turns: (own?.turns ?? []).map((turn, index) =>
      index === 0 ? { ...turn, personIds: [personId] } : turn,
    ),
  })
  await open('#people', 'Cycle 7')
  const urgent = 'Import from spreadsheets'
  await services.planStore.updatePlan((await projectCalled(urgent)).project.id, { rank: -1 })
  cleanup()
  await open('#people', 'Cycle 7')
  dragBar(barOf(urgent), 0, rowOf('Priya Nair'))
  await screen.findByText(/“Team invitations without support” pauses .*, for support/u)
  fireEvent.pointerUp(barOf(urgent))
  await screen.findByText(
    /with Priya Nair\..* “Team invitations without support” pauses .*, for support\.$/u,
  )
})

it('keeps a move that starts while another one is being saved', async () => {
  await open('#plan', 'Cycle 7')
  const [first, second] = ['Sign in with a passkey', 'Team invitations without support']
  const before = (await projectCalled(second)).project
  const { answer, finish } = slowAnswer()
  vi.spyOn(services.planStore, 'updatePlan').mockReturnValueOnce(answer)
  barOf(first).focus()
  fireEvent.keyDown(barOf(first), { key: 'ArrowRight' })
  // The press comes before the first bar loses the focus, and the move after it.
  dragBar(barOf(second), 0, null)
  barOf(first).blur()
  fireEvent.pointerMove(barOf(second), { clientX: 107, clientY: 300 })
  finish()
  await screen.findByText(/^“Sign in with a passkey” is now /u)
  fireEvent.pointerUp(barOf(second))
  await waitFor(async () => {
    expect((await projectCalled(second)).project.startOn).not.toBe(before.startOn)
  })
})

it('does not promise a date that the end field refuses', async () => {
  const { project } = await projectCalled('Team invitations without support')
  const user = await open(projectHref(project.id), project.title)
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '0226-04-20' } })
  // The test browser does not compare dates.
  vi.spyOn(HTMLInputElement.prototype, 'checkValidity').mockReturnValue(false)
  await user.click(screen.getByLabelText('The end date is firm'))
  await screen.findByText(/^The end of .* is firm now/u)
  expect((await projectCalled(project.title)).plan.firmOn).toBe(project.dueOn)
})

it('says what pauses when the order changes, also under the support turns', async () => {
  await services.planStore.saveMember('core', 'person-0', { projectsAtOnce: 2 })
  const { project } = await projectCalled('Import from spreadsheets')
  await services.planStore.setWorksOn(project.id, 'person-0', true)
  await services.tracker.updateProject(project.id, { startOn: TODAY, dueOn: addDays(TODAY, 20) })
  const { periods } = await services.planStore.load()
  const turn = periods
    .find(({ id }) => id === 'core-7')
    ?.turns.find(({ from, to }) => from <= TODAY && to >= TODAY)
  if (!turn) {
    throw new Error('No turn')
  }
  const title = 'Team invitations without support'
  await services.planStore.saveTurn('core-7', { ...turn, personIds: ['person-0'] })
  const user = await open(projectHref(project.id), project.title)
  screen.getByText(/pauses|paused/u, { selector: 'small' })
  cleanup()
  await open('#people', 'Cycle 7')
  screen.getByText(`Priya Nair has no room, so “${project.title}” pauses.`)
  cleanup()
  await open('#plan', 'Cycle 7')
  screen.getByText(/^Paused until \w+ \d+, for support$/u)
  cleanup()
  // Overdue, its days are over before the turn, which says nothing about the end of the pause.
  await services.tracker.updateProject(project.id, {
    startOn: addDays(TODAY, -20),
    dueOn: addDays(TODAY, -3),
  })
  await open('#plan', 'Cycle 7')
  screen.getByText('Paused for support')
  await services.tracker.updateProject(project.id, { startOn: TODAY, dueOn: addDays(TODAY, 20) })
  cleanup()
  await open(projectHref(project.id), project.title)
  await user.selectOptions(screen.getByLabelText('Priority'), '1')
  await screen.findByText(
    new RegExp(
      String.raw`^“${project.title}” is now number 2\. Its dates stay the same\. “${title}” pauses .*, for support\.$`,
    ),
  )
})

it('keeps a move with the keys when the page changes', async () => {
  await open('#plan', 'Cycle 7')
  const title = 'Sign in with a passkey'
  const before = (await projectCalled(title)).project
  barOf(title).focus()
  fireEvent.keyDown(barOf(title), { key: 'ArrowRight' })
  act(() => {
    globalThis.location.hash = '#team'
    globalThis.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  await screen.findByText(/^“Sign in with a passkey” is now /u)
  expect((await projectCalled(title)).project.startOn).not.toBe(before.startOn)
})

it('starts to drag a bar when leaving another one that the keys moved back', async () => {
  await open('#plan', 'Cycle 7')
  const [first, second] = ['Sign in with a passkey', 'Team invitations without support']
  barOf(first).focus()
  fireEvent.keyDown(barOf(first), { key: 'ArrowRight' })
  fireEvent.keyDown(barOf(first), { key: 'ArrowLeft' })
  dragBar(barOf(second), 0, null)
  barOf(first).blur()
  fireEvent.pointerMove(barOf(second), { clientX: 107, clientY: 300 })
  fireEvent.pointerUp(barOf(second))
  await screen.findByText(/^“Team invitations without support” is now /u)
})

it('keeps the height of one bar for someone without any, so that the outline of a gap fits', async () => {
  await open('#people', 'Cycle 7')
  const heights = ['Leo Martin', 'Marc Tremblay'].map((name) => {
    const track = rowOf(name).closest('.time-row')?.querySelector<HTMLElement>('.track')
    return [track?.querySelectorAll('.bar, .stint').length, track?.style.minHeight]
  })
  expect(heights).toStrictEqual([
    [0, expect.stringContaining('var(--line-step) * 1')],
    [3, expect.stringContaining('var(--line-step) * 3')],
  ])
})

it('says which support turn and which project to give to someone else after time off', async () => {
  await services.planStore.setWorksOn(
    (await projectCalled('Import from spreadsheets')).project.id,
    'person-0',
    true,
  )
  const { periods } = await services.planStore.load()
  const turn = periods
    .find(({ id }) => id === 'core-7')
    ?.turns.find(({ from, to }) => from <= TODAY && to >= TODAY)
  if (!turn) {
    throw new Error('No turn')
  }
  await services.planStore.saveTurn('core-7', { ...turn, personIds: ['person-0'] })
  await services.planStore.saveMember('core', 'person-0', {
    timeOff: [{ from: TODAY, to: addDays(TODAY, 2) }],
  })
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const dialog = within(await screen.findByRole('dialog'))
  const section = dialog.getByText('Support turns to check').closest('section')
  if (!section) {
    throw new Error('No section')
  }
  const turnButton = within(section).getByRole('button', { name: /^Priya Nair, /u })
  // The schedule fills in its dates, but the person can still be chosen again.
  await user.click(
    dialog.getByRole('button', {
      name: 'Let the tool plan this project: Import from spreadsheets',
    }),
  )
  dialog.getByRole('button', { name: 'Keep what you set: Import from spreadsheets' })

  // It leads to the field of that turn, also when the rows are by person already.
  const goToTurn = async (button: HTMLElement): Promise<void> => {
    await user.click(button)
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^On support, /u)
    })
    expect(document.activeElement).toHaveProperty('value', 'person-0')
    expect(screen.queryByRole('dialog')).toBeNull()
  }
  await goToTurn(turnButton)
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  await goToTurn(await screen.findByRole('button', { name: /^Priya Nair, /u }))
  // By person, it is the same screen, and it has the same way back.
  await user.click(screen.getByRole('button', { name: 'Back to the suggestion' }))
  await screen.findByRole('dialog', { name: 'Suggested schedule' })
  await goToTurn(await screen.findByRole('button', { name: /^Priya Nair, /u }))
  globalThis.history.back()
  await screen.findByRole('dialog', { name: 'Suggested schedule' })
})

it('says who would get two support turns in a row, and why nobody else', async () => {
  const timeOff = [{ from: TODAY, to: addDays(TODAY, 60) }]
  for (const personId of ['person-1', 'person-2', 'person-3', 'person-4']) {
    await services.planStore.saveMember('core', personId, {
      takesTurns: personId === 'person-1',
      timeOff,
    })
  }
  const user = await open('#people', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const section = screen.getByText('Support turns to check').closest('section') ?? document.body
  const text = 'This makes 2 turns in a row for Priya Nair. Why nobody else:'
  const item = within(section).getByText(text).closest('li') ?? section
  const until = formatDay(addDays(TODAY, 60), TODAY)
  within(item).getByText(`Marc Tremblay is off ${formatDay(TODAY, TODAY)} to ${until}.`)
  const [turn] = within(section).getAllByRole('button', { name: /^Priya Nair, /u })
  const [, dates] = turn?.textContent.split(', ', 2) ?? []
  if (!turn || dates === undefined) {
    throw new Error('No turn with dates')
  }
  await user.click(turn)
  await waitFor(() => {
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`On support, ${dates}`)
  })
})

it('says who has no time for a shared project during support, wherever that matters', async () => {
  const shared = await projectCalled('Security audit export')
  const urgent = await projectCalled('Import from spreadsheets')
  const days = { startOn: TODAY, dueOn: addDays(TODAY, 10) }
  await services.tracker.updateProject(urgent.project.id, days)
  await services.planStore.updatePlan(urgent.project.id, { rank: -1 })
  await services.planStore.setWorksOn(urgent.project.id, 'person-1', true)
  await services.planStore.saveTurn('core-7', {
    ...((await services.planStore.load()).periods
      .find(({ id }) => id === 'core-7')
      ?.turns.find(({ from, to }) => from <= TODAY && to >= TODAY) ?? { from: TODAY, to: TODAY }),
    personIds: ['person-1'],
  })
  await open('#people', 'Cycle 7')
  screen.getByText(/^No time for “Security audit export” .+, because of support$/u)
  screen.getByText(/^Marc Tremblay .*has no time for “Security audit export”\.$/u)
  cleanup()
  await open('#people-core-8', 'Cycle 8')
  expect(screen.queryByText(/, because of support$/u)).toBeNull()
  cleanup()
  await open(projectHref(shared.project.id), shared.project.title)
  screen.getByText(/It does not allow for .*the support turns of Marc Tremblay\.$/u)
  cleanup()
  // Without a forecast, there is nothing that it leaves out.
  await services.tracker.updateProject(shared.project.id, {
    startOn: addDays(TODAY, -3),
    dueOn: null,
  })
  await services.planStore.updatePlan(shared.project.id, { durationWeeks: null })
  await open(projectHref(shared.project.id), shared.project.title)
  screen.getByText(/No forecast yet/u)
  expect(screen.queryByText(/It does not allow for/u)).toBeNull()
})

it('names only people on the team when a project goes on without someone', async () => {
  const shared = await projectCalled('Security audit export')
  const urgent = await projectCalled('Import from spreadsheets')
  const others = shared.plan.personIds.filter((id) => id !== 'person-1')
  const { periods, teams } = await services.planStore.load()
  const turns = periods.find(({ id }) => id === 'core-7')?.turns ?? []
  const members = teams.find(({ id }) => id === 'core')?.members ?? []
  await services.tracker.updateProject(urgent.project.id, {
    startOn: TODAY,
    dueOn: addDays(TODAY, 10),
  })
  await services.planStore.updatePlan(urgent.project.id, { rank: -1 })
  await services.planStore.setWorksOn(urgent.project.id, 'person-1', true)
  for (const turn of turns) {
    await services.planStore.saveTurn('core-7', { ...turn, personIds: [] })
  }
  for (const { personId } of members) {
    await services.planStore.saveMember('core', personId, { takesTurns: personId === 'person-1' })
  }
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  screen.getByText(/^Only for Marc Tremblay\. It goes on with .+\.$/u)
  cleanup()
  for (const personId of others) {
    await services.planStore.removeMember('core', personId)
  }
  const again = await open('#plan', 'Cycle 7')
  await again.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  expect(screen.queryByText(/It goes on with/u)).toBeNull()
  screen.getByText('Nobody else on it is still on the team.')
})

it('keeps the undo of a whole schedule until something else changes', async () => {
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  fireEvent.click(screen.getByRole('button', { name: 'Use this schedule' }))
  await act(async () => vi.advanceTimersByTimeAsync(1000))
  screen.getByText('The schedule for Cycle 7 is in place.')
  await act(async () => vi.advanceTimersByTimeAsync(60_000))
  screen.getByRole('button', { name: 'Undo' })
})

it('mentions a day off during a support turn that it suggests', async () => {
  const members = ['person-0', 'person-1', 'person-2', 'person-3', 'person-4']
  // One day in every week.
  for (const personId of members) {
    const timeOff = Array.from({ length: 9 }, (_, week) => {
      const day = addDays(TODAY, 7 * week + 1)
      return { from: day, to: day }
    })
    await services.planStore.saveMember('core', personId, { timeOff })
  }
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const section = screen.getByText('Support', { selector: 'h3' }).closest('section')
  expect(section?.textContent).toMatch(/ is off \w+ \d+/u)
  expect(section?.textContent).not.toContain('Nobody')
})

it('remembers what the tool may choose on the way back, until someone sets something else', async () => {
  const { project } = await projectCalled('Sign in with a passkey')
  const other = await projectCalled('Security audit export')
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  await user.click(
    screen.getByRole('button', { name: `Let the tool plan this project: ${project.title}` }),
  )
  const visit = async (title: string): Promise<void> => {
    const dialog = within(screen.getByRole('dialog', { name: 'Suggested schedule' }))
    await user.click(dialog.getByRole('link', { name: title }))
    await screen.findByRole('heading', { level: 1, name: title })
  }
  const goBack = async (): Promise<void> => {
    const [back] = screen.getAllByRole('button', { name: 'Back to the suggestion' })
    if (!back) {
      throw new Error('No way back')
    }
    await user.click(back)
    await screen.findByRole('dialog', { name: 'Suggested schedule' })
  }
  await visit(other.project.title)
  await goBack()
  screen.getByRole('button', { name: `Keep what you set: ${project.title}` })

  await visit(project.title)
  const end = screen.getByLabelText('Ends')
  fireEvent.change(end, { target: { value: addDays(TODAY, 30) } })
  fireEvent.blur(end)
  await goBack()
  const openKept = async (): Promise<void> => {
    await user.click(await screen.findByText(/the way (it was|they were) set$/u))
  }
  await openKept()
  // Closing it is the end of it.
  await user.click(
    screen.getByRole('button', { name: `Let the tool plan this project: ${project.title}` }),
  )
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  await openKept()
  screen.getByRole('button', { name: `Let the tool plan this project: ${project.title}` })
})

it('stays where someone is in the suggestion after another change', async () => {
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  await user.click(
    screen.getByRole('button', { name: /^Let the tool plan this project: Sign in/u }),
  )
  const kept = screen.getByRole('button', { name: /^Keep what you set: Sign in/u })
  expect(document.activeElement).toBe(kept)
  await user.click(screen.getByRole('button', { name: /^Move to Cycle 8: /u }))
  await screen.findByText(/^Moved “Import from other tools” to Cycle 8/u)
  expect(document.activeElement).not.toBe(kept)
})

it('does not offer to choose for a project that nobody could place', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  await services.planStore.setWorksOn(project.id, 'person-0', true)
  await services.planStore.updatePlan(project.id, { durationWeeks: null })
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const dialog = within(await screen.findByRole('dialog'))
  dialog.getByText('Say how many weeks it takes first.')
  expect(
    dialog.queryByRole('button', {
      name: 'Let the tool plan this project: Import from spreadsheets',
    }),
  ).toBeNull()
})

it('opens the suggestion again when someone comes back to it, unless they closed it', async () => {
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const suggestion = (): HTMLElement | null =>
    screen.queryByRole('dialog', { name: 'Suggested schedule' })
  const visit = async (project: HTMLElement): Promise<string | null | undefined> => {
    await user.click(project)
    await screen.findByRole('heading', { level: 1, name: 'Search that forgives typos' })
    const field = document.activeElement?.getAttribute('name')
    const [back] = screen.queryAllByRole('button', { name: 'Back to the suggestion' })
    if (back) {
      await user.click(back)
    } else {
      globalThis.history.back()
    }
    await screen.findByRole('heading', { level: 1, name: 'Cycle 7' })
    return field
  }
  const link = (root: HTMLElement): HTMLElement =>
    within(root).getByRole('link', { name: 'Search that forgives typos' })
  // It is late, so its link goes to the field that has to change.
  expect(await visit(link(suggestion() ?? document.body))).toBe('end')
  expect(suggestion()).not.toBeNull()
  // In another tab, so this one stays. The test browser would go there.
  const stay = (event: Event): void => {
    event.preventDefault()
  }
  globalThis.addEventListener('click', stay, { once: true })
  fireEvent.click(link(suggestion() ?? document.body), { metaKey: true })
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(await visit(link(document.body))).not.toBe('end')
  expect(suggestion()).toBeNull()
})

it('leads to the field of a turn that still has someone who left the team', async () => {
  const { teams } = await services.planStore.load()
  const members = teams.find(({ id }) => id === 'core')?.members ?? []
  const { project } = await projectCalled('Import from spreadsheets')
  const leaving = members.find(({ personId }) => personId !== project.ownerId)
  if (!leaving) {
    throw new Error('No members')
  }
  await open('#people-core-7', 'Cycle 7')
  const last = screen.getAllByLabelText<HTMLSelectElement>(/^On support/u).at(-1)
  const [, from = ''] = last?.name.split(' ') ?? []
  cleanup()
  const [turn] = [from].map((day) => ({
    from: day,
    to: addDays(day, 6),
    personIds: [leaving.personId],
  }))
  if (!turn) {
    throw new Error('No turn')
  }
  await services.planStore.saveTurn('core-7', turn)
  await services.planStore.removeMember('core', leaving.personId)
  for (const { personId } of members) {
    if (personId === leaving.personId) {
      continue
    }
    const isOwner = personId === project.ownerId
    await services.planStore.saveMember('core', personId, {
      takesTurns: isOwner,
      projectsAtOnce: isOwner ? 1 : null,
    })
  }
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const section = screen.getByText('Not placed').closest('section') ?? document.body
  const item = within(section).getByText(project.title).closest('li') ?? document.body
  const button = within(item)
    .getAllByRole('button', { name: /^Choose who is on support /u })
    .at(-1)
  if (!button) {
    throw new Error('No button')
  }
  await user.click(button)
  await waitFor(() => {
    expect(document.activeElement?.getAttribute('name')).toBe(`support ${from} ${leaving.personId}`)
  })
})

it('leads from a project without a place to the support turn that is in the way', async () => {
  // Ana is the only one who can take turns, so the tool cannot give them to someone else.
  const { teams } = await services.planStore.load()
  const members = teams.find(({ id }) => id === 'core')?.members ?? []
  const { project } = await projectCalled('Import from spreadsheets')
  for (const { personId } of members) {
    const isOwner = personId === project.ownerId
    await services.planStore.saveMember('core', personId, {
      takesTurns: isOwner,
      projectsAtOnce: isOwner ? 1 : null,
    })
  }
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const section = screen.getByText('Not placed').closest('section') ?? document.body
  const item = within(section).getByText(project.title).closest('li') ?? document.body
  within(item).getByText(/This schedule puts Ana Souza on support/u)
  const [button] = within(item).getAllByRole('button', { name: /^Choose who is on support /u })
  if (!button) {
    throw new Error('No button')
  }
  const dates = button.textContent.replace('Choose who is on support ', '')
  await user.click(button)
  await waitFor(() => {
    expect(document.activeElement?.getAttribute('aria-label')).toBe(`On support, ${dates}`)
  })
})

it('says when someone is off during their support turn, and leads to it', async () => {
  const off = { from: addDays(TODAY, 1), to: addDays(TODAY, 3) }
  await services.planStore.saveMember('core', 'person-0', { timeOff: [off] })
  const user = await open('#plan', 'Cycle 7')
  const name = `Priya Nair is off ${spanText(off, TODAY)}, during support`
  await user.click(screen.getByRole('button', { name }))
  await waitFor(() => {
    expect(document.activeElement).toHaveProperty('value', 'person-0')
  })
  expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^On support, /u)
})

it('says when nobody is on support, and leads to that turn', async () => {
  const user = await open('#plan', 'Cycle 7')
  const missing = screen.getByRole('button', { name: /^Nobody on support from \w+ \d+$/u })
  await user.click(missing)
  await waitFor(() => {
    expect(document.activeElement?.getAttribute('aria-label')).toMatch(/^On support, /u)
  })
  expect(document.activeElement).toHaveProperty('value', '')
  // By person, it is on the same screen.
  document.body.focus()
  await user.click(screen.getByRole('button', { name: /^Nobody on support from /u }))
  await waitFor(() => {
    expect(document.activeElement).toHaveProperty('value', '')
  })
  await services.planStore.updateTeam('core', { supportPeople: 0 })
  cleanup()
  await open('#plan', 'Cycle 7')
  expect(screen.queryByText(/^Nobody on support/u)).toBeNull()
})

it('has the full name and dates of a bar next to it, for when it is cut', async () => {
  await open('#people', 'Cycle 7')
  const bar = screen.getAllByRole('link', { name: /^Import from other tools, /u })[0]
  expect(bar?.nextElementSibling?.textContent).toMatch(
    /^Import from other tools · owned by Wei Chen.*Drag to plan it or give it to someone/u,
  )
})

it('asks who works on a started project before it gives them other work', async () => {
  const { project, plan } = await projectCalled('Security audit export')
  for (const id of plan.personIds) {
    await services.planStore.setWorksOn(project.id, id, false)
  }
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const heading = screen.getByRole('heading', { name: 'First, say who works on these' })
  const section = within(heading.closest('section') ?? document.body)
  await user.click(section.getByRole('link', { name: project.title }))
  await screen.findByRole('heading', { level: 1, name: project.title })
  await waitFor(() => {
    expect(document.activeElement).toBe(
      screen.getAllByRole('checkbox', { name: /^Priya Nair/u })[0],
    )
  })
})

it('offers the end that the pace of a project asks for', async () => {
  const { project } = await projectCalled('Search that forgives typos')
  const user = await open(projectHref(project.id), project.title)
  screen.getByText(/^At its pace, the project finishes /u)
  const offer = screen.getByRole('button', { name: /^Use /u })
  await user.click(offer)
  await screen.findByText(/ ends on /u)
  expect(screen.queryByText(/^At its pace, the project finishes /u)).toBeNull()
  const { dueOn } = (await projectCalled(project.title)).project
  expect(offer.textContent).toBe(`Use ${formatDay(dueOn ?? '', TODAY)}`)
  expect(isWorkday(dueOn ?? '')).toBe(true)
  cleanup()
  // A firm date is a promise.
  await services.tracker.updateProject(project.id, { dueOn: project.dueOn ?? addDays(TODAY, 3) })
  await services.planStore.updatePlan(project.id, { firmOn: TODAY })
  await open(projectHref(project.id), project.title)
  screen.getByText(/^At its pace, the project finishes /u)
  expect(screen.queryByRole('button', { name: /^Use /u })).toBeNull()
})

it('goes back to the suggestion from a project that is several steps away', async () => {
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const [first] = within(screen.getByRole('dialog')).getAllByRole('link')
  await user.click(first ?? document.body)
  for (let steps = 0; steps < 2; steps += 1) {
    const [next] = await screen.findAllByRole('link', { name: /^(Next|Previous) project: /u })
    const [, title = ''] = next?.getAttribute('aria-label')?.split(': ') ?? []
    await user.click(next ?? document.body)
    await screen.findByRole('heading', { level: 1, name: title })
  }
  const go = vi.spyOn(globalThis.history, 'go')
  await user.click(
    screen.getAllByRole('button', { name: 'Back to the suggestion' })[0] ?? document.body,
  )
  expect(go).toHaveBeenCalledExactlyOnceWith(-3)
})

it('tells a team where only one person can take turns that it can do without', async () => {
  const { teams } = await services.planStore.load()
  const members = teams.find(({ id }) => id === 'core')?.members ?? []
  for (const { personId } of members.slice(1)) {
    await services.planStore.saveMember('core', personId, { takesTurns: false })
  }
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const dialog = within(screen.getByRole('dialog'))
  dialog.getByText(/^Only .+ can take turns, /u)
  await user.click(dialog.getByRole('link', { name: 'Change the rotation' }))
  const field = await screen.findByLabelText('People on support at a time')
  await waitFor(() => {
    expect(document.activeElement).toBe(field)
  })
  await user.click(screen.getByRole('button', { name: 'Back to the suggestion' }))
  await screen.findByRole('dialog', { name: 'Suggested schedule' })
})

it('asks how long a started project takes before it keeps people busy all period', async () => {
  const { project, plan } = await projectCalled('Search that forgives typos')
  await services.planStore.updatePlan(project.id, { durationWeeks: null })
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const heading = screen.getByRole('heading', { name: 'First, say how long these take' })
  const section = within(heading.closest('section') ?? document.body)
  section.getByText(
    /^They have started, but have no duration, so .+ end date\. .+ until \w+ \d+\.$/u,
  )
  await user.click(section.getByRole('link', { name: project.title }))
  const field = await screen.findByLabelText('How many weeks does it take?')
  await waitFor(() => {
    expect(document.activeElement).toBe(field)
  })
  await user.type(field, String(plan.durationWeeks ?? 4))
  await user.keyboard('{Enter}')
  await user.click(
    screen.getAllByRole('button', { name: 'Back to the suggestion' })[0] ?? document.body,
  )
  await screen.findByRole('dialog', { name: 'Suggested schedule' })
  expect(screen.queryByRole('heading', { name: /say how long these take$/u })).toBeNull()

  // Without anyone on it, it keeps nobody busy, but still has no end date.
  cleanup()
  await services.tracker.updateProject(project.id, { dueOn: null })
  await services.planStore.updatePlan(project.id, { durationWeeks: null })
  for (const id of plan.personIds) {
    await services.planStore.setWorksOn(project.id, id, false)
  }
  await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  screen.getByRole('heading', { name: 'First, say who works on these' })
  screen.getByRole('heading', { name: 'Then, say how long these take' })
  screen.getByText(
    'They have started, but have no duration, so this schedule cannot give them an end date.',
  )
})

it('gives started work the end date that follows from its duration, and undoes it', async () => {
  const { project } = await projectCalled('Security audit export')
  await services.tracker.updateProject(project.id, { dueOn: null, startOn: addDays(TODAY, -5) })
  await services.planStore.updatePlan(project.id, { durationWeeks: 4, firmOn: null })
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  const heading = screen.getByRole('heading', { name: 'End dates for started work' })
  const section = within(heading.closest('section') ?? document.body)
  section.getByRole('link', { name: project.title })
  const day = section.getByText(/^Ends /u).textContent.replace('Ends ', '')
  await user.click(screen.getByRole('button', { name: 'Use this schedule' }))
  await waitFor(async () => {
    const { dueOn } = (await projectCalled(project.title)).project
    expect(dueOn === null ? null : formatDay(dueOn, TODAY)).toBe(day)
  })
  expect((await projectCalled(project.title)).project.startOn).toBe(addDays(TODAY, -5))
  await user.click(await screen.findByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.dueOn).toBeNull()
  })
})

it('says in every view who has too many projects at once, and leads to their row', async () => {
  const user = await open('#plan', 'Cycle 7')
  expect(screen.queryByRole('button', { name: /too many projects at once$/u })).toBeNull()
  cleanup()
  const { teams } = await services.planStore.load()
  const { plan } = await projectCalled('Security audit export')
  const [busy = ''] = plan.personIds
  expect(teams[0]?.members.some(({ personId }) => personId === busy)).toBe(true)
  const { project } = await projectCalled('Search that forgives typos')
  await services.planStore.saveMember('core', busy, { projectsAtOnce: 1 })
  await services.planStore.setWorksOn(project.id, busy, true)
  await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: / has too many projects at once$/u }))
  await waitFor(() => {
    expect(globalThis.location.hash).toMatch(/^#people/u)
    expect(document.activeElement?.closest<HTMLElement>('[data-row]')?.dataset.row).toBe(busy)
  })
  screen.getByText(/^1 person has too many projects at once\./u)
})

it('shows a change to the plan without waiting for the tracker', async () => {
  const { project, plan } = await projectCalled('Search that forgives typos')
  expect(plan.personIds).not.toContain('person-0')
  const user = await open(projectHref(project.id), project.title)
  // After a change to the tracker, it is read once, not for every change to the plan that follows.
  await user.click(screen.getByRole('button', { name: 'Mark as delivered' }))
  await user.click(await screen.findByRole('button', { name: 'Undo' }))
  await screen.findByRole('button', { name: 'Mark as delivered' })
  const load = vi.spyOn(services.tracker, 'load').mockReturnValue(new Promise(vi.fn()))
  await user.click(screen.getByRole('checkbox', { name: /^Priya Nair/u }))
  await screen.findByRole('button', { name: 'Undo' })
  expect(screen.getByRole('checkbox', { name: /^Priya Nair/u })).toHaveProperty('checked', true)
  expect(load).not.toHaveBeenCalled()
})

it('shows a message together with what it is about', async () => {
  const { project } = await projectCalled('Search that forgives typos')
  const user = await open(projectHref(project.id), project.title)
  const { answer, finish } = slowAnswer()
  const load = services.tracker.load
  vi.spyOn(services.tracker, 'load').mockImplementationOnce(async () => {
    await answer
    return load()
  })
  await user.click(screen.getByRole('button', { name: 'Mark as delivered' }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.finishedOn).toBe(TODAY)
  })
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  finish()
  await screen.findByRole('button', { name: 'Undo' })
  expect(screen.queryByRole('button', { name: 'Mark as delivered' })).toBeNull()
})

it('says how to move a bar next to it, and nothing for one that cannot move', async () => {
  await open('#plan', 'Cycle 7')
  const tipOf = async (title: string): Promise<string | undefined> => {
    const { project } = await projectCalled(title)
    return elementWithId(barId(undefined, project.id))?.nextElementSibling?.textContent
  }
  expect(await tipOf('Sign in with a passkey')).toContain('Drag to move it, or pull an edge')
  expect(await tipOf('Sign in with a passkey')).toContain('← → to move it')
  // It has no edges to pull before it is planned.
  expect(await tipOf('Import from spreadsheets')).toContain('Drag to plan it←')
  expect(await tipOf('New billing emails')).not.toMatch(/Drag|→/u)
})

it('is light, dark, or like the device, and remembers it', async () => {
  const user = await open('#plan', 'Cycle 7')
  const scheme = (): string => document.documentElement.style.colorScheme
  const press = async (): Promise<void> =>
    user.click(screen.getByRole('button', { name: /^Colors:/u }))
  expect(scheme()).toBe('')
  await press()
  expect(scheme()).toBe('light')
  await press()
  expect(scheme()).toBe('dark')
  cleanup()
  document.documentElement.style.colorScheme = ''
  await open('#plan', 'Cycle 7')
  expect(scheme()).toBe('dark')
  await press()
  expect(scheme()).toBe('')
})

it('moves a project to the backlog or another period from its row, and back', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  const user = await open('#plan-core-7', 'Cycle 7')
  const menu = (): HTMLElement =>
    screen.getByLabelText(`Move “${project.title}” to the backlog or another period`)
  const periodId = async (): Promise<string | null> =>
    (await projectCalled(project.title)).plan.periodId
  expect(within(menu()).queryByText('Move to Core team, Cycle 7')).toBeNull()
  await user.selectOptions(menu(), 'Move to the backlog')
  await screen.findByText(`Moved “${project.title}” to the backlog.`)
  expect(await periodId()).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => {
    expect(await periodId()).toBe('core-7')
  })
  await user.selectOptions(menu(), 'Move to Core team, Cycle 8')
  await waitFor(async () => {
    expect(await periodId()).toBe('core-8')
  })
})

it('takes a project that someone drags to the backlog', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  await open('#plan-core-7', 'Cycle 7')
  const backlog = screen.getByRole('heading', { name: 'Backlog' }).closest('section')
  if (!backlog) {
    throw new Error('No backlog')
  }
  // What someone drags from elsewhere is not a project.
  expect(fireEvent.dragOver(backlog, { dataTransfer: { types: ['text/plain'] } })).toBe(true)
  const dataTransfer = { types: [DRAGGED_PROJECT], getData: () => project.id }
  expect(fireEvent.dragOver(backlog, { dataTransfer })).toBe(false)
  fireEvent.drop(backlog, { dataTransfer })
  await screen.findByText(`Moved “${project.title}” to the backlog.`)
  expect((await projectCalled(project.title)).plan.periodId).toBeNull()
})

it('offers a project only the periods to come, and nothing once it is delivered', async () => {
  await open('#plan-core-7', 'Cycle 7')
  const { project } = await projectCalled('Import from spreadsheets')
  const menus = (): HTMLElement[] => screen.getAllByLabelText(/to the backlog or another period$/u)
  const menuOf = (title: string): HTMLElement | undefined =>
    menus().find((menu) => menu.getAttribute('aria-label')?.includes(title) === true)
  const own = menuOf(project.title)
  if (!own) {
    throw new Error('No menu')
  }
  expect(within(own).queryByText('Move to Core team, Cycle 6')).toBeNull()
  within(own).getByText('Move to Core team, Cycle 8')
  expect(menuOf('New billing emails')).toBeUndefined()
})

it('says why the schedule has no place for a project that waits, and leads to the other one', async () => {
  const titles = ['Import from spreadsheets', 'Activity history for admins'] as const
  const spreadsheets = await projectCalled(titles[0])
  const activity = await projectCalled(titles[1])
  const endless = await projectCalled('Dark mode for reports')
  const { tracker } = services
  await tracker.setBlockedBy(spreadsheets.project.id, endless.project.id, true)
  await services.planStore.setWorksOn(
    spreadsheets.project.id,
    spreadsheets.project.ownerId ?? '',
    true,
  )
  const late = await projectCalled('Team invitations without support')
  await tracker.updateProject(late.project.id, { dueOn: '2026-05-12' })
  const textFor = async (title: string): Promise<HTMLElement> => {
    await open('#plan', 'Cycle 7')
    fireEvent.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Suggested schedule' }))
    const item = dialog
      .getAllByRole('listitem')
      .find((one) => one.querySelector('a')?.textContent === title)
    if (!item) {
      throw new Error('Not in the list')
    }
    return item
  }
  const first = await textFor(titles[0])
  expect(first.textContent).toContain('“Dark mode for reports” blocks it, and has no end date yet.')
  // Another period would not help, and nor would other people.
  expect(within(first).queryByRole('button')).toBeNull()
  within(first).getByRole('link', { name: 'Dark mode for reports' })
  cleanup()
  // One of a later period has its place there.
  const later = await projectCalled('Sharing outside the company')
  await tracker.setBlockedBy(spreadsheets.project.id, endless.project.id, false)
  await tracker.setBlockedBy(spreadsheets.project.id, later.project.id, true)
  within(await textFor(titles[0])).getByRole('button', { name: /^Move to Cycle 8/u })
  cleanup()
  const second = await textFor(titles[1])
  expect(second.textContent).toMatch(
    /“Team invitations without support” blocks it until May 12\. After that, it does not fit by /u,
  )
  within(second).getByRole('button', { name: /^Move to Cycle 8/u })
  cleanup()
  await tracker.updateProject(late.project.id, { dueOn: '2026-06-12' })
  expect((await textFor(titles[1])).textContent).toContain(
    'blocks it until Jun 12. That leaves no time in Cycle 7.',
  )
  cleanup()
  // Someone can make a circle in the tracker.
  await tracker.setBlockedBy(spreadsheets.project.id, later.project.id, false)
  await tracker.setBlockedBy(spreadsheets.project.id, activity.project.id, true)
  await tracker.setBlockedBy(activity.project.id, spreadsheets.project.id, true)
  expect((await textFor(titles[0])).textContent).toContain(
    `“${titles[1]}” blocks it, and it blocks that one too. One of them has to go first.`,
  )
})

it('says why a project goes ahead of a more important one', async () => {
  const first = await projectCalled('Import from other tools')
  const next = await projectCalled('Import from spreadsheets')
  await services.planStore.updatePlan(first.project.id, { durationWeeks: 1 })
  await services.tracker.setBlockedBy(next.project.id, first.project.id, true)
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('button', { name: 'Suggest a schedule' }))
  screen.getByText(/It goes ahead of its priority, because it blocks “Import from spreadsheets”\./u)
})

it('warns while a bar moves before the end of a project it waits for, and when that end moves', async () => {
  await open('#plan', 'Cycle 7')
  const [first, next] = ['Team invitations without support', 'Activity history for admins']
  // Its bar waits right after the other project, which ends on April 14.
  dragBar(barOf(next), -7, null)
  await screen.findByText(new RegExp(`It starts before “${first}” ends, Apr 14`))
  fireEvent.keyDown(document, { key: 'Escape' })
  const { project } = await projectCalled(next)
  // One that is too early already is still too early a few days later.
  await services.tracker.updateProject(project.id, { startOn: '2026-04-08' })
  cleanup()
  await open('#plan', 'Cycle 7')
  dragBar(barOf(next), 5, null)
  await screen.findByText(new RegExp(`It starts before “${first}” ends, Apr 14`))
  fireEvent.keyDown(document, { key: 'Escape' })
  await services.tracker.updateProject(project.id, { startOn: '2026-04-15' })
  cleanup()
  await open('#plan', 'Cycle 7')
  dragBar(barOf(first), 7, null, 'end')
  await screen.findByText(new RegExp(`“${next}” starts before “${first}” ends, Apr 21`))
})
