// @vitest-environment happy-dom
/** Uses the page of a project the way a person does. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import type { Editor } from '@tiptap/react'
import { expect, it, vi } from 'vitest'
import { addDays, type Day, formatDay } from '../core/day.ts'
import { currentStatus, type Project } from '../core/model.ts'
import { App } from './App.tsx'
import { spanText } from './parts.tsx'
import { issueHref, projectHref } from './route.ts'
import {
  allProjects,
  open,
  pause,
  projectCalled,
  services,
  setUp,
  slowAnswer,
  TODAY,
  write,
} from './testing.tsx'

setUp()

const PRESS = { pointerId: 1, button: 0 }

it('opens every project', async () => {
  const { projects } = await services.tracker.load()
  for (const { id, key, title } of projects) {
    await open(projectHref(id), title)
    screen.getByText(key, { selector: '.tracker-key' })
    cleanup()
  }
})

it('asks whether customers have it, marks it as delivered, and undoes it', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  for (const { id } of issues) {
    await services.tracker.moveIssue(id, 'done')
  }
  const user = await open(projectHref(project.id), project.title)
  screen.getByText('All issues are done. Do customers have it?')
  await user.click(screen.getByRole('button', { name: 'Mark as delivered' }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.finishedOn).toBe(TODAY)
  })
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.finishedOn).toBeNull()
  })
})

it('empties the other date when they would cross, says so, and undoes it', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  const type = (label: string, day: string): void => {
    fireEvent.change(screen.getByLabelText(label), { target: { value: day } })
    fireEvent.blur(screen.getByLabelText(label))
  }
  const expectUndo = async (): Promise<void> => {
    await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
    await waitFor(async () => {
      expect((await projectCalled(project.title)).project).toStrictEqual(project)
    })
  }
  type('Starts', '2026-05-25')
  await screen.findByText(
    /^The start of “.*” is May 25 now\. It was .* The end was before that, so it is empty now, and no longer firm\.$/u,
  )
  const emptied = await projectCalled(project.title)
  expect(emptied.project).toMatchObject({ startOn: '2026-05-25', dueOn: null })
  expect(emptied.plan.firmOn).toBeNull()
  await expectUndo()
  expect((await projectCalled(project.title)).plan.firmOn).not.toBeNull()
  type('Ends', '2026-01-05')
  await screen.findByText(
    /^The firm end of “.*” is Jan 5 now\. It was .* The start was after that, so it is empty now\.$/u,
  )
  expect((await projectCalled(project.title)).project).toMatchObject({
    startOn: null,
    dueOn: '2026-01-05',
  })
  await expectUndo()
})

it('leaves behind what the tool suggested when a project changes period, and undoes it', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  await services.tracker.updateProject(project.id, { startOn: '2026-04-06', dueOn: '2026-05-01' })
  await services.planStore.setWorksOn(project.id, 'person-2', true)
  const suggested = { startOn: null, dueOn: '2026-05-01', personId: 'person-2' }
  await services.planStore.updatePlan(project.id, { suggested })
  const before = await projectCalled(project.title)

  const user = await open(projectHref(project.id), project.title)
  await user.selectOptions(screen.getByLabelText('Period'), 'Backlog')
  await screen.findByText('Moved “Import from spreadsheets” to the backlog.')
  const { project: now, plan } = await projectCalled(project.title)
  expect([plan.periodId, now.startOn, now.dueOn]).toStrictEqual([null, '2026-04-06', null])
  expect([plan.personIds, plan.suggested]).toStrictEqual([[], null])

  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await projectCalled(project.title)).toStrictEqual(before)
  })
})

it('keeps the dates and people of a started project that changes period', async () => {
  const { project, plan } = await projectCalled('Team invitations without support')
  const { startOn, dueOn } = project
  const suggested = { startOn, dueOn, personId: plan.personIds[0] ?? null }
  await services.planStore.updatePlan(project.id, { suggested })
  const user = await open(projectHref(project.id), project.title)
  await user.selectOptions(screen.getByLabelText('Period'), 'core-8')
  await screen.findByText(`Moved “${project.title}” to Cycle 8.`)
  const now = await projectCalled(project.title)
  expect(now.project).toStrictEqual(project)
  expect(now.plan).toMatchObject({ personIds: plan.personIds, suggested })
})

it('leaves out spaces around a name', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  const user = await open(projectHref(project.id), project.title)
  const name = screen.getByLabelText('Name')
  await user.clear(name)
  await user.type(name, '  Import from files  {Enter}')
  expect(name).toHaveProperty('value', 'Import from files')
  await waitFor(async () => {
    expect((await projectCalled('Import from files')).project.id).toBe(project.id)
  })
})

it('keeps the saved date when a new one is half typed', async () => {
  const { project } = await projectCalled('Security audit export')
  await open(projectHref(project.id), project.title)
  const end = screen.getByLabelText<HTMLInputElement>('Ends')
  // What browsers do: the value is empty, and writing to it drops what was typed.
  let isHalfTyped = true
  Object.defineProperties(end, {
    value: { get: () => '', set: () => (isHalfTyped = false) },
    validity: { get: () => ({ badInput: isHalfTyped }) },
    validationMessage: { get: () => (isHalfTyped ? 'Enter a whole date.' : '') },
    checkValidity: { value: () => !isHalfTyped },
  })
  fireEvent.blur(end)
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Enter a whole date.')
  expect((await projectCalled(project.title)).project.dueOn).toBe(project.dueOn)
})

it('saves what is set on the page of a project', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  await services.tracker.updateProject(project.id, { dueOn: '2026-05-01' })
  const user = await open(projectHref(project.id), project.title)
  const duration = screen.getByLabelText('Duration in weeks')
  await user.clear(duration)
  await user.type(duration, '3{Enter}')
  await user.click(screen.getByLabelText(/^The end date is firm/u))
  await user.click(screen.getByLabelText(/^Wei Chen/u))
  await user.selectOptions(screen.getByLabelText('Owner'), 'Leo Martin')
  await waitFor(async () => {
    const now = await projectCalled(project.title)
    expect(now.plan).toMatchObject({
      durationWeeks: 3,
      firmOn: now.project.dueOn,
      personIds: ['person-4'],
    })
    expect(now.project.ownerId).toBe('person-5')
  })
})

it('keeps the end that was promised when a firm end moves', async () => {
  const { project, plan } = await projectCalled('Security audit export')
  await open(projectHref(project.id), project.title)
  screen.getByText('Firm end date')
  expect(screen.queryByText(/when it became firm\.$/u)).toBeNull()
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2026-05-29' } })
  fireEvent.blur(screen.getByLabelText('Ends'))
  await screen.findByText(`It was ${formatDay(plan.firmOn ?? '', TODAY)} when it became firm.`)
  cleanup()
  await open('#plan-core-7', 'Cycle 7')
  screen.getByText(/ to May 29, firm \(was .+\)$/u)
})

it('gives back the promised date when someone clears the firm date by accident', async () => {
  const { project, plan } = await projectCalled('Security audit export')
  await services.tracker.updateProject(project.id, { dueOn: '2026-05-29' })
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByLabelText(/^The end date is firm/u))
  await screen.findByText('The end of “Security audit export” is no longer firm.')
  expect((await projectCalled(project.title)).plan.firmOn).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).plan.firmOn).toBe(plan.firmOn)
  })
})

it('links a project to its page in the tracker, when there is one', async () => {
  const { project } = await projectCalled('Security audit export')
  const { load } = services.tracker
  const url = 'https://tracker.example/DEMO-101'
  services.tracker.load = async () => {
    const work = await load()
    return {
      ...work,
      projects: work.projects.map((one) => (one.id === project.id ? { ...one, url } : one)),
    }
  }
  await open(projectHref(project.id), project.title)
  expect(
    screen.getByRole('link', { name: `${project.key}, open it in GitHub` }).getAttribute('href'),
  ).toBe(url)
})

it('says by when each person could finish a project without a start', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  await services.planStore.saveMember('core', 'person-2', {
    timeOff: [{ from: addDays(TODAY, 3), to: addDays(TODAY, 30) }],
  })
  const hintOf = (name: RegExp): string | undefined =>
    screen.getByLabelText(name).closest('label')?.querySelector(':scope small span')?.textContent
  await open(projectHref(project.id), project.title)
  expect(hintOf(/^Leo Martin/u)).toMatch(/^Could finish \w+ \d+$/u)
  expect(hintOf(/^Ana Souza/u)).toMatch(/^Could finish \w+ \d+, after Cycle 7 ends$/u)
  cleanup()
  await services.tracker.updateProject(project.id, { dueOn: addDays(TODAY, 40) })
  await open(projectHref(project.id), project.title)
  expect(hintOf(/^Leo Martin/u)).toMatch(/^Has time for all of it by /u)
  expect(hintOf(/^Ana Souza/u)).toMatch(/^No time for all of it by /u)
  cleanup()
  // An end that the tool chose says nothing about who has time: it moves along.
  const [startOn, dueOn] = [addDays(TODAY, 1), addDays(TODAY, 20)]
  await services.tracker.updateProject(project.id, { startOn: null, dueOn })
  const suggested = { startOn, dueOn, personId: null }
  await services.planStore.updatePlan(project.id, { suggested })
  await open(projectHref(project.id), project.title)
  expect(hintOf(/^Ana Souza/u)).toMatch(/^Could finish \w+ \d+, after Cycle 7 ends$/u)
})

it('says who is off until a late project can be finished, not only until its end', async () => {
  const { project } = await projectCalled('Security audit export')
  const off = { from: addDays(TODAY, 30), to: addDays(TODAY, 35) }
  if (project.dueOn === null || project.dueOn > off.from) {
    throw new Error('Not late')
  }
  await services.planStore.saveMember('core', 'person-4', { timeOff: [off] })
  await open(projectHref(project.id), project.title)
  const row = screen.getByLabelText(/^Wei Chen/u).closest('label')
  expect(row?.textContent).toContain(`Off ${spanText(off, TODAY)}`)
})

it('says who has no room for a project', async () => {
  const waiting = await projectCalled('Import from spreadsheets')
  await services.planStore.saveMember('core', 'person-0', { projectsAtOnce: 1 })
  await open(projectHref(waiting.project.id), waiting.project.title)
  within(screen.getByLabelText(/^Priya Nair/u).closest('label') ?? document.body).getByText(
    /^Full until \w+ \d+(, with support)?$/u,
  )
  cleanup()
  // Someone who is busy from some other day on, and someone who is not.
  const busy = await projectCalled('Sign in with a passkey')
  await services.planStore.saveMember('core', 'person-5', { projectsAtOnce: 1 })
  await services.planStore.setWorksOn(busy.project.id, 'person-5', true)
  await services.tracker.updateProject(busy.project.id, {
    startOn: addDays(TODAY, 6),
    dueOn: addDays(TODAY, 20),
  })
  await services.tracker.updateProject(waiting.project.id, {
    startOn: addDays(TODAY, 8),
    dueOn: null,
  })
  await open(projectHref(waiting.project.id), waiting.project.title)
  const hintsOf = (name: RegExp): string[] =>
    [
      ...(screen.getByLabelText(name).closest('label')?.querySelectorAll(':scope small span') ??
        []),
    ].map(({ textContent }) => textContent)
  expect(hintsOf(/^Leo Martin/u)[0]).toBe(
    `Full ${spanText({ from: addDays(TODAY, 8), to: addDays(TODAY, 20) }, TODAY)}`,
  )
  expect(hintsOf(/^Leo Martin/u).join(',')).not.toMatch(/No project|until/u)
  expect(hintsOf(/^Wei Chen/u)[0]).toBe('Has room')
})

it('does not call someone full on the days that they could finish a project', async () => {
  // Above the others of Priya, who is on support now, so the lower one waits.
  const urgent = await projectCalled('Import from spreadsheets')
  await services.planStore.updatePlan(urgent.project.id, { rank: 0, durationWeeks: 2 })
  await open(projectHref(urgent.project.id), urgent.project.title)
  const row = screen.getByLabelText(/^Priya Nair/u).closest('label')
  expect(row?.textContent).toMatch(/Could finish \w+ \d+/u)
  expect(row?.textContent).not.toMatch(/Full/u)
})

it('says who has open issues in a project, also when they are not on it', async () => {
  const { project, plan, issues } = await projectCalled('Security audit export')
  const other = issues.find(
    (one) =>
      one.assigneeId !== null &&
      !plan.personIds.includes(one.assigneeId) &&
      currentStatus(one) !== 'done',
  )
  await open(projectHref(project.id), project.title)
  const boxes = screen
    .getAllByText(/^Has \d+ open issues? here$/u)
    .map((hint) => hint.closest('label'))
  const values = boxes.map((box) => box?.querySelector('input')?.checked)
  expect(other).toBeDefined()
  expect(values).toContain(false)
})

it('still says who has room when a project ends today', async () => {
  const { project } = await projectCalled('File uploads on the new storage')
  await services.tracker.updateProject(project.id, { dueOn: TODAY })
  await services.planStore.saveMember('core', 'person-5', { timeOff: [] })
  await open(projectHref(project.id), project.title)
  const row = screen.getByLabelText(/^Leo Martin/u).closest('label')
  expect(row?.textContent).toContain('Has room')
})

it('does not say that someone has room who is off on every day that is left', async () => {
  const { project } = await projectCalled('Team invitations without support')
  const off = { from: addDays(TODAY, 1), to: addDays(TODAY, 60) }
  await services.planStore.saveMember('core', 'person-5', { timeOff: [off] })
  await open(projectHref(project.id), project.title)
  const row = screen.getByLabelText(/^Leo Martin/u).closest('label')
  expect(row?.textContent).toContain(`Off ${spanText(off, TODAY)}`)
  expect(row?.textContent).not.toContain('Has room')
})

it('says how a project is doing when nothing is wrong', async () => {
  const waiting = (await allProjects()).find(
    ({ project, period }) => period !== null && project.startOn !== null && project.startOn > TODAY,
  )
  if (!waiting) {
    throw new Error('No project that waits')
  }
  await open(projectHref(waiting.project.id), waiting.project.title)
  screen.getByText('Not started yet')
})

it('goes back from a project to the plan of its own team', async () => {
  const work = await services.tracker.load()
  const { plans } = await services.planStore.load()
  const key = plans.find(({ periodId }) => periodId === 'mobile-4')?.projectId ?? ''
  const title = work.projects.find((project) => project.id === key)?.title ?? ''
  const user = await open(projectHref(key), title)
  await user.click(screen.getAllByRole('link', { name: 'Cycle 4' })[0] ?? document.body)
  await screen.findByRole('heading', { level: 1, name: 'Cycle 4' })
})

it('starts a project today', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  const user = await open(projectHref(project.id), project.title)
  expect(screen.getByLabelText(/^The end date is firm/u)).toHaveProperty('disabled', true)
  await user.click(screen.getByRole('button', { name: 'Start today' }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.startOn).toBe(TODAY)
  })
  expect(screen.queryByRole('button', { name: 'Start today' })).toBeNull()
})

it('delivers a project that had not started, and reopens it', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  const user = await open(projectHref(project.id), project.title)
  const dates = async (): Promise<(string | null)[]> => {
    const { startOn, finishedOn } = (await projectCalled(project.title)).project
    return [startOn, finishedOn]
  }
  await user.click(screen.getByRole('button', { name: 'Mark as delivered' }))
  await user.click(await screen.findByRole('button', { name: 'Reopen' }))
  await screen.findByRole('button', { name: 'Mark as delivered' })
  expect(await dates()).toStrictEqual([TODAY, null])
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await dates()).toStrictEqual([TODAY, TODAY])
  })
})

it('counts the end it offers as its own suggestion', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  await services.tracker.updateProject(project.id, { startOn: '2026-04-06', dueOn: '2026-05-01' })
  const suggested = { startOn: '2026-04-06', dueOn: '2026-05-01', personId: null }
  await services.planStore.updatePlan(project.id, { durationWeeks: 5, suggested })
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: /^Use May/u }))
  await waitFor(async () => {
    const { project: now, plan } = await projectCalled(project.title)
    expect(now.dueOn).toBe('2026-05-15')
    expect(plan.suggested).toStrictEqual({ ...suggested, dueOn: '2026-05-15' })
  })
})

it('puts a project last in the period it joins, or is added to', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  await user.selectOptions(screen.getByLabelText('Period'), 'core-8')
  const lastIn = async (periodId: string): Promise<string | undefined> => {
    const all = await allProjects()
    return all
      .filter(({ period }) => period?.id === periodId)
      .toSorted((one, other) => one.plan.rank - other.plan.rank)
      .at(-1)?.project.title
  }
  await waitFor(async () => {
    expect(await lastIn('core-8')).toBe(project.title)
  })
  cleanup()

  const again = await open('#plan', 'Cycle 7')
  await again.click(screen.getByRole('button', { name: 'Add project' }))
  const dialog = within(screen.getByRole('dialog'))
  await again.type(dialog.getByLabelText('Name: what will customers get?'), 'Brand new')
  await again.click(dialog.getByRole('button', { name: 'Add project' }))
  await screen.findByText(/^Added “Brand new” to web-app as number \d+\.$/u)
  expect(await lastIn('core-7')).toBe('Brand new')
})

it('knows a new day has started when the tab stays open', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  const { project } = await projectCalled('Sign in with a passkey')
  let today = TODAY
  services.today = () => today
  const user = await open(projectHref(project.id), project.title)
  today = '2026-04-02'
  act(() => {
    vi.advanceTimersByTime(60_000)
  })
  await user.click(screen.getByRole('button', { name: 'Mark as delivered' }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.finishedOn).toBe('2026-04-02')
  })
})

it('saves only the date that changed, and both when the other is emptied', async () => {
  const { project } = await projectCalled('Sign in with a passkey')
  // With a duration, a new end would take the place of the old one.
  await services.planStore.updatePlan(project.id, { durationWeeks: null })
  const save = vi.spyOn(services.tracker, 'updateProject')
  await open(projectHref(project.id), project.title)
  const setStart = (day: string): void => {
    const field = screen.getByLabelText('Starts')
    fireEvent.change(field, { target: { value: day } })
    fireEvent.blur(field)
  }
  setStart('2026-04-20')
  await waitFor(() => {
    expect(save).toHaveBeenLastCalledWith(project.id, { startOn: '2026-04-20' })
  })
  setStart('2026-07-01')
  await waitFor(() => {
    expect(save).toHaveBeenLastCalledWith(project.id, { startOn: '2026-07-01', dueOn: null })
  })
})

it('does not call a saved change lost when only the reload failed', async () => {
  vi.spyOn(console, 'error').mockReturnValue()
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  services.tracker.load = async () => {
    throw new Error('Offline')
  }
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.type(screen.getByLabelText('Title'), 'Sign the report{Enter}')
  await screen.findByText(/^Saved, but/u)
  // The form is gone, so nobody adds the issue twice.
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

it('says so when the comments cannot be loaded', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  services.tracker = {
    ...services.tracker,
    loadDetails: async () => {
      throw new Error('Offline')
    },
  }
  const [issue] = (await services.tracker.load()).issues
  globalThis.location.hash = issueHref(issue?.id ?? '')
  render(<App services={services} notice="Sample data" />)
  await screen.findByText('The comments could not be loaded.')
})

it('goes through the projects in order of priority, and changes that order', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  screen.getByText('1 of 8', { selector: 'span' })
  await user.selectOptions(screen.getByLabelText('Priority'), '1')
  await screen.findByText('“Security audit export” is now number 2. Its dates stay the same.')
  await user.click(screen.getByRole('link', { name: /^Previous project: /u }))
  await screen.findByText('1 of 8', { selector: 'span' })
})

it('starts a project today with the end that follows, and corrects the day it was delivered', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Start today' }))
  await screen.findByText(/starts today, and ends on /u)
  const { project: started, plan } = await projectCalled(project.title)
  expect(started.startOn).toBe(TODAY)
  expect(plan.suggested?.dueOn).toBe(started.dueOn)

  const done = (await projectCalled('New billing emails')).project
  cleanup()
  await open(projectHref(done.id), done.title)
  const field = screen.getByLabelText('Delivered')
  fireEvent.change(field, { target: { value: '2026-03-09' } })
  fireEvent.blur(field)
  await waitFor(async () => {
    expect((await projectCalled(done.title)).project.finishedOn).toBe('2026-03-09')
  })
})

it('says what a new date was before, also when it comes from the calendar', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  const end = screen.getByLabelText('Ends')
  end.focus()
  fireEvent.change(end, { target: { value: '2026-05-05' } })
  await screen.findByText(/^The firm end of “.*” is May 5 now\. It was /u, {}, { timeout: 2000 })
  expect(document.activeElement).toBe(end)
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project).toStrictEqual(project)
  })
})

it('saves a field only after the click that left it', async () => {
  const { project, plan } = await projectCalled('Import from spreadsheets')
  await open(projectHref(project.id), project.title)
  const duration = screen.getByLabelText('Duration in weeks')
  fireEvent.change(duration, { target: { value: '7' } })
  fireEvent.pointerDown(document.body, PRESS)
  fireEvent.blur(duration)
  await pause(20)
  expect((await projectCalled(project.title)).plan.durationWeeks).toBe(plan.durationWeeks)
  fireEvent.pointerUp(document.body, PRESS)
  await waitFor(async () => {
    expect((await projectCalled(project.title)).plan.durationWeeks).toBe(7)
  })
})

it('goes on to the next project after delivering one, and says what is still open', async () => {
  const { project } = await projectCalled('Team invitations without support')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Mark as delivered' }))
  await screen.findByText(/as delivered\. 3 issues are still open\.$/u)
  await user.click(screen.getByRole('link', { name: 'Next project: Search that forgives typos' }))
  await screen.findByRole('heading', { level: 1, name: 'Search that forgives typos' })
})

it('empties dates that make no sense in the next period, and undoes it', async () => {
  const title = 'Import from spreadsheets'
  const { project } = await projectCalled(title)
  await services.tracker.updateProject(project.id, { startOn: '2026-04-08' })
  const user = await open(projectHref(project.id), title)
  await user.selectOptions(screen.getByLabelText('Period'), 'Core team, Cycle 8')
  await screen.findByText(
    /to Cycle 8\. It has to be planned again, because its dates were outside/u,
  )
  expect((await projectCalled(title)).project.startOn).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    const now = await projectCalled(title)
    expect([now.project.startOn, now.period?.name]).toStrictEqual(['2026-04-08', 'Cycle 7'])
  })
})

it('does not save a date while someone types it, only once they leave the field', async () => {
  const { project } = await projectCalled('Security audit export')
  await open(projectHref(project.id), project.title)
  const end = screen.getByLabelText('Ends')
  end.focus()
  fireEvent.keyDown(end, { key: '6' })
  fireEvent.change(end, { target: { value: '2026-06-08' } })
  await pause(1000)
  expect((await projectCalled(project.title)).project).toStrictEqual(project)
  fireEvent.blur(end)
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.dueOn).toBe('2026-06-08')
  })
})

it('remembers the end that people counted on, once the work has started', async () => {
  const { project } = await projectCalled('Team invitations without support')
  await services.tracker.updateProject(project.id, { dueOn: '2026-04-10' })
  const user = await open(projectHref(project.id), project.title)
  const change = async (day: string): Promise<void> => {
    fireEvent.change(screen.getByLabelText('Ends'), { target: { value: day } })
    fireEvent.blur(screen.getByLabelText('Ends'))
    await screen.findByText(
      new RegExp(String.raw`^The end of “.*” is ${formatDay(day, TODAY)} now\.`),
    )
  }
  await change('2026-04-17')
  await screen.findByText('It was Apr 10 before it was moved.')
  await change('2026-04-24')
  screen.getByText('It was Apr 10 before it was moved.')
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.dueOn).toBe('2026-04-17')
  })
  screen.getByText('It was Apr 10 before it was moved.')
  await user.click(screen.getByRole('button', { name: 'Mark as delivered' }))
  await screen.findByText('Delivered 17 days before its end date of Apr 17 (was Apr 10)')
})

it('forgets the moved end when that is undone, and before the start', async () => {
  const started = await projectCalled('Team invitations without support')
  const user = await open(projectHref(started.project.id), started.project.title)
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2026-05-08' } })
  fireEvent.blur(screen.getByLabelText('Ends'))
  await screen.findByText(/before it was moved\.$/u)
  // Outside a field, the usual keys do the same as the button.
  await user.keyboard('{Control>}z{/Control}')
  await waitFor(async () => {
    expect(await projectCalled(started.project.title)).toStrictEqual(started)
  })
  cleanup()

  const { project } = await projectCalled('Sign in with a passkey')
  await open(projectHref(project.id), project.title)
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2026-05-22' } })
  fireEvent.blur(screen.getByLabelText('Ends'))
  await screen.findByText(/^The end of “.*” is May 22 now\./u)
  expect((await projectCalled(project.title)).plan.firstDueOn).toBeNull()
})

it('is not firm anymore when the tracker has no end', async () => {
  const { project } = await projectCalled('Security audit export')
  await services.tracker.updateProject(project.id, { dueOn: null })
  await open(projectHref(project.id), project.title)
  expect(screen.getByLabelText(/^The end date is firm/u)).toHaveProperty('checked', false)
  screen.getByText('Not set')
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2026-05-22' } })
  fireEvent.blur(screen.getByLabelText('Ends'))
  await screen.findByText(/^The end of “.*” is May 22 now\./u)
  expect((await projectCalled(project.title)).plan.firmOn).toBeNull()
})

it('warns when someone gets one project too many', async () => {
  const { project } = await projectCalled('Sign in with a passkey')
  await services.planStore.saveMember('core', 'person-0', { projectsAtOnce: 1 })
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByLabelText(/^Priya Nair/u))
  await screen.findByText(
    /^Priya Nair is now on .* has 2 projects at once .*, and the limit is 1\.$/u,
  )
})

it('says that a new issue was added, and leads to it', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.type(screen.getByLabelText('Title'), 'Ask for the format{Enter}')
  await screen.findByText(/^Added “Ask for the format”\./u)
  await user.click(screen.getByRole('link', { name: 'Open issue' }))
  await screen.findByRole('dialog', { name: 'Ask for the format' })
})

it('says that a moved project loses what was suggested for it', async () => {
  const { project } = await projectCalled('Sign in with a passkey')
  await services.planStore.updatePlan(project.id, {
    suggested: { startOn: project.startOn, dueOn: project.dueOn, personId: null },
  })
  const user = await open(projectHref(project.id), project.title)
  await user.selectOptions(screen.getByLabelText('Period'), 'Core team, Cycle 8')
  await screen.findByText(
    /It has to be planned again, because what was suggested was for Cycle 7\./u,
  )
})

it('makes the date firm that someone typed right before', async () => {
  const { project } = await projectCalled('Sign in with a passkey')
  const user = await open(projectHref(project.id), project.title)
  screen.getByLabelText('Ends').focus()
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2026-05-12' } })
  await user.click(screen.getByLabelText(/^The end date is firm/u))
  await waitFor(async () => {
    const now = await projectCalled(project.title)
    expect([now.project.dueOn, now.plan.firmOn]).toStrictEqual(['2026-05-12', '2026-05-12'])
  })
})

it('does not undo what someone else made firm in the meantime', async () => {
  const { project } = await projectCalled('Sign in with a passkey')
  await open(projectHref(project.id), project.title)
  await services.planStore.updatePlan(project.id, { firmOn: project.dueOn })
  fireEvent.change(screen.getByLabelText('Ends'), { target: { value: '2026-05-12' } })
  fireEvent.blur(screen.getByLabelText('Ends'))
  await screen.findByText(/^The end of “.*” is May 12 now\./u)
  expect((await projectCalled(project.title)).plan.firmOn).toBe(project.dueOn)
})

it('corrects the day of delivery, and undoes it', async () => {
  const { project } = await projectCalled('New billing emails')
  const user = await open(projectHref(project.id), project.title)
  fireEvent.change(screen.getByLabelText('Delivered'), { target: { value: '2026-03-02' } })
  fireEvent.blur(screen.getByLabelText('Delivered'))
  await screen.findByText(/^The delivery of “.*” is Mar 2 now\. It was /u)
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await screen.findByText('Undone.')
  expect((await projectCalled(project.title)).project).toStrictEqual(project)
})

it('waits with a date that would cost the other one, until the field is left', async () => {
  const { project, plan } = await projectCalled('Security audit export')
  await open(projectHref(project.id), project.title)
  const start = screen.getByLabelText('Starts')
  const pick = async (value: string): Promise<void> => {
    fireEvent.change(start, { target: { value } })
    await pause(900)
  }
  await pick('2026-06-06')
  expect((await projectCalled(project.title)).project).toStrictEqual(project)
  await pick('2026-03-10')
  const now = await projectCalled(project.title)
  expect(now.project).toStrictEqual({ ...project, startOn: '2026-03-10' })
  expect(now.plan.firmOn).toBe(plan.firmOn)
})

it('says which issues were added, and when', async () => {
  const { project, issues } = await projectCalled('Security audit export')
  await open(projectHref(project.id), project.title)
  const added = issues.filter(({ createdOn }) => createdOn > (project.startOn ?? ''))
  expect(added.length).toBeGreaterThan(0)
  const rows = screen.getAllByRole('row', { hidden: true }).map((row) => row.textContent)
  for (const { title, createdOn } of added) {
    expect(rows.find((row) => row.includes(`Added ${title}`))).toMatch(
      new RegExp(`^${formatDay(createdOn, TODAY)}`),
    )
  }
})

it('expects a project later when nobody is there, and says why', async () => {
  const { project } = await projectCalled('Team invitations without support')
  await open(projectHref(project.id), project.title)
  const expected = (): HTMLElement | null =>
    screen.getByText('Expected finish', { selector: 'dt' }).parentElement
  const before = expected()?.querySelector('dd')?.textContent
  expect(expected()?.textContent).not.toMatch(/nobody assigned/u)
  cleanup()
  await services.planStore.saveMember('core', 'person-0', {
    timeOff: [{ from: addDays(TODAY, 1), to: addDays(TODAY, 3) }],
  })
  await open(projectHref(project.id), project.title)
  expect(expected()?.textContent).toMatch(
    /That includes 3 working days when nobody assigned to it can work on it\./u,
  )
  expect(expected()?.querySelector('dd')?.textContent).not.toBe(before)
  cleanup()
  // With someone else on it, the pace does not know, so it says that.
  await services.planStore.setWorksOn(project.id, 'person-5', true)
  await open(projectHref(project.id), project.title)
  expect(expected()?.textContent).toMatch(/It does not allow for the time off of Priya Nair\./u)
  expect(expected()?.querySelector('dd')?.textContent).toBe(before)
  cleanup()
  // Without a forecast, there is nothing that leaves it out.
  await services.tracker.updateProject(project.id, { startOn: addDays(TODAY, -5), dueOn: null })
  await services.planStore.updatePlan(project.id, { durationWeeks: null })
  await services.planStore.saveMember('core', 'person-0', {
    timeOff: [{ from: TODAY, to: addDays(TODAY, 3) }],
  })
  await open(projectHref(project.id), project.title)
  expect(expected()?.textContent).toMatch(
    /^Expected finishNo forecast yetIt needs a duration .* its real pace counts\.$/u,
  )
})

it('saves a typed date when someone goes away while its calendar button has the focus', async () => {
  const { project } = await projectCalled('Search that forgives typos')
  const user = await open(projectHref(project.id), project.title)
  const field = screen.getByLabelText('Ends')
  screen.getByText(/^At its pace, the project finishes /u)
  await user.click(field)
  // A typed date does not save on its own.
  fireEvent.keyDown(field, { key: '5' })
  fireEvent.change(field, { target: { value: '2026-06-05' } })
  // This is what Chrome does then.
  field.blur = () => undefined
  globalThis.location.hash = '#plan'
  await screen.findByText(/ends on Jun 5|Jun 5/u, { selector: '.toast *' })
  expect((await projectCalled(project.title)).project.dueOn).toBe('2026-06-05')
})

it('says support turns in a row as one, and others apart', async () => {
  const { project } = await projectCalled('Dark mode for reports')
  const [first, second, third] = [0, 14, 42].map((start) => ({
    from: addDays(TODAY, 44 + start),
    to: addDays(TODAY, 57 + start),
    personIds: ['person-2'],
  }))
  if (!first || !second || !third) {
    throw new Error('The turns are missing.')
  }
  for (const turn of [first, second, third]) {
    await services.planStore.saveTurn('core-8', turn)
  }
  await services.planStore.updatePlan(project.id, { periodId: 'core-8' })
  await open(projectHref(project.id), project.title)
  const texts = screen.getAllByText(/^On support/u).map(({ textContent }) => textContent)
  expect(texts).toStrictEqual([
    `On support ${spanText({ from: first.from, to: second.to }, TODAY)}`,
    `On support ${spanText(third, TODAY)}`,
  ])
})

type Times = { startOn: Day | null; dueOn: Day | null; weeks: number | null }

/** Started and in a period, but nobody said how long it takes. */
const withoutDuration = async (): Promise<{
  user: UserEvent
  project: Project
  now: () => Promise<Times>
}> => {
  const { project } = await projectCalled('Security audit export')
  await services.tracker.updateProject(project.id, { startOn: addDays(TODAY, -5), dueOn: null })
  await services.planStore.updatePlan(project.id, { durationWeeks: null, firmOn: null })
  const user = await open(projectHref(project.id), project.title)
  const now = async (): Promise<Times> => {
    const { project: one, plan } = await projectCalled(project.title)
    return { startOn: one.startOn, dueOn: one.dueOn, weeks: plan.durationWeeks }
  }
  return { user, project, now }
}

it('asks for the duration when there is no end date, fills it in, and undoes both', async () => {
  const { user, now } = await withoutDuration()
  const before = await now()
  await user.type(screen.getByLabelText('How many weeks does it take?'), '4{Enter}')
  await waitFor(async () => {
    expect(await now()).toMatchObject({ weeks: 4 })
    expect((await now()).dueOn).not.toBeNull()
  })
  expect(screen.queryByLabelText('How many weeks does it take?')).toBeNull()
  expect(document.activeElement?.className).toBe('facts')
  screen.getByText(/^Around /u)
  await user.click(await screen.findByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await now()).toStrictEqual(before)
  })
})

it('fills in an empty end with a new start, but never moves one that is set', async () => {
  const { user, project, now } = await withoutDuration()
  await user.type(screen.getByLabelText('How many weeks does it take?'), '4{Enter}')
  await waitFor(async () => {
    expect((await now()).dueOn).not.toBeNull()
  })
  const { dueOn } = await now()
  const type = (day: string): void => {
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: day } })
    fireEvent.blur(screen.getByLabelText('Starts'))
  }
  type(addDays(TODAY, -4))
  await waitFor(async () => {
    expect(await now()).toMatchObject({ startOn: addDays(TODAY, -4), dueOn })
  })
  cleanup()
  await services.tracker.updateProject(project.id, { dueOn: null })
  await open(projectHref(project.id), project.title)
  type(addDays(TODAY, -1))
  await waitFor(async () => {
    const { startOn, dueOn: filled } = await now()
    expect(startOn).toBe(addDays(TODAY, -1))
    expect(filled !== null && dueOn !== null && filled >= dueOn).toBe(true)
  })
})

it('shows the chart from the first day, with the pace that the end date asks for', async () => {
  const { user } = await withoutDuration()
  screen.getByRole('img', { name: /issues finished on/u })
  expect(screen.queryByText('Even pace to the end date')).toBeNull()
  await user.type(screen.getByLabelText('How many weeks does it take?'), '4{Enter}')
  await screen.findByText('Even pace to the end date')
})

it('says that a project has no duration when it moves to a period, and leads to the question', async () => {
  const { user, project } = await withoutDuration()
  await user.selectOptions(screen.getByLabelText('Period'), 'Core team, Cycle 8')
  await screen.findByText(/^Moved “.*” to Cycle 8\..* Nobody said how long it takes yet\.$/u)
  await user.click(screen.getByRole('link', { name: 'Set duration' }))
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('How many weeks does it take?'))
  })
  expect(globalThis.location.hash).toBe(projectHref(project.id))
})

it('fills in the planned end also when the pace is slower, and says when that end is over', async () => {
  const { user, project, now } = await withoutDuration()
  await services.tracker.updateProject(project.id, { startOn: addDays(TODAY, -20) })
  cleanup()
  await open(projectHref(project.id), project.title)
  await user.type(screen.getByLabelText('How many weeks does it take?'), '4{Enter}')
  await waitFor(async () => {
    expect((await now()).dueOn).not.toBeNull()
  })
  cleanup()

  await services.tracker.updateProject(project.id, { startOn: addDays(TODAY, -40), dueOn: null })
  await services.planStore.updatePlan(project.id, { durationWeeks: null })
  await open(projectHref(project.id), project.title)
  await user.type(screen.getByLabelText('How many weeks does it take?'), '2{Enter}')
  await screen.findByText(
    /takes 2 weeks plus the buffer\. Its duration and .* over on .*, so it needs an end/u,
  )
  expect(await now()).toMatchObject({ weeks: 2, dueOn: null })
  await user.click(screen.getByRole('link', { name: 'Set end date' }))
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Ends'))
  })
})

it('replaces an end that a new start passes, when the duration is known', async () => {
  const { user, project, now } = await withoutDuration()
  await services.tracker.updateProject(project.id, { dueOn: addDays(TODAY, 10) })
  await services.planStore.updatePlan(project.id, { durationWeeks: 4 })
  const before = await now()
  cleanup()
  await open(projectHref(project.id), project.title)
  const field = screen.getByLabelText('Starts')
  fireEvent.change(field, { target: { value: addDays(TODAY, 14) } })
  fireEvent.blur(field)
  await screen.findByText(/ starts on .*, and ends on .* The start was .* The end was /u)
  const { startOn, dueOn } = await now()
  expect(startOn).toBe(addDays(TODAY, 14))
  expect(dueOn !== null && dueOn > addDays(TODAY, 14 + 28)).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await now()).toStrictEqual(before)
  })
})

it('says that the end date follows once there is a start', async () => {
  const { user, project, now } = await withoutDuration()
  await services.tracker.updateProject(project.id, { startOn: null })
  cleanup()
  await open(projectHref(project.id), project.title)
  await user.type(screen.getByLabelText('How many weeks does it take?'), '2{Enter}')
  await screen.findByText(/Its end date follows once it has a start\.$/u)
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect((await now()).weeks).toBeNull()
  })
  await user.type(await screen.findByLabelText('How many weeks does it take?'), '3{Enter}')
  await user.click(await screen.findByRole('link', { name: 'Set start date' }))
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Starts'))
  })
})

it('asks for no duration in the backlog, and fills in the end with the move to a period', async () => {
  const { user, project, now } = await withoutDuration()
  await services.planStore.updatePlan(project.id, { periodId: null, durationWeeks: 4 })
  const { plan } = await projectCalled(project.title)
  cleanup()
  await open(projectHref(project.id), project.title)
  expect(screen.queryByLabelText('How many weeks does it take?')).toBeNull()
  screen.getByText(/^It needs a period first\./u)
  await user.selectOptions(screen.getByLabelText('Period'), 'Core team, Cycle 7')
  await screen.findByText(/^Moved “.*” to Cycle 7\. It ends on /u)
  expect((await now()).dueOn).not.toBeNull()
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect((await now()).dueOn).toBeNull()
    expect((await projectCalled(project.title)).plan).toStrictEqual(plan)
  })
})

it('asks for an end date when a new start or period shows that the planned one is over', async () => {
  const { user, project } = await withoutDuration()
  await services.tracker.updateProject(project.id, { startOn: null })
  await services.planStore.updatePlan(project.id, { durationWeeks: 2 })
  cleanup()
  await open(projectHref(project.id), project.title)
  const field = screen.getByLabelText('Starts')
  fireEvent.change(field, { target: { value: addDays(TODAY, -40) } })
  fireEvent.blur(field)
  await screen.findByText(/^The start of .* over on .*, so it needs an end date from you\./u)
  screen.getByRole('link', { name: 'Set end date' })
  cleanup()

  await services.planStore.updatePlan(project.id, { periodId: null })
  await open(projectHref(project.id), project.title)
  await user.selectOptions(screen.getByLabelText('Period'), 'Core team, Cycle 7')
  await screen.findByText(
    /^Moved “.*” to Cycle 7\. Its duration .*, so it needs an end date from you\.$/u,
  )
  screen.getByRole('link', { name: 'Set end date' })
})

it('says how much later a project is expected with every issue that someone adds', async () => {
  const { project } = await projectCalled('Team invitations without support')
  const user = await open(projectHref(project.id), project.title)
  screen.getByText('On track')
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.click(screen.getByLabelText('Add another'))
  await user.type(screen.getByLabelText('Title'), 'Import people from a file{Enter}')
  await screen.findByText(
    'Added “Import people from a file”. The project is now expected Apr 14 to Apr 17, maybe after its end date, Apr 14. It was Apr 11 to Apr 13.',
  )
  // The next one goes on from there.
  expect(document.activeElement).toBe(screen.getByLabelText('Title'))
  await user.keyboard('Check the file')
  const form = within(screen.getByRole('dialog'))
  await user.click(form.getByRole('button', { name: 'Add issue' }))
  await screen.findByText(
    /expected Apr 18 to Apr 21, after its end date, Apr 14\. It was Apr 14 to Apr 17\.$/u,
  )
  expect(document.activeElement).toBe(screen.getByLabelText('Title'))
  await user.click(screen.getByRole('button', { name: 'Close' }))
  screen.getByText('Likely late, Apr 18 at best')
  screen.getByText(/^Without the 3 open issues added in the last 14 days, it would be/u)
})

it('keeps an issue that could not be added in the window, for another try', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(services.tracker, 'createIssue').mockRejectedValueOnce(new Error('Offline'))
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.click(screen.getByLabelText('Add another'))
  await user.type(screen.getByLabelText('Title'), 'Sign the report')
  await write('Description', 'With both names')
  const add = within(screen.getByRole('dialog')).getByRole('button', { name: 'Add issue' })
  await user.click(add)
  await screen.findByText('“Sign the report” could not be saved. Try again.')
  expect(screen.getByLabelText('Title')).toHaveProperty('value', 'Sign the report')
  await user.click(add)
  await screen.findByText(/^Added “Sign the report”\./u)
  expect(screen.getByLabelText('Title')).toHaveProperty('value', '')
  expect(screen.getByLabelText('Description').textContent).toBe('')
  const { issues } = await services.tracker.load()
  expect(issues.find(({ title }) => title === 'Sign the report')?.description).toBe(
    'With both names',
  )
})

it('says how much later an early estimate is, without a warning about its end date', async () => {
  const { project } = await projectCalled('Offline access on phones')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.type(screen.getByLabelText('Title'), 'One more{Enter}')
  await screen.findByText(/^Added “One more”\. .* expected around [^,.]*\. It was around [^.]*\.$/u)
})

it('keeps the text of a new issue for its own project', async () => {
  const { project } = await projectCalled('Security audit export')
  const other = await projectCalled('Search that forgives typos')
  const user = await open(projectHref(project.id), project.title)
  const start = async (): Promise<HTMLInputElement> => {
    await user.click(screen.getByRole('button', { name: 'Add issue' }))
    return screen.getByLabelText<HTMLInputElement>('Title')
  }
  await user.type(await start(), 'Sign the report')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await screen.findByText(/^Your new issue for “Security audit export” is not added yet\./u)
  cleanup()
  await open(projectHref(other.project.id), other.project.title)
  expect((await start()).value).toBe('')
  cleanup()
  await open(projectHref(project.id), project.title)
  expect((await start()).value).toBe('Sign the report')
})

it('says when a project is expected again after its last issue was done', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  for (const { id } of issues) {
    await services.tracker.moveIssue(id, 'done')
  }
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.type(screen.getByLabelText('Title'), 'One more{Enter}')
  await screen.findByText(/^Added “One more”\. The project is now expected [^,.]*\.$/u)
})

it('leaves the window for a new issue when someone opens the one before', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.click(screen.getByLabelText('Add another'))
  await user.type(screen.getByLabelText('Title'), 'Sign the report{Enter}')
  await screen.findByText(/^Added “Sign the report”\./u)
  await user.keyboard('Send')
  await user.click(screen.getByRole('link', { name: 'Open issue' }))
  await screen.findByText(/^Your new issue for “Security audit export” is not added yet\./u)
  const issue = await screen.findByRole('dialog', { name: 'Sign the report' })
  expect(document.querySelectorAll('dialog').length).toBe(1)
  await user.click(within(issue).getByRole('button', { name: 'Close' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

it('takes the next issue while one is being saved', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  const createIssue = services.tracker.createIssue
  const { answer, finish } = slowAnswer()
  vi.spyOn(services.tracker, 'createIssue').mockImplementationOnce(async (...issue) => {
    await answer
    return createIssue(...issue)
  })
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.click(screen.getByLabelText('Add another'))
  await user.type(screen.getByLabelText('Title'), 'First{Enter}')
  const next = screen.getByLabelText('Title')
  expect(next.closest('[inert]')).toBeNull()
  await user.keyboard('Second')
  finish()
  await screen.findByText(/^Added “First”\./u)
  expect(screen.getByLabelText('Title')).toBe(next)
  expect(next).toHaveProperty('value', 'Second')
  expect(document.activeElement).toBe(next)
  await user.keyboard('{Enter}')
  await screen.findByText(/^Added “Second”\./u)
})

it('counts the issues that are still being saved in the expected finish', async () => {
  const { project } = await projectCalled('Team invitations without support')
  const user = await open(projectHref(project.id), project.title)
  const createIssue = services.tracker.createIssue
  const { answer, finish } = slowAnswer()
  const create = vi.spyOn(services.tracker, 'createIssue').mockImplementation(async (...issue) => {
    // The first one is done before the third one starts.
    if (create.mock.calls.length > 1) {
      await answer
    }
    return createIssue(...issue)
  })
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.click(screen.getByLabelText('Add another'))
  await user.type(screen.getByLabelText('Title'), 'One')
  const submit = (): void => {
    const form = screen.getByLabelText('Title').closest('form')
    if (!form) {
      throw new Error('No form')
    }
    fireEvent.submit(form)
  }
  submit()
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Two' } })
  submit()
  await waitFor(() => {
    expect(create).toHaveBeenCalledTimes(2)
  })
  await user.type(screen.getByLabelText('Title'), 'Three{Enter}')
  finish()
  const message = await screen.findByText(/^Added “Three”\./u)
  const [, finishes] = /expected (.*), after its end date/u.exec(message.textContent) ?? []
  expect(message.textContent).toMatch(/ It was Apr 11 to Apr 13\.$/u)
  const shown = screen.getByText('Expected finish', { selector: 'dt' }).parentElement
  expect(shown?.querySelector('dd')?.textContent).toBe(finishes)
})

it('says that a finish without a latest day can be after the end date', async () => {
  const { project } = await projectCalled('Security audit export')
  await services.tracker.updateProject(project.id, { dueOn: addDays(TODAY, 300) })
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.type(screen.getByLabelText('Title'), 'One more{Enter}')
  await screen.findByText(/ is now expected [^,]* at best, maybe after its end date, /u)
})

it('does not count an issue that could not be added, also without a connection', async () => {
  const { project } = await projectCalled('Team invitations without support')
  const user = await open(projectHref(project.id), project.title)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(services.tracker, 'createIssue').mockRejectedValueOnce(new Error('Offline'))
  vi.spyOn(services.tracker, 'load').mockRejectedValueOnce(new Error('Offline'))
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  await user.type(screen.getByLabelText('Title'), 'One{Enter}')
  await screen.findByText('“One” could not be saved. Try again.')
  const add = within(screen.getByRole('dialog')).getByRole('button', { name: 'Add issue' })
  await waitFor(() => {
    expect(add).toHaveProperty('disabled', false)
  })
  await user.click(add)
  await screen.findByText(
    /^Added “One”\. The project is now expected Apr 14 to Apr 17, maybe after/u,
  )
})

it('has a description and comments, like an issue', async () => {
  const { project } = await projectCalled('Search that forgives typos')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add a description' }))
  await write('Description', 'People find it anyway.\n\n- [ ] in every language')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('People find it anyway.')
  await user.click(screen.getByRole('checkbox', { name: 'in every language' }))
  await waitFor(async () => {
    expect((await projectCalled(project.title)).project.description).toBe(
      'People find it anyway.\n\n- [x] in every language',
    )
  })
  await write('Add a comment', 'Which languages?')
  await user.click(screen.getByRole('button', { name: 'Comment' }))
  await screen.findByText('Which languages?', { selector: '.comments *' })
  expect((await services.tracker.loadDetails(project.id, 100)).comments).toMatchObject([
    { text: 'Which languages?', isMine: true },
  ])
})

it('says that a comment on a project is not sent, and leads back to it', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  await write('Add a comment', 'Half a thou')
  await user.click(screen.getByRole('link', { name: 'Open board' }))
  await screen.findByText('Your comment on “Security audit export” is not sent yet.')
  await user.click(screen.getByText('Open project', { selector: '.toast a' }))
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Add a comment'))
  })
  expect(screen.getByLabelText('Add a comment').textContent).toBe('Half a thou')
})

it('cancels an issue, says what that changes, and undoes it with the comment that was not sent', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  const issue = issues.find(({ title }) => title === 'Update the help page')
  if (!issue) {
    throw new Error('No issue')
  }
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByText(issue.title, { selector: '.issues a' }))
  const dialog = within(await screen.findByRole('dialog'))
  act(() => {
    dialog.getByLabelText('Add a comment').focus()
  })
  const field = dialog.getByLabelText<HTMLElement & { editor?: Editor }>('Add a comment')
  act(() => {
    field.editor?.commands.insertContent('Because')
  })
  await user.click(dialog.getByRole('button', { name: /^Cancel issue/u }))
  await screen.findByText(
    /^Canceled “Update the help page”\. It stays in GitHub\. The project is now expected .*\. It was .*\.$/u,
  )
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(globalThis.location.hash).toBe(projectHref(project.id))
  expect(screen.queryByText(issue.title, { selector: '.issues a' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await user.click(await screen.findByText(issue.title, { selector: '.issues a' }))
  const again = within(await screen.findByRole('dialog'))
  expect(again.getByLabelText('Add a comment').textContent).toBe('Because')
})

it('asks before it deletes an issue, and goes to its project from a page of its own', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  const issue = issues.find(({ title }) => title === 'Update the help page')
  if (!issue) {
    throw new Error('No issue')
  }
  const user = await open(issueHref(issue.id), issue.title)
  await user.click(screen.getByRole('button', { name: /^Delete issue…/u }))
  expect(document.activeElement?.textContent).toBe('Keep it')
  await user.keyboard('{Enter}')
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(screen.getByRole('button', { name: /^Delete issue…/u }))
  await user.click(screen.getByRole('button', { name: 'Delete issue' }))
  await screen.findByRole('heading', { level: 1, name: project.title })
  await screen.findByText(/^Deleted “Update the help page”\./u)
  expect(screen.queryByRole('button', { name: 'Undo', hidden: true })).toBeNull()
  expect((await projectCalled(project.title)).issues).toHaveLength(issues.length - 1)
})

it('brings back an issue that could not be deleted, with what was typed', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const { issues, project } = await projectCalled('Team invitations without support')
  const done = issues.find((one) => currentStatus(one) === 'done')
  if (!done) {
    throw new Error('No issue')
  }
  const { answer, finish } = slowAnswer()
  vi.spyOn(services.tracker, 'remove').mockImplementation(async () => {
    await answer
    throw new Error('Offline')
  })
  const user = await open(issueHref(done.id), done.title)
  await write('Add a comment', 'Wait')
  // There is nothing left to cancel.
  expect(screen.queryByRole('button', { name: /^Cancel issue/u })).toBeNull()
  await user.click(screen.getByRole('button', { name: /^Delete issue…/u }))
  await user.click(screen.getByRole('button', { name: 'Delete issue' }))
  await screen.findByRole('heading', { level: 1, name: project.title })
  // Nobody waits for a slow tracker.
  expect(screen.queryByText(done.title, { selector: '.issues a' })).toBeNull()
  // The message does not wait until everything is loaded again, and neither does its link.
  const loading = slowAnswer()
  const { load } = services.tracker
  vi.spyOn(services.tracker, 'load').mockImplementation(async () => {
    await loading.answer
    return load()
  })
  finish()
  const said = await screen.findByText(`“${done.title}” could not be deleted, so it is back.`)
  await user.click(within(said.parentElement ?? said).getByRole('link', { name: 'Open issue' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByLabelText('Add a comment').textContent).toBe('Wait')
})

it('leaves the tracker alone when someone undoes a cancel that could not be saved', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const { project } = await projectCalled('Team invitations without support')
  const title = 'Update the help page'
  const { answer, finish } = slowAnswer()
  vi.spyOn(services.tracker, 'cancel').mockImplementation(async () => {
    await answer
    throw new Error('Offline')
  })
  const restore = vi.spyOn(services.tracker, 'restore')
  const load = vi.spyOn(services.planStore, 'load')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByText(title, { selector: '.issues a' }))
  await user.click(await screen.findByRole('button', { name: /^Cancel issue/u }))
  await user.click(await screen.findByRole('button', { name: 'Undo', hidden: true }))
  load.mockClear()
  finish()
  await screen.findByText(`“${title}” could not be canceled, so it is back.`)
  // Once after the cancel, and once after the undo.
  await waitFor(() => {
    expect(load).toHaveBeenCalledTimes(2)
  })
  expect(restore).not.toHaveBeenCalled()
  screen.getByText(title, { selector: '.issues a' })
})

it('shows a message in the window of an issue after a question above it', async () => {
  const user = await open('#board-core', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Remove personal data from exports' }))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByRole('button', { name: /^Delete issue…/u }))
  await user.click(screen.getByRole('button', { name: 'Keep it' }))
  await user.selectOptions(within(dialog).getByLabelText('Status'), 'In progress')
  await waitFor(() => {
    expect(dialog.querySelector('.toast')?.textContent).toContain('In progress')
  })
})

it('has no menu for an issue that someone can neither cancel nor delete', async () => {
  const { issues } = await projectCalled('Team invitations without support')
  const done = issues.find((one) => currentStatus(one) === 'done')
  if (!done) {
    throw new Error('No issue')
  }
  const load = services.tracker.load
  vi.spyOn(services.tracker, 'load').mockImplementation(async () => {
    const all = await load()
    return { ...all, issues: all.issues.map((one) => ({ ...one, canDelete: false })) }
  })
  await open(issueHref(done.id), done.title)
  expect(screen.queryByRole('button', { name: 'More for this issue' })).toBeNull()
})

it('cancels a project with its issues, and undoes it with its place in the plan', async () => {
  const before = await projectCalled('Team invitations without support')
  const { project, issues } = before
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: /^Cancel project/u }))
  await screen.findByText(
    `Canceled “${project.title}”. It stays in GitHub, with its ${issues.length} issues.`,
  )
  await screen.findByRole('heading', { level: 1, name: /Cycle/u })
  expect((await allProjects()).some((one) => one.project.id === project.id)).toBe(false)
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect(await projectCalled(project.title)).toStrictEqual(before)
  })
})

it('goes to the plan after canceling a project that an issue was open above', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByText(issues[0]?.title ?? '', { selector: '.issues a' }))
  await user.click(await screen.findByRole('button', { name: 'Full page' }))
  // The page of the project starts again below the issue.
  await user.click(await screen.findByRole('button', { name: 'Leave full page' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }))
  await user.click(await screen.findByRole('button', { name: /^Cancel project/u }))
  await screen.findByRole('heading', { level: 1, name: /Cycle/u })
})

it('keeps a comment on a project, without taking the focus from the page', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  await write('Add a comment', 'Half a thou')
  await user.click(screen.getByRole('link', { name: /^Next project: /u }))
  await screen.findByText('Your comment on “Security audit export” is not sent yet.')
  await user.click(screen.getByRole('link', { name: /^Previous project: /u }))
  await screen.findByRole('heading', { level: 1, name: project.title })
  const field = await screen.findByLabelText('Add a comment')
  expect(field.textContent).toBe('Half a thou')
  expect(document.activeElement).not.toBe(field)
})

it('asks whether customers have it when the last open issue is canceled', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  const [last, ...others] = issues.toReversed()
  for (const { id } of others) {
    await services.tracker.moveIssue(id, 'done')
  }
  const user = await open(issueHref(last?.id ?? ''), last?.title ?? '')
  await user.click(screen.getByRole('button', { name: /^Cancel issue/u }))
  await screen.findByText(
    `Canceled “${last?.title ?? ''}”. It stays in GitHub. It was the last open issue of “${project.title}”. Do customers have it?`,
  )
})

it('takes a canceled issue away before that is saved, and brings back what was typed with the undo', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  const title = 'Update the help page'
  const id = issues.find((one) => one.title === title)?.id ?? ''
  const { answer, finish } = slowAnswer()
  const { cancel } = services.tracker
  vi.spyOn(services.tracker, 'cancel').mockImplementation(async (...args) => {
    await answer
    await cancel(...args)
  })
  const user = await open(projectHref(project.id), project.title)
  await services.tracker.addComment(id, 'Not needed')
  await user.click(screen.getByText(title, { selector: '.issues a' }))
  const dialog = within(await screen.findByRole('dialog'))
  await user.click(await dialog.findByRole('button', { name: 'Edit your comment' }))
  await write('Your comment', ', really')
  await user.click(dialog.getByRole('button', { name: /^Cancel issue/u }))
  await screen.findByText(/^Canceled “Update the help page”/u)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText(title, { selector: '.issues a' })).toBeNull()
  expect(screen.queryByText(/is not saved yet/u)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  // That shows at once too.
  await screen.findByText(title, { selector: '.issues a' })
  finish()
  await screen.findByText('Undone.')
  await user.click(await screen.findByText(title, { selector: '.issues a' }))
  const again = within(await screen.findByRole('dialog'))
  expect((await again.findByLabelText('Your comment')).textContent).toBe('Not needed, really')
})

it('deletes a project, and leaves its issues in the tracker', async () => {
  const { project } = await projectCalled('Team invitations without support')
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: /^Delete project…/u }))
  screen.getByText(/ Its 9 issues stay in GitHub, but not here\.$/u)
  await user.click(screen.getByRole('button', { name: 'Delete project' }))
  await screen.findByRole('heading', { level: 1, name: /Cycle/u })
  await screen.findByText(`Deleted “${project.title}”.`)
  expect((await allProjects()).some((one) => one.project.id === project.id)).toBe(false)
})

it('leads back to a change of a comment on a project that is not saved', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  await user.click(await screen.findByRole('button', { name: 'Edit your comment' }))
  await write('Your comment', 'Or next week.')
  await user.click(screen.getByRole('link', { name: 'Open board' }))
  await screen.findByText(/^The change to your comment on .* is not saved yet\.$/u)
  await user.click(screen.getByText('Open project', { selector: '.toast a' }))
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Your comment'))
  })
})

it('offers the undo of a cancel also right after a field was changed', async () => {
  const { project } = await projectCalled('Team invitations without support')
  const user = await open(projectHref(project.id), project.title)
  await user.type(screen.getByLabelText('Name'), '!')
  // This click leaves the field too.
  await user.click(screen.getByRole('button', { name: /^Cancel project/u }))
  await screen.findByRole('heading', { level: 1, name: /Cycle/u })
  await screen.findByText(/^Canceled “Team invitations without support”/u)
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect((await projectCalled(`${project.title}!`)).project.id).toBe(project.id)
  })
})

it('leads from the board to a project whose last open issue was canceled', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  const [last, ...others] = issues.toReversed()
  for (const { id } of others) {
    await services.tracker.moveIssue(id, 'done')
  }
  const user = await open('#board', 'Core team board')
  globalThis.location.hash = issueHref(last?.id ?? '')
  const dialog = within(await screen.findByRole('dialog'))
  await user.click(dialog.getByRole('button', { name: /^Cancel issue/u }))
  await user.click(await screen.findByText('Open project', { selector: '.toast a' }))
  await screen.findByRole('heading', { level: 1, name: project.title })
})

it('shows the newest comments first, and the ones before them for whoever asks', async () => {
  const { project } = await projectCalled('Search that forgives typos')
  const { tracker } = services
  const say = async (count: number): Promise<void> => {
    const { comments } = await tracker.loadDetails(project.id, 100)
    for (let place = comments.length + 1; place <= comments.length + count; place += 1) {
      await tracker.addComment(project.id, `Comment ${place}`)
    }
  }
  await say(30)
  const user = await open(projectHref(project.id), project.title)
  const shown = (): string[] =>
    screen
      .queryAllByText(/^Comment \d+$/u, { selector: '.comments *' })
      .map((one) => one.textContent)
  const names = (from: number, to: number): string[] =>
    Array.from({ length: from - to + 1 }, (_, index) => `Comment ${from - index}`)
  const older = await screen.findByRole('button', { name: 'Show older comments (25)' })
  expect(shown()).toStrictEqual(names(30, 26))
  // A new one does not push out the oldest of them.
  await say(1)
  await act(async () => {
    fireEvent(document, new Event('visibilitychange'))
    await Promise.resolve()
  })
  await waitFor(() => {
    expect(shown()).toStrictEqual(names(31, 26))
  })
  const load = vi.spyOn(tracker, 'loadDetails').mockRejectedValueOnce(new Error('Offline'))
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await user.click(older)
  await screen.findByRole('button', { name: 'They could not be loaded. Try again' })
  load.mockRestore()
  await user.click(older)
  // The same twenty as the first time.
  const oldest = await screen.findByRole('button', { name: 'Show older comments (5)' })
  expect(shown()).toStrictEqual(names(31, 6))
  // The keyboard goes on with the first one that is new.
  await waitFor(() => {
    expect(document.activeElement?.textContent).toContain('Comment 25')
  })
  await user.click(oldest)
  await screen.findByText('Comment 1', { selector: '.comments *' })
  expect(shown()).toStrictEqual(names(31, 1))
  expect(screen.queryByRole('button', { name: /older comments/u })).toBeNull()
})

it('folds a long description on the page of a project, and not in an issue', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(900)
  const { project, issues } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  const [button] = await screen.findAllByRole('button', { name: 'Show more' })
  if (!button) {
    throw new Error('Nothing is folded')
  }
  expect(button.getAttribute('aria-expanded')).toBe('false')
  await user.click(button)
  expect(button.textContent).toBe('Show less')
  await user.click(button)
  expect(button.textContent).toBe('Show more')
  // Someone who just wrote in it sees what they wrote, also at the end.
  await user.click(screen.getByRole('button', { name: 'Edit the description' }))
  await user.click(await screen.findByRole('button', { name: 'Cancel' }))
  const description = within(
    screen.getByRole('heading', { name: 'Description' }).closest('section') ?? document.body,
  )
  await description.findByRole('button', { name: 'Show less' })
  cleanup()
  const long = issues.find(({ title }) => title === 'Remove personal data from exports')
  await open(issueHref(long?.id ?? ''), long?.title ?? '')
  expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull()
})

/** Opens the form of the part with the relations, and chooses one. */
const relate = async (user: UserEvent, relation: string, title: string): Promise<void> => {
  await user.click(screen.getByRole('button', { name: 'Add relation' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Relation' }), relation)
  await user.click(screen.getByRole('combobox', { name: /^(Issue|Project)$/u, expanded: true }))
  await user.click(
    within(screen.getByRole('listbox')).getByRole('option', { name: new RegExp(`^${title}`, 'u') }),
  )
}
const related = (relation: string): string[] => {
  const group = screen.queryByRole('group', { name: relation })
  return group === null
    ? []
    : within(group)
        .getAllByRole('link')
        .map(({ textContent }) => textContent)
}

it('says what blocks a project, warns about the dates, and undoes it', async () => {
  const [next, first] = ['Sign in with a passkey', 'File uploads on the new storage']
  const { project } = await projectCalled(next)
  const user = await open(projectHref(project.id), next)
  expect(related('Blocked by')).toStrictEqual([])
  await relate(user, 'Blocked by', first)
  await screen.findByText(
    new RegExp(String.raw`^“${next}” is now blocked by “${first}”\. It starts before that ends, `),
  )
  expect(related('Blocked by')).toStrictEqual([first])
  screen.getByText(new RegExp(`^Starts before “${first}” ends, `), { selector: '.signals li' })
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(() => {
    expect(related('Blocked by')).toStrictEqual([])
  })
})

it('shows both ends of a relation, and removes it from either one', async () => {
  const [one, other] = ['Dark mode for reports', 'Sharing outside the company']
  const { project } = await projectCalled(one)
  const { project: second } = await projectCalled(other)
  const user = await open(projectHref(project.id), one)
  await relate(user, 'Blocks', other)
  await screen.findByText(`“${one}” now blocks “${other}”.`)
  expect(related('Blocks')).toStrictEqual([other])
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(() => {
    expect(related('Blocks')).toStrictEqual([])
  })
  await relate(user, 'Blocks', other)
  await screen.findByText(`“${one}” now blocks “${other}”.`)
  await relate(user, 'Relates to', other)
  await screen.findByText(`“${one}” now relates to “${other}”.`)
  expect([related('Blocks'), related('Relates to')]).toStrictEqual([[other], [other]])
  cleanup()
  await open(projectHref(second.id), other)
  expect([related('Blocked by'), related('Relates to')]).toStrictEqual([[one], [one]])
  await user.click(screen.getByRole('button', { name: `Remove “${one}” from “Blocked by”` }))
  await screen.findByText(`“${other}” is no longer blocked by “${one}”.`)
  await user.click(screen.getByRole('button', { name: `Remove “${one}” from “Relates to”` }))
  await screen.findByText(`“${other}” no longer relates to “${one}”.`)
  expect((await projectCalled(one)).project.relatedIds).toStrictEqual([])
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(async () => {
    expect((await projectCalled(one)).project.relatedIds).toStrictEqual([second.id])
  })
  expect(related('Relates to')).toStrictEqual([one])
})

it('links issues, also of different projects, and says on the board what blocks one', async () => {
  const { issues } = await services.tracker.load()
  const [one, other] = ['Update the help page', 'Suggest a spelling']
  const issue = issues.find(({ title }) => title === one)
  const blocker = issues.find(({ title }) => title === other)
  const user = await open(issueHref(issue?.id ?? ''), one)
  await relate(user, 'Blocked by', other)
  await screen.findByText(`“${one}” is now blocked by “${other}”.`)
  const cardText = async (): Promise<string> => {
    cleanup()
    await open('#board', 'Core team board')
    return screen.getByRole('button', { name: one }).closest('li')?.textContent ?? ''
  }
  expect(await cardText()).toContain(`Blocked by ${blocker?.key ?? ''}`)
  await services.tracker.moveIssue(blocker?.id ?? '', 'done')
  expect(await cardText()).not.toContain('Blocked by')
})

it('says how many relations are not in this tool', async () => {
  const { project } = await projectCalled('Dark mode for reports')
  await services.tracker.setBlockedBy(project.id, 'elsewhere-1', true)
  const { project: other } = await projectCalled('Sharing outside the company')
  await services.tracker.setRelated(project.id, other.id, true)
  const load = services.tracker.load
  services.tracker.load = async () => {
    const all = await load()
    return { ...all, projects: all.projects.filter(({ id }) => id !== other.id) }
  }
  await open(projectHref(project.id), project.title)
  screen.getByText('2 are not in this tool.')
})

it('does not say when a project could finish while one without an end blocks it', async () => {
  const [next, first] = ['Import from spreadsheets', 'Sharing outside the company']
  const { project } = await projectCalled(next)
  const { project: other } = await projectCalled(first)
  await open(projectHref(project.id), next)
  expect(screen.getAllByText(/^Could finish /u).length).toBeGreaterThan(0)
  cleanup()
  await services.tracker.setBlockedBy(project.id, other.id, true)
  await open(projectHref(project.id), next)
  screen.getByText('No end date yet')
  expect(screen.queryByText(/^Could finish /u)).toBeNull()
})

it('offers nothing that would make a circle, and nothing that is over', async () => {
  const [first, next] = ['Team invitations without support', 'Activity history for admins']
  const { project } = await projectCalled(first)
  const user = await open(projectHref(project.id), first)
  expect(related('Blocks')).toStrictEqual([next])
  await user.click(screen.getByRole('button', { name: 'Add relation' }))
  const offered = async (relation: string, text: string): Promise<number> => {
    await user.selectOptions(screen.getByRole('combobox', { name: 'Relation' }), relation)
    const field = screen.getByRole('combobox', { name: 'Project' })
    await user.clear(field)
    await user.type(field, text)
    await screen.findByText(new RegExp(String.raw`found$|“${text}”\.( One that is|$)`, 'u'), {
      selector: '[role=status]',
    })
    return within(screen.getByRole('listbox')).queryAllByRole('option').length
  }
  expect(await offered('Blocked by', next)).toBe(0)
  expect(await offered('Blocked by', 'Security audit')).toBe(1)
  expect(await offered('Blocked by', 'New billing emails')).toBe(0)
  expect(await offered('Relates to', 'New billing emails')).toBe(1)
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('combobox', { name: 'Relation' })).toBeNull()
})

it('offers only a link for something that is over', async () => {
  const { issues } = await services.tracker.load()
  const title = 'Update the help page'
  const issue = issues.find((one) => one.title === title)
  await services.tracker.moveIssue(issue?.id ?? '', 'done')
  const user = await open(issueHref(issue?.id ?? ''), title)
  await user.click(screen.getByRole('button', { name: 'Add relation' }))
  const choice = within(screen.getByRole('combobox', { name: 'Relation' }))
  expect(choice.getAllByRole('option').map(({ textContent }) => textContent)).toStrictEqual([
    'Relates to',
  ])
})

it('says so when there is nothing to choose', async () => {
  const { project } = await projectCalled('Dark mode for reports')
  const load = services.tracker.load
  services.tracker.load = async () => ({ ...(await load()), projects: [project] })
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add relation' }))
  screen.getByText('There is no other project to choose.')
  expect(screen.queryByRole('combobox', { name: 'Project' })).toBeNull()
})

it('keeps the list of a new relation open until someone is done with it', async () => {
  const { issues, project } = await projectCalled('Security audit export')
  const [issue] = issues
  const user = await open(projectHref(project.id), project.title)
  await user.click(screen.getByRole('button', { name: 'Add relation' }))
  globalThis.location.hash = issueHref(issue?.id ?? '')
  const dialog = within(await screen.findByRole('dialog'))
  await user.click(dialog.getByRole('button', { name: 'Add relation' }))
  // The page below has the same form, and keeps its own.
  const choice = dialog.getByRole('combobox', { name: 'Relation' })
  await waitFor(() => {
    expect(document.activeElement).toBe(choice)
  })
  await user.click(dialog.getByRole('combobox', { name: 'Issue' }))
  await user.click(dialog.getByRole('heading', { name: 'Comments' }))
  dialog.getByRole('listbox')
  choice.focus()
  await user.keyboard('{Escape}')
  expect(dialog.queryByRole('listbox')).toBeNull()
  // Only the form is gone.
  dialog.getByRole('button', { name: 'Add relation' })
})

it('shows a relation again when it could not be saved', async () => {
  const [next, first] = ['Activity history for admins', 'Team invitations without support']
  const { project } = await projectCalled(next)
  services.tracker.setBlockedBy = async () => {
    throw new Error('No answer')
  }
  const user = await open(projectHref(project.id), next)
  await user.click(screen.getByRole('button', { name: `Remove “${first}” from “Blocked by”` }))
  await screen.findByText('That change could not be saved. Try again.')
  expect(related('Blocked by')).toStrictEqual([first])
})
