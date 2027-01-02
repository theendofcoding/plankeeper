// @vitest-environment happy-dom
/** Uses the board and its issues the way a person does. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { addDays, formatDay, isWithin } from '../core/day.ts'
import { currentStatus, type Issue, type Status, STATUSES } from '../core/model.ts'
import { Refusal } from '../ports.ts'
import { boardHref, issueHref, issuesHref, projectHref } from './route.ts'
import {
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

/** The board has a row for each project, with a cell for each status. */
const cellsOf = (column: string): HTMLElement[] => screen.getAllByRole('group', { name: column })
const nameOfColumn = (column: string): HTMLElement =>
  screen.getByRole('heading', { level: 2, name: new RegExp(`^${column}`) })
const cardsIn = (column: string): HTMLElement[] =>
  cellsOf(column).flatMap((cell) => within(cell).queryAllByRole('listitem'))
const cellOf = (column: string, project: string): HTMLElement =>
  within(screen.getByRole('region', { name: project })).getByRole('group', { name: column })
const checkbox = (name: string): HTMLInputElement =>
  screen.getByRole<HTMLInputElement>('checkbox', { name })
const onNarrowScreen = (): void => {
  // Every question about the screen gets the answer yes.
  vi.spyOn(globalThis, 'matchMedia').mockReturnValue(globalThis.matchMedia('all'))
}
const listOf = (label: string): HTMLElement =>
  screen.getByRole('button', { name: new RegExp(`^${label} `) })

it('shows old finished issues on the board of one project, but not on the one for all', async () => {
  const { project } = await projectCalled('Security audit export')
  const old = /^List the evidence the auditor asks for/u
  await open('#board', 'Core team board')
  expect(screen.queryByRole('button', { name: old })).toBeNull()
  cleanup()
  await open(issuesHref(project.id), project.title)
  screen.getByRole('button', { name: old })
})

it('leads to the plan when nothing is in progress', async () => {
  const answer = await services.tracker.load()
  vi.spyOn(services.tracker, 'load').mockResolvedValue({ ...answer, projects: [], issues: [] })
  const user = await open('#board', 'Core team board')
  screen.getByText(/^No project is in progress\./u)
  await user.click(screen.getByRole('link', { name: 'Go to the plan' }))
  await screen.findByRole('heading', { level: 1, name: 'Cycle 7' })
})

it('shows a started project from the backlog on the board of every team', async () => {
  const { project } = await projectCalled('Import from spreadsheets')
  await services.tracker.updateProject(project.id, { startOn: TODAY })
  await services.tracker.createIssue(project.id, {
    title: 'Read the first file',
    assigneeId: null,
    sourceId: 'web-app',
  })
  await services.planStore.updatePlan(project.id, { periodId: null })
  await open('#board', 'Core team board')
  screen.getByRole('button', { name: /^Read the first file/u })
})

it('edits an issue, and saves its title when Escape closes it', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: /^Suggest a spelling/u }))
  const dialog = within(screen.getByRole('dialog'))
  await user.selectOptions(dialog.getByLabelText('Status'), 'In review')
  await user.type(dialog.getByLabelText('Title'), ' for a word')
  await user.click(dialog.getByRole('button', { name: 'Add a description' }))
  await write('Description', 'More **details**')
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  await dialog.findByText('details', { selector: 'strong' })
  await write('Add a comment', 'Looks good')
  await user.click(dialog.getByRole('button', { name: 'Comment' }))
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  await waitFor(async () => {
    const { issues } = await services.tracker.load()
    const issue = issues.find(({ title }) => title === 'Suggest a spelling for a word')
    expect(issue?.statusChanges.at(-1)?.to).toBe('in-review')
    expect(issue?.description).toBe('More **details**')
    const { comments } = await services.tracker.loadDetails(issue?.id ?? '', 100)
    expect(comments.at(-1)?.text).toBe('Looks good')
  })
})

it('moves a card to the column it is dropped on, and back', async () => {
  const user = await open('#board', 'Core team board')
  const title = 'Suggest a spelling'
  const isIn = (column: string): boolean =>
    cardsIn(column).some((card) => within(card).queryByText(title) !== null)
  expect(isIn('In progress')).toBe(true)
  const { issues } = await services.tracker.load()
  const key = issues.find((issue) => issue.title === title)?.id
  fireEvent.drop(nameOfColumn('In review'), {
    dataTransfer: { getData: () => key },
  })
  await waitFor(() => {
    expect(isIn('In review')).toBe(true)
  })
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(() => {
    expect(isIn('In progress')).toBe(true)
  })
})

it('shows one person on the board, and keeps that in the link', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(listOf('Person'))
  await user.click(checkbox('Wei Chen'))
  await waitFor(() => {
    expect(globalThis.location.hash).toBe('#board-core--person-4')
  })
  const { issues } = await services.tracker.load()
  expect(cardsIn('In progress')).not.toStrictEqual([])
  for (const card of cardsIn('In progress')) {
    within(card).getByText('Wei Chen')
  }
  expect(issues.some(({ assigneeId }) => assigneeId === null)).toBe(true)

  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  const dialog = within(screen.getByRole('dialog'))
  expect(document.activeElement).toBe(dialog.getByLabelText('Title'))
  await user.type(dialog.getByLabelText('Title'), 'Something new')
  await user.selectOptions(dialog.getByLabelText('Started project'), 'Security audit export')
  await user.click(dialog.getByRole('button', { name: 'Add issue' }))
  await screen.findByText(/^Added “Something new”( for .+)?\.$/u)
  const added = (await services.tracker.load()).issues.at(-1)
  expect([added?.title, added?.assigneeId]).toStrictEqual(['Something new', 'person-4'])

  await user.click(listOf('Person'))
  await user.click(checkbox('Wei Chen'))
  await user.click(checkbox('No assignee'))
  await waitFor(() => {
    expect(globalThis.location.hash).toBe('#board-core--nobody')
  })
  expect(screen.queryByText('Something new')).toBeNull()
})

it('says how long an issue has been blocked, from the first day', async () => {
  await open('#board', 'Core team board')
  within(cellOf('Blocked', 'Security audit export')).getByText('Blocked for 5 days')
})

it('gives an issue the whole page from its own link, and keeps an unsent comment', async () => {
  const { issues } = await services.tracker.load()
  const issue = issues.find(({ title }) => title === 'Suggest a spelling')
  const user = await open(issueHref(issue?.id ?? ''), 'Suggest a spelling')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByRole('link', { name: 'Board' }).getAttribute('aria-current')).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Open project' }).getAttribute('href')).toBe(
    projectHref(issue?.projectId ?? ''),
  )
  await write('Add a comment', 'Half a thou')
  await user.click(screen.getByRole('link', { name: 'Open project' }))
  await screen.findByText('Your comment on “Suggest a spelling” is not sent yet.')
  await user.click(screen.getByRole('link', { name: 'Open issue' }))
  // From another screen, it opens above that one. It can have the whole page there too.
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.getByLabelText('Add a comment').textContent).toBe('Half a thou')
  await user.click(dialog.getByRole('button', { name: 'Full page' }))
  await screen.findByRole('heading', { level: 1, name: 'Suggest a spelling' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByLabelText('Add a comment').textContent).toBe('Half a thou')
  globalThis.history.back()
  await screen.findByRole('heading', { level: 1, name: 'Search that forgives typos' })
  expect(screen.queryByRole('dialog')).toBeNull()
  cleanup()
  await open('#issue-nope-1', 'This issue is not here')
})

it('goes back to the board that an issue was opened from, also after a visit to its project', async () => {
  const user = await open('#board-core--person-2', 'Core team board')
  const expectBoard = async (): Promise<void> =>
    waitFor(() => {
      expect(globalThis.location.hash).toBe('#board-core--person-2')
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  await user.click(screen.getByRole('button', { name: 'Suggest a spelling' }))
  await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Close' }))
  await expectBoard()

  await user.click(screen.getByRole('button', { name: 'Suggest a spelling' }))
  await user.click(
    within(await screen.findByRole('dialog')).getByRole('link', {
      name: 'Open project',
    }),
  )
  await screen.findByRole('heading', { level: 1, name: 'Search that forgives typos' })
  // The board is still about the same person.
  expect(screen.getByRole('link', { name: 'Board' }).getAttribute('href')).toBe(
    '#board-core--person-2',
  )
  globalThis.history.back()
  await screen.findByRole('dialog')
  screen.getByRole('heading', { level: 1, name: 'Core team board', hidden: true })
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await expectBoard()
})

it('goes from person to person on the board, and says so when someone has nothing', async () => {
  const user = await open('#board-core--person-4', 'Core team board')
  await user.click(screen.getByRole('link', { name: 'Next person: Leo Martin' }))
  await screen.findByText(/^Leo Martin has no open or recently finished issues\./u)
  await user.click(screen.getByRole('link', { name: 'Next person: No assignee' }))
  await waitFor(() => {
    expect(screen.queryByText(/has no open or recently/u)).toBeNull()
  })
  expect(screen.queryByRole('link', { name: /^Next person/u })).toBeNull()
})

it('gives an issue to someone, asks why it is blocked, and undoes it inside the dialog', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
  const dialog = within(await screen.findByRole('dialog'))
  await user.selectOptions(dialog.getByLabelText('Assignee'), 'Ana Souza')
  await dialog.findByText('Ana Souza has “Copy existing files” now.')
  await user.click(dialog.getByRole('button', { name: 'Undo', hidden: true }))
  await waitFor(() => {
    expect(dialog.getByLabelText('Assignee')).toHaveProperty('value', 'person-3')
  })
  await user.selectOptions(dialog.getByLabelText('Status'), 'Blocked')
  await dialog.findByText('Moved “Copy existing files” to Blocked.')
  await user.click(dialog.getByRole('link', { name: 'Say why', hidden: true }))
  expect(document.activeElement).toBe(dialog.getByLabelText('Add a comment'))
  await user.selectOptions(dialog.getByLabelText('Status'), 'In progress')
  await dialog.findByText('Moved “Copy existing files” to In progress.')
  await user.selectOptions(dialog.getByLabelText('Status'), 'Blocked')
  await dialog.findByText('Moved “Copy existing files” to Blocked.')
  await user.click(dialog.getByRole('button', { name: 'Close' }))
  await user.click(await screen.findByRole('link', { name: 'Say why', hidden: true }))
  await screen.findByRole('dialog')
})

it('asks whether customers have it after the last issue', async () => {
  const { project } = await projectCalled('Sign in with a passkey')
  const { issues } = await services.tracker.load()
  const own = issues.filter(({ projectId }) => projectId === project.id)
  for (const { id } of own.slice(1)) {
    await services.tracker.moveIssue(id, 'done')
  }
  const user = await open(issueHref(own[0]?.id ?? ''), own[0]?.title ?? '')
  await user.selectOptions(screen.getByLabelText('Status'), 'Done')
  await screen.findByText(
    / is done, the last issue of “Sign in with a passkey”\. Do customers have it\?$/u,
  )
  expect(screen.getByText('Open project', { selector: '.toast a' }).getAttribute('href')).toBe(
    projectHref(project.id),
  )
})

it('goes to the field that a message asks about', async () => {
  const user = await open('#board', 'Core team board')
  const { issues } = await services.tracker.load()
  const issue = issues.find(({ title }) => title === 'Update the help page')
  const drop = (column: string): void => {
    fireEvent.drop(nameOfColumn(column), {
      dataTransfer: { getData: () => issue?.id },
    })
  }
  drop('In progress')
  await user.click(await screen.findByRole('link', { name: 'Say who', hidden: true }))
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Assignee'))
  })
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  drop('Blocked')
  await user.click(await screen.findByRole('link', { name: 'Say why', hidden: true }))
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByLabelText('Add a comment'))
  })
})

it('says that a description is not saved yet, and keeps it, when someone goes back', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Suggest a spelling' }))
  await user.click(await screen.findByRole('button', { name: 'Add a description' }))
  await write('Description', 'Like a search engine')
  globalThis.history.back()
  await screen.findByText('Your description of “Suggest a spelling” is not saved yet.')
  await user.click(screen.getByRole('link', { name: 'Open issue' }))
  await user.click(await screen.findByRole('button', { name: 'Save' }))
  await screen.findByText(/^Changed the description of /u)
  const { issues } = await services.tracker.load()
  expect(issues.find(({ title }) => title === 'Suggest a spelling')?.description).toBe(
    'Like a search engine',
  )
})

it('gives an issue to the person who came looking for one', async () => {
  const user = await open('#board-core--person-0', 'Core team board')
  await user.click(screen.getByRole('link', { name: 'See issues without an assignee' }))
  await screen.findByText(/^An issue you move out of To do here goes to/u)
  expect(
    screen.getByRole('link', { name: 'Previous person: Priya Nair' }).getAttribute('href'),
  ).toBe('#board-core--person-0')
  const issue = async (): Promise<Issue | undefined> =>
    (await services.tracker.load()).issues.find(({ title }) => title === 'Update the help page')
  const { id } = (await issue()) ?? {}
  fireEvent.drop(nameOfColumn('In progress'), {
    dataTransfer: { getData: () => id },
  })
  await screen.findByText('Moved “Update the help page” to In progress, for Priya Nair.')
  expect((await issue())?.assigneeId).toBe('person-0')
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(async () => {
    expect((await issue())?.assigneeId).toBeNull()
  })
  // The same from the issue, because a finger cannot drag.
  await user.click(screen.getByRole('button', { name: 'Update the help page' }))
  await user.selectOptions(await screen.findByLabelText('Status'), 'In progress')
  await waitFor(async () => {
    expect((await issue())?.assigneeId).toBe('person-0')
  })
})

it('leaves an issue where it is when the person who takes it has no access', async () => {
  vi.spyOn(console, 'error').mockReturnValue()
  await open('#board-core--nobody------person-0', 'Core team board')
  const issue = async (): Promise<Issue | undefined> =>
    (await services.tracker.load()).issues.find(({ title }) => title === 'Update the help page')
  const { id } = (await issue()) ?? {}
  services.tracker.updateIssue = async () => {
    throw new Refusal('Priya Nair has no access.')
  }
  fireEvent.drop(nameOfColumn('In progress'), {
    dataTransfer: { getData: () => id },
  })
  await screen.findByText('Priya Nair has no access.')
  expect((await issue())?.statusChanges).toStrictEqual([])
})

it('leaves started work without an owner when it only moves on', async () => {
  const { issues } = await services.tracker.load()
  const issue = issues.find(({ title }) => title === 'Update the help page')
  if (!issue) {
    throw new Error('No issue')
  }
  await services.tracker.moveIssue(issue.id, 'in-progress')
  await open('#board-core--nobody------person-0', 'Core team board')
  fireEvent.drop(nameOfColumn('In review'), {
    dataTransfer: { getData: () => issue.id },
  })
  await screen.findByText('Moved “Update the help page” to In review.')
  const after = (await services.tracker.load()).issues.find(({ id }) => id === issue.id)
  expect(after?.assigneeId).toBeNull()
})

it('leads to a new issue, and closes the message', async () => {
  const user = await open('#board-core', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  const form = within(screen.getByRole('dialog'))
  const title = 'A name that is so long that nobody would want to read it twice in a message'
  await user.type(form.getByLabelText('Title'), title)
  await user.selectOptions(form.getByLabelText('Started project'), 'Security audit export')
  await user.click(form.getByRole('button', { name: 'Add issue' }))
  await screen.findByText(/^Added “A name that is so long that nobody would want to…”\./u)
  await user.click(screen.getByRole('link', { name: 'Open issue' }))
  await screen.findByRole('dialog', { name: title })
  expect(screen.queryByText(/^Added “/u)).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Add a description' }))
  await write('Description', 'Two\nlines')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText(/^Changed the description of /u)
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await user.click(await screen.findByRole('button', { name: 'Add a description' }))
  await write('Description', 'Again')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText(/^Changed the description of /u)
  await user.click(screen.getByRole('button', { name: 'Close this message' }))
  expect(screen.queryByText(/^Changed the description of /u)).toBeNull()
})

it('comes back to the board of the person who looked for work', async () => {
  const user = await open('#board-core--person-0', 'Core team board')
  await user.click(screen.getByRole('link', { name: 'See issues without an assignee' }))
  await screen.findByText(/^An issue you move out of To do here goes to/u)
  await user.click(screen.getByRole('link', { name: 'Team' }))
  await user.click(screen.getByRole('link', { name: 'Board' }))
  await waitFor(() => {
    expect(globalThis.location.hash).toBe('#board-core--person-0')
  })
})

it('makes web addresses in comments links', async () => {
  const { issues } = await services.tracker.load()
  const id = issues[0]?.id ?? ''
  await services.tracker.addComment(id, 'See (https://example.com/a?b=1), then http://example.org.')
  await open(issueHref(id), issues[0]?.title ?? '')
  const link = await screen.findByRole('link', { name: 'https://example.com/a?b=1' })
  expect(link.getAttribute('href')).toBe('https://example.com/a?b=1')
  screen.getByRole('link', { name: 'http://example.org' })
})

it('goes to the top of a column that someone swipes to, only on a phone', async () => {
  onNarrowScreen()
  await open('#board', 'Core team board')
  const scrollBy = vi.spyOn(globalThis, 'scrollBy').mockImplementation(() => undefined)
  const lanes = document.querySelector<HTMLElement>('.lanes')
  const links = document.querySelector<HTMLElement>('.lane-links')
  if (!lanes || !links) {
    throw new Error('No columns')
  }
  lanes.querySelectorAll('section').forEach((lane, index) => {
    Object.defineProperties(lane, {
      offsetLeft: { value: index * 300 },
      offsetWidth: { value: 300 },
    })
  })
  vi.spyOn(lanes, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -400))
  const swipeTo = async (left: number): Promise<void> => {
    lanes.scrollLeft = left
    fireEvent.scroll(lanes)
    await pause(200)
  }
  await swipeTo(450)
  expect(scrollBy).not.toHaveBeenCalled()
  Object.defineProperty(links, 'offsetHeight', { value: 50 })
  await swipeTo(750)
  expect(scrollBy).toHaveBeenCalledWith({ top: -400 })
  expect(links.querySelector('[aria-current]')?.textContent).toMatch(/^Blocked/u)
  scrollBy.mockRestore()
})

it('says that an undo worked, for a short while', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
  await user.selectOptions(await screen.findByLabelText('Status'), 'Blocked')
  await screen.findByText('Moved “Copy existing files” to Blocked.')
  await user.click(screen.getByRole('button', { name: 'Undo', hidden: true }))
  await screen.findByText('Undone.')
  expect(screen.queryByRole('button', { name: 'Undo', hidden: true })).toBeNull()
  await act(async () => vi.advanceTimersByTimeAsync(7000))
  expect(screen.queryByText('Undone.')).toBeNull()
})

it('takes a message away after a while, also when someone opens issues meanwhile', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
  const status = await screen.findByLabelText('Status')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const wait = async (ms: number): Promise<void> => {
    await act(async () => vi.advanceTimersByTimeAsync(ms))
  }
  fireEvent.change(status, { target: { value: 'blocked' } })
  await wait(0)
  await wait(12_000)
  screen.getByText('Moved “Copy existing files” to Blocked.')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  // The address changes in real time.
  await pause(50)
  expect(screen.queryByRole('dialog')).toBeNull()
  screen.getByText('Moved “Copy existing files” to Blocked.')
  await wait(9000)
  expect(screen.queryByText('Moved “Copy existing files” to Blocked.')).toBeNull()
})

it('says that a comment is not sent yet when its issue closes', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
  await write('Add a comment', 'Waiting for access')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await screen.findByText('Your comment on “Copy existing files” is not sent yet.')
  await user.click(screen.getByRole('link', { name: 'Open issue' }))
  expect((await screen.findByLabelText('Add a comment')).textContent).toBe('Waiting for access')
  await user.click(screen.getByRole('button', { name: 'Comment' }))
  await screen.findByText('Waiting for access', { selector: 'p' })
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  expect(screen.queryByText(/is not sent yet/u)).toBeNull()
})

it('says when the person on the board is on support or away', async () => {
  const { periods } = await services.planStore.load()
  const { turns = [] } = periods.find(({ id }) => id === 'core-7') ?? {}
  const turn = turns.find(({ from, to }) => from <= TODAY && to >= TODAY)
  const personId = turn?.personIds[0] ?? ''
  await open(`#board-core--${personId}`, 'Core team board')
  screen.getByText(`On support until ${formatDay(turn?.to ?? '', TODAY)}.`)
  cleanup()
  await open(`#board-core--${personId}--nobody`, 'Core team board')
  screen.getByText(
    new RegExp(String.raw`^[A-Z].+ is on support until ${formatDay(turn?.to ?? '', TODAY)}\.$`),
  )
  cleanup()
  // Their next turn follows right after this one.
  const next = { from: addDays(turn?.to ?? '', 1), to: addDays(turn?.to ?? '', 14) }
  await services.planStore.saveTurn('core-7', { ...next, personIds: [personId] })
  await open(`#board-core--${personId}`, 'Core team board')
  screen.getByText(`On support until ${formatDay(next.to, TODAY)}.`)
  cleanup()
  await services.planStore.saveMember('core', personId, {
    timeOff: [{ from: TODAY, to: addDays(TODAY, 3) }],
  })
  await open(`#board-core--${personId}`, 'Core team board')
  screen.getByText(`Off until ${formatDay(addDays(TODAY, 3), TODAY)}.`)
})

it('saves a description again after the first try failed', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
  await user.click(await screen.findByRole('button', { name: 'Add a description' }))
  vi.spyOn(services.tracker, 'updateIssue').mockRejectedValueOnce(new Error('Offline'))
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await write('Description', 'From the old bucket')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('That change could not be saved. Try again.')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText(/^Changed the description of /u)
})

it('says that a change is saved when only reading the plan again fails', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
  await user.click(await screen.findByRole('button', { name: 'Add a description' }))
  vi.spyOn(services.tracker, 'load').mockRejectedValueOnce(new Error('Offline'))
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await write('Description', 'From the old bucket')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Saved, but the latest plan could not be loaded. Reload the page.')
})

it('shows a person what they have in projects that start later, after the rest', async () => {
  const { project, issues } = await projectCalled('Sign in with a passkey')
  await services.tracker.updateIssue(issues[0]?.id ?? '', { assigneeId: 'person-4' })
  await open('#board-core--person-4', 'Core team board')
  const cards = cardsIn('To do')
  within(cards.at(-1) ?? document.body).getByText(issues[0]?.title ?? '')
  within(screen.getByRole('region', { name: project.title })).getByText(
    new RegExp(`, starts ${formatDay(project.startOn ?? '', TODAY)}$`),
  )
  cleanup()
  await open('#board', 'Core team board')
  expect(screen.queryByText(issues[0]?.title ?? '')).toBeNull()
})

it('does not say that a comment is not sent while it is being sent, and keeps one that failed', async () => {
  const user = await open('#board', 'Core team board')
  const send = async (text: string): Promise<void> => {
    await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
    await write('Add a comment', text)
    await user.click(screen.getByRole('button', { name: 'Comment' }))
    await user.click(screen.getByRole('button', { name: 'Close' }))
  }
  const { answer, finish } = slowAnswer()
  const add = vi.spyOn(services.tracker, 'addComment')
  add.mockReturnValueOnce(answer)
  await send('First')
  finish()
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  expect(screen.queryByText(/is not sent yet/u)).toBeNull()

  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  add.mockRejectedValueOnce(new Error('Offline'))
  await send('Second')
  await screen.findByText(/^Your comment on .* is not sent yet\.$/u)
  await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
  expect((await screen.findByLabelText('Add a comment')).textContent).toBe('Second')
})

it('does not take a card back into the column it comes from', async () => {
  await open('#board', 'Core team board')
  const card = screen.getByRole('button', { name: 'Copy existing files' }).closest('li')
  const own = card?.closest<HTMLElement>('.cell')
  if (!card || !own) {
    throw new Error('No card')
  }
  const other = cellOf('Done', 'File uploads on the new storage')
  const dataTransfer = { setData: vi.fn(), getData: () => '' }
  fireEvent.dragStart(card, { dataTransfer })
  // An event that is not prevented means that nothing can be dropped there.
  expect(fireEvent.dragOver(own, { dataTransfer })).toBe(true)
  expect(own.dataset.target).toBeUndefined()
  expect(fireEvent.dragOver(other, { dataTransfer })).toBe(false)
  expect(other.dataset.target).toBe('true')
})

it('opens on a phone on what is blocked in a project, and on what a person is doing', async () => {
  onNarrowScreen()
  // The test browser has no layout, so the columns get their place here.
  const scrollTo = vi.fn()
  vi.spyOn(HTMLElement.prototype, 'scrollTo').mockImplementation(scrollTo)
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return 16 + 100 * STATUSES.findIndex((status) => status === this.dataset.status)
  })
  const { project } = await projectCalled('Security audit export')
  await open(issuesHref(project.id), project.title)
  await waitFor(() => {
    expect(scrollTo).toHaveBeenCalledWith({ left: 100 * STATUSES.indexOf('blocked') })
  })
  cleanup()
  scrollTo.mockClear()
  await open('#board-core--person-3', 'Core team board')
  await waitFor(() => {
    expect(scrollTo).toHaveBeenCalledWith({ left: 100 * STATUSES.indexOf('in-progress') })
  })
})

it('puts the issues of an earlier period first, whatever their number there', async () => {
  const before = (await projectCalled('Search that forgives typos')).project
  const later = (await projectCalled('Security audit export')).project
  await services.planStore.updatePlan(later.id, { periodId: 'core-8', rank: 0 })
  await open('#board', 'Core team board')
  const projects = screen.getAllByRole('region').map((row) => row.getAttribute('aria-label') ?? '')
  expect(projects.indexOf(before.title)).toBeLessThan(projects.indexOf(later.title))
  expect(projects.indexOf(before.title)).toBeGreaterThan(-1)
})

it('groups the issues by project, until someone turns that off in their browser', async () => {
  const { project, issues } = await projectCalled('Security audit export')
  const user = await open('#board', 'Core team board')
  expect(checkbox('Group by project').checked).toBe(true)
  const row = screen.getByRole('button', { name: 'Issues of Security audit export' })
  within(screen.getByRole('region', { name: project.title })).getByText(
    `3 of ${issues.length} done`,
  )
  expect(cellOf('Blocked', project.title).textContent).toContain('Blocked for 5 days')

  await user.click(row)
  expect(row.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByText('Blocked for 5 days')).toBeNull()
  screen.getByText('5 issues hidden, 1 blocked')
  cleanup()
  // Nothing hides from the person who has it.
  await open('#board-core--person-1', 'Core team board')
  screen.getByText('Blocked for 5 days')
  cleanup()
  await open('#board', 'Core team board')
  expect(screen.queryByText('Blocked for 5 days')).toBeNull()

  await user.click(checkbox('Group by project'))
  expect(screen.queryByRole('button', { name: 'Issues of Security audit export' })).toBeNull()
  // The card says it now.
  within(screen.getByRole('region', { name: 'Blocked' })).getByText('Security audit export')
  cleanup()
  await open('#board', 'Core team board')
  expect(checkbox('Group by project').checked).toBe(false)
})

it('says how a project goes on its own board, and only the news of a person on theirs', async () => {
  const { project, issues } = await projectCalled('Team invitations without support')
  const free = issues.find(({ title }) => title === 'Update the help page')
  await services.tracker.moveIssue(free?.id ?? '', 'blocked')
  await open(issuesHref(project.id), project.title)
  screen.getByText(`6 of ${issues.length} done`)
  cleanup()
  await open('#board', 'Core team board')
  screen.getByRole('link', { name: '1 issue blocked' })
  cleanup()
  await open('#board-core--person-0', 'Core team board')
  screen.getByRole('link', { name: project.title })
  expect(screen.queryByText('1 issue blocked')).toBeNull()
})

it('hides the whole column of finished issues', async () => {
  const { issues } = await projectCalled('Search that forgives typos')
  for (const { id } of issues) {
    await services.tracker.moveIssue(id, 'done')
  }
  const user = await open('#board', 'Core team board')
  expect(cardsIn('Done')).not.toStrictEqual([])
  // Everything in it is finished, so its row goes too.
  screen.getByRole('region', { name: 'Search that forgives typos' })
  await user.click(checkbox('Hide done'))
  expect(screen.queryByRole('region', { name: 'Search that forgives typos' })).toBeNull()
  expect(screen.queryByRole('heading', { name: /^Done/u })).toBeNull()
  expect(screen.queryByRole('group', { name: 'Done' })).toBeNull()
  await user.click(checkbox('Group by project'))
  expect(screen.queryByRole('region', { name: 'Done' })).toBeNull()
  await user.click(checkbox('Hide done'))
  within(screen.getByRole('region', { name: 'Done' })).getAllByRole('listitem')
})

it('keeps a card in the row of its project', async () => {
  await open('#board', 'Core team board')
  const card = screen.getByRole('button', { name: 'Copy existing files' }).closest('li')
  if (!card) {
    throw new Error('No card')
  }
  const there = cellOf('Done', 'File uploads on the new storage')
  const elsewhere = cellOf('Done', 'Security audit export')
  const dataTransfer = { setData: vi.fn(), getData: () => '' }
  fireEvent.dragStart(card, { dataTransfer })
  // An event that is not prevented means that nothing can be dropped there.
  expect(fireEvent.dragOver(elsewhere, { dataTransfer })).toBe(true)
  expect(fireEvent.dragOver(there, { dataTransfer })).toBe(false)
  expect(there.dataset.target).toBe('true')
  expect(fireEvent.dragOver(nameOfColumn('Done'), { dataTransfer })).toBe(false)
})

it('shows only the first issues to do of a project, and the rest on request', async () => {
  const { project, issues } = await projectCalled('Security audit export')
  for (const title of ['One', 'Two', 'Three', 'Four', 'Last one']) {
    await services.tracker.createIssue(project.id, { title, assigneeId: null, sourceId: 'web-app' })
  }
  const all = issues.filter(({ statusChanges }) => statusChanges.length === 0).length + 5
  const user = await open('#board', 'Core team board')
  expect(screen.queryByRole('button', { name: 'Last one' })).toBeNull()
  const cell = within(cellOf('To do', project.title))
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined)
  await user.click(cell.getByRole('button', { name: `Show ${all - 5} more` }))
  screen.getByRole('button', { name: 'Last one' })
  // The next issues come where the button was, and the keyboard goes on from there. Only a list
  // that closes takes the reader away.
  await waitFor(() => {
    expect(document.activeElement?.closest('li')).toBe(cell.getAllByRole('listitem')[5])
  })
  expect(scroll).not.toHaveBeenCalled()
  await user.click(cell.getByRole('button', { name: 'Show fewer' }))
  await waitFor(() => {
    expect(scroll).toHaveBeenCalled()
  })
  expect(screen.queryByRole('button', { name: 'Last one' })).toBeNull()
  await user.click(checkbox('Group by project'))
  screen.getByRole('button', { name: 'Last one' })
})

it('works in a browser that keeps nothing', async () => {
  const refuse = (): never => {
    throw new Error('Not allowed')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse)
  const user = await open('#board', 'Core team board')
  await user.click(checkbox('Hide done'))
  expect(checkbox('Hide done').checked).toBe(true)
})

it('keeps the focus near an issue that goes out of sight when it is done', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(checkbox('Hide done'))
  await user.click(screen.getByRole('button', { name: 'Copy existing files' }))
  await user.selectOptions(await screen.findByLabelText('Status'), 'Done')
  await screen.findByText('Moved “Copy existing files” to Done.')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await waitFor(() => {
    expect(document.activeElement?.textContent).toBe('File uploads on the new storage')
  })
})

it('shows a new issue, also in a folded row with many of them', async () => {
  const { project } = await projectCalled('File uploads on the new storage')
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: `Issues of ${project.title}` }))
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  const form = within(screen.getByRole('dialog'))
  await user.type(form.getByLabelText('Title'), 'Something new')
  await user.selectOptions(form.getByLabelText('Started project'), project.title)
  await user.click(form.getByRole('button', { name: 'Add issue' }))
  await waitFor(() => {
    expect(cellOf('To do', project.title).textContent).toContain('Something new')
  })
})

it('shows several people, and several projects, and keeps both in the link', async () => {
  const replace = vi.spyOn(globalThis.location, 'replace')
  const user = await open('#board', 'Core team board')
  await user.click(listOf('Person'))
  await user.click(checkbox('Wei Chen'))
  await user.click(checkbox('Ana Souza'))
  await waitFor(() => {
    expect(globalThis.location.hash).toBe('#board-core--person-2--person-4')
  })
  screen.getByRole('button', { name: 'Person Ana Souza +1' })
  // The whole choice is one step for Back.
  expect(replace.mock.calls).toStrictEqual([['#board-core--person-2--person-4']])
  // Between several people, there is no next one.
  expect(screen.queryByRole('link', { name: /^(Next|Previous) person/u })).toBeNull()
  for (const card of cardsIn('In progress')) {
    within(card).getByText(/^(Wei Chen|Ana Souza)$/u)
  }
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(listOf('Person'))
  expect(screen.queryByRole('checkbox', { name: 'Everyone' })).toBeNull()

  const [audit, search] = [
    await projectCalled('Security audit export'),
    await projectCalled('Search that forgives typos'),
  ]
  await user.keyboard('{Tab}')
  await user.click(listOf('Project'))
  await user.click(checkbox(audit.project.title))
  await screen.findByRole('heading', { level: 1, name: audit.project.title })
  await user.click(checkbox(search.project.title))
  await screen.findByRole('heading', { level: 1, name: 'Core team board' })
  expect(screen.getAllByRole('region').map((row) => row.getAttribute('aria-label'))).toStrictEqual([
    audit.project.title,
    search.project.title,
  ])
  await user.click(checkbox('Any project'))
  await waitFor(() => {
    expect(globalThis.location.hash).toBe('#board-core--person-2--person-4')
  })
  await user.click(document.body)
  expect(screen.queryByRole('checkbox', { name: 'Any project' })).toBeNull()
})

it('has a list that works with the keys', async () => {
  const user = await open('#board', 'Core team board')
  listOf('Person').focus()
  await user.keyboard('{ArrowDown}')
  await waitFor(() => {
    expect(document.activeElement).toBe(checkbox('Everyone'))
  })
  await user.keyboard('{ArrowDown}')
  await waitFor(() => {
    expect(document.activeElement).not.toBe(checkbox('Everyone'))
  })
  await user.keyboard(' ')
  await waitFor(() => {
    expect(globalThis.location.hash).toMatch(/^#board-core--person-\d+$/u)
  })
})

it('names the projects inside each column on a narrow screen', async () => {
  onNarrowScreen()
  await open('#board', 'Core team board')
  within(screen.getByRole('region', { name: 'Blocked' })).getByRole('heading', {
    name: 'Security audit export',
  })
})

it('moves a card at once, also in a slow tracker, and back when that fails', async () => {
  const user = await open('#board', 'Core team board')
  const { answer, finish } = slowAnswer()
  const move = vi.spyOn(services.tracker, 'moveIssue').mockImplementationOnce(async () => {
    await answer
    throw new Error('Refused')
  })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const isIn = (column: string): boolean =>
    cardsIn(column).some((card) => within(card).queryByText('Schedule a weekly export') !== null)
  await user.click(screen.getByRole('button', { name: 'Schedule a weekly export' }))
  await user.selectOptions(screen.getByLabelText('Status'), 'In review')
  await waitFor(() => {
    expect(isIn('In review')).toBe(true)
  })
  expect(move).toHaveBeenCalledOnce()
  finish()
  await screen.findByText('That change could not be saved. Try again.')
  await waitFor(() => {
    expect(isIn('In progress')).toBe(true)
  })
})

it('shows what someone else changed, for a person who comes back', async () => {
  await open('#board', 'Core team board')
  const { issues } = await projectCalled('Security audit export')
  const issue = issues.find(({ title }) => title === 'Schedule a weekly export')
  await services.tracker.updateIssue(issue?.id ?? '', { title: 'Schedule a daily export' })
  expect(screen.queryByText('Schedule a daily export')).toBeNull()
  document.dispatchEvent(new Event('visibilitychange'))
  await screen.findByText('Schedule a daily export')
})

it('says which projects a person has no issues in', async () => {
  const [one, other] = [
    await projectCalled('Team invitations without support'),
    await projectCalled('Search that forgives typos'),
  ]
  const { people } = await services.tracker.load()
  const marc = people.find(({ name }) => name === 'Marc Tremblay')?.id ?? ''
  const projectIds = [one.project.id, other.project.id]
  await open(boardHref('core', { who: [marc], projectIds }), 'Core team board')
  screen.getByText(/^Marc Tremblay has no open or recently finished issues in these projects\./u)
})

it('says when a new issue is not on the board of some people', async () => {
  const user = await open('#board-core--person-2--person-4', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  const form = within(screen.getByRole('dialog'))
  await user.type(form.getByLabelText('Title'), 'Something new')
  await user.selectOptions(form.getByLabelText('Started project'), 'Security audit export')
  await user.click(form.getByRole('button', { name: 'Add issue' }))
  await screen.findByText(/^Added “Something new”\. This board does not show it/u)
})

it('keeps each card where it was put, while the one before is saved', async () => {
  const user = await open('#board', 'Core team board')
  const isInReview = (title: string): boolean =>
    cardsIn('In review').some((card) => within(card).queryByText(title) !== null)
  const [first, second] = ['Schedule a weekly export', 'Compare both copies every night']
  const load = services.tracker.load
  const { answer, finish } = slowAnswer()
  /** What the tracker knew right after the first change. It arrives after the second one. */
  const late = vi.spyOn(services.tracker, 'load').mockImplementationOnce(async () => {
    const before = await load()
    await answer
    return before
  })
  const move = async (title: string): Promise<void> => {
    await user.click(screen.getByRole('button', { name: title }))
    await user.selectOptions(screen.getByLabelText('Status'), 'In review')
    await user.click(screen.getByRole('button', { name: 'Close' }))
  }
  await move(first)
  await waitFor(() => {
    expect(late).toHaveBeenCalledOnce()
  })
  const next = slowAnswer()
  const save = vi
    .spyOn(services.tracker, 'moveIssue')
    .mockImplementationOnce(async () => next.answer)
  await move(second)
  finish()
  await waitFor(() => {
    expect(save).toHaveBeenCalledOnce()
  })
  expect(isInReview(first)).toBe(true)
  expect(isInReview(second)).toBe(true)
  next.finish()
})

it('undoes the last move, also while it is still being saved', async () => {
  const user = await open('#board', 'Core team board')
  const move = async (title: string, to: string): Promise<void> => {
    await user.click(screen.getByRole('button', { name: title }))
    await user.selectOptions(screen.getByLabelText('Status'), to)
    await user.click(screen.getByRole('button', { name: 'Close' }))
  }
  await move('Schedule a weekly export', 'In review')
  await screen.findByText(/^Moved “Schedule a weekly export”/u)
  const { answer, finish } = slowAnswer()
  const save = services.tracker.moveIssue
  vi.spyOn(services.tracker, 'moveIssue').mockImplementationOnce(async (key, to) => {
    await answer
    await save(key, to)
  })
  await move('Compare both copies every night', 'Blocked')
  screen.getByText(/^Moved “Compare both copies every night” to Blocked/u)
  await user.keyboard('{Control>}z{/Control}')
  finish()
  await screen.findByText('Undone.')
  const statusOf = async (title: string): Promise<Status | undefined> => {
    const { issues } = await services.tracker.load()
    const issue = issues.find((one) => one.title === title)
    return issue && currentStatus(issue)
  }
  expect(await statusOf('Schedule a weekly export')).toBe('in-review')
  expect(await statusOf('Compare both copies every night')).toBe('in-progress')
})

it('keeps the undo of a move when an earlier change is saved after it', async () => {
  const user = await open('#board', 'Core team board')
  const { answer, finish } = slowAnswer()
  const update = vi
    .spyOn(services.tracker, 'updateIssue')
    .mockImplementationOnce(async () => answer)
  await user.click(screen.getByRole('button', { name: 'Schedule a weekly export' }))
  await user.type(screen.getByLabelText('Title'), ' again{Tab}')
  await waitFor(() => {
    expect(update).toHaveBeenCalledOnce()
  })
  await user.selectOptions(screen.getByLabelText('Status'), 'In review')
  const load = vi.spyOn(services.tracker, 'load')
  finish()
  await waitFor(() => {
    expect(load).toHaveBeenCalled()
  })
  screen.getByText(/^Moved “Schedule a weekly export” to In review/u)
})

it('looks every minute for what someone else changed', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  await open('#board', 'Core team board')
  const { issues } = await projectCalled('Security audit export')
  const issue = issues.find(({ title }) => title === 'Schedule a weekly export')
  await services.tracker.updateIssue(issue?.id ?? '', { title: 'Schedule a daily export' })
  await act(async () => vi.advanceTimersByTimeAsync(50_000))
  expect(screen.queryByText('Schedule a daily export')).toBeNull()
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  await act(async () => vi.advanceTimersByTimeAsync(20_000))
  expect(screen.queryByText('Schedule a daily export')).toBeNull()
  visibility.mockRestore()
  await act(async () => vi.advanceTimersByTimeAsync(40_000))
  await act(async () => vi.advanceTimersByTimeAsync(20_000))
  screen.getByText('Schedule a daily export')
})

it('says why an issue to do leaves the board', async () => {
  const { project } = await projectCalled('Search that forgives typos')
  await services.tracker.updateProject(project.id, { startOn: null })
  const user = await open('#board', 'Core team board')
  const row = screen.getByRole('region', { name: project.title })
  within(row).getByText(/done, not started yet$/u)
  const [card = row] = within(row).getAllByRole('listitem')
  await user.click(within(card).getByRole('button'))
  await user.selectOptions(screen.getByLabelText('Status'), 'To do')
  await screen.findByText(/Its project has not started, so the team board leaves it out\.$/u)
})

it('keeps a card where someone moves it while it looks for changes', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  await open('#board', 'Core team board')
  const { answer, finish } = slowAnswer()
  const old = await services.tracker.load()
  const load = vi.spyOn(services.tracker, 'load').mockImplementationOnce(async () => {
    await answer
    return old
  })
  await act(async () => vi.advanceTimersByTimeAsync(61_000))
  expect(load).toHaveBeenCalledOnce()
  const move = vi.spyOn(services.tracker, 'moveIssue').mockReturnValue(slowAnswer().answer)
  fireEvent.click(screen.getByRole('button', { name: 'Schedule a weekly export' }))
  fireEvent.change(await screen.findByLabelText('Status'), { target: { value: 'in-review' } })
  finish()
  await waitFor(() => {
    expect(move).toHaveBeenCalledOnce()
  })
  expect(screen.getByLabelText<HTMLSelectElement>('Status').value).toBe('in-review')
})

it('takes a card back when the tracker cannot be reached, and asks before the tab closes', async () => {
  const user = await open('#board', 'Core team board')
  const { answer, finish } = slowAnswer()
  const refuse = async (): Promise<never> => {
    throw new Error('Offline')
  }
  vi.spyOn(services.tracker, 'moveIssue').mockImplementationOnce(async () => {
    await answer
    await refuse()
  })
  vi.spyOn(services.tracker, 'load').mockImplementation(refuse)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const canClose = (): boolean =>
    globalThis.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  expect(canClose()).toBe(true)
  await user.click(screen.getByRole('button', { name: 'Schedule a weekly export' }))
  const status = screen.getByLabelText<HTMLSelectElement>('Status')
  await user.selectOptions(status, 'In review')
  expect(status.value).toBe('in-review')
  expect(canClose()).toBe(false)
  finish()
  await screen.findByText('That change could not be saved. Try again.')
  expect(status.value).toBe('in-progress')
  expect(canClose()).toBe(true)
})

it('has a row with everything to do for a project that someone chose before it starts', async () => {
  const [audit, later] = [
    await projectCalled('Security audit export'),
    await projectCalled('Sign in with a passkey'),
  ]
  const empty = await services.tracker.createProject('web-app', {
    title: 'Only an idea',
    ownerId: null,
    startOn: null,
    dueOn: null,
    finishedOn: null,
  })
  const projectIds = [audit.project.id, later.project.id, empty.id]
  await open(boardHref('core', { projectIds }), 'Core team board')
  const row = screen.getByRole('region', { name: later.project.title })
  expect(within(row).getAllByRole('listitem')).toHaveLength(later.issues.length)
  screen.getByRole('region', { name: empty.title })
})

it('keeps every choice of someone who taps faster than the link changes', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(listOf('Person'))
  for (const name of ['Marc Tremblay', 'Tom Becker', 'Wei Chen']) {
    fireEvent.click(checkbox(name))
  }
  fireEvent.click(checkbox('Marc Tremblay'))
  await waitFor(() => {
    expect(globalThis.location.hash).toBe('#board-core--person-3--person-4')
  })
  screen.getByRole('button', { name: 'Person Tom Becker +1' })
  // What the link says next counts again.
  globalThis.location.hash = '#board'
  await screen.findByRole('button', { name: 'Person Everyone' })
})

it('keeps saying that a move failed when a change after it is saved', async () => {
  const user = await open('#board', 'Core team board')
  const { answer, finish } = slowAnswer()
  vi.spyOn(services.tracker, 'moveIssue').mockImplementationOnce(async () => {
    await answer
    throw new Error('Refused')
  })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await user.click(screen.getByRole('button', { name: 'Schedule a weekly export' }))
  await user.selectOptions(screen.getByLabelText('Status'), 'In review')
  await user.type(screen.getByLabelText('Title'), ' again{Tab}')
  finish()
  await screen.findByRole('dialog', { name: 'Schedule a weekly export again' })
  screen.getByText('That change could not be saved. Try again.')
})

it('shows at once who takes an issue that nobody had', async () => {
  const user = await open('#board-core--person-0', 'Core team board')
  await user.click(screen.getByRole('link', { name: 'See issues without an assignee' }))
  await screen.findByText(/^An issue you move out of To do here goes to/u)
  const move = vi
    .spyOn(services.tracker, 'moveIssue')
    .mockImplementation(async () => slowAnswer().answer)
  await user.click(screen.getByRole('button', { name: 'Update the help page' }))
  const assignee = screen.getByLabelText<HTMLSelectElement>('Assignee')
  expect(assignee.value).toBe('')
  await user.selectOptions(screen.getByLabelText('Status'), 'In progress')
  expect(move).toHaveBeenCalledOnce()
  expect(assignee.selectedOptions[0]?.textContent).toBe('Priya Nair')
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  expect(assignee.value).toBe('')
})

it('keeps a saved move when the tracker could not be read after it', async () => {
  const user = await open('#board', 'Core team board')
  vi.spyOn(services.tracker, 'load').mockRejectedValueOnce(new Error('Offline'))
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  await user.click(screen.getByRole('button', { name: 'Schedule a weekly export' }))
  const status = screen.getByLabelText<HTMLSelectElement>('Status')
  await user.selectOptions(status, 'In review')
  await screen.findByText(/^Saved, but /u)
  // This says that the comment is not sent, and changes nothing in the tracker.
  await write('Add a comment', 'Not yet')
  await user.click(screen.getByRole('button', { name: 'Close' }))
  await screen.findByText(/is not sent yet/u)
  expect(
    cardsIn('In review').some((card) => within(card).queryByText('Schedule a weekly export')),
  ).toBe(true)
})

it('has a row for support on top, with who is on it, and not for a team without one', async () => {
  const user = await open('#board', 'Core team board')
  const [first] = screen.getAllByRole('heading', { level: 3 })
  expect(first?.textContent).toBe('Support')
  screen.getByText(/^Priya Nair is on support until /u)
  within(cellOf('In progress', 'Support')).getByText('Reset link expires too early')
  // Someone's board only has their own, and a board of one project has none.
  await user.click(listOf('Person'))
  await user.click(checkbox('Wei Chen'))
  await waitFor(() => {
    expect(screen.queryByRole('heading', { level: 3, name: 'Support' })).toBeNull()
  })
  cleanup()
  const [core] = (await services.planStore.load()).teams
  if (!core) {
    throw new Error('No team')
  }
  await services.planStore.updateTeam(core.id, { supportPeople: 0 })
  await open('#board', 'Core team board')
  expect(screen.queryByText('Customer cannot open an export from last year')).toBeNull()
  expect(screen.queryByText(/is on support until/u)).toBeNull()
  // What one of them already has stays in sight.
  within(cellOf('In progress', 'Support')).getByText('Reset link expires too early')
})

it('says until when someone is on support, also over two turns', async () => {
  const { periods } = await services.planStore.load()
  const period = periods.find(({ turns }) => turns.some((turn) => isWithin(TODAY, turn)))
  const turn = period?.turns.find((one) => isWithin(TODAY, one))
  if (!period || !turn) {
    throw new Error('No turn')
  }
  const next = { from: addDays(turn.to, 1), to: addDays(turn.to, 14) }
  await services.planStore.saveTurn(period.id, { ...next, personIds: turn.personIds })
  await open('#board', 'Core team board')
  screen.getByText(`Priya Nair is on support until ${formatDay(next.to, TODAY)}`)
})

it('offers support only to a team with a rotation, and for an issue in a source', async () => {
  const { issues } = await projectCalled('Security audit export')
  const [issue] = issues
  const [core] = (await services.planStore.load()).teams
  if (!core || !issue) {
    throw new Error('No team or no issue')
  }
  const choices = async (): Promise<(string | null)[]> => {
    await open(issueHref(issue.id), issue.title)
    const options = within(screen.getByLabelText('Project')).getAllByRole('option')
    cleanup()
    return options.map(({ textContent }) => textContent)
  }
  expect(await choices()).toContain('None (support)')
  const { sourceIdOf } = services.sources
  services.sources.sourceIdOf = (id) => (id === issue.id ? 'elsewhere' : sourceIdOf(id))
  expect(await choices()).not.toContain('None (support)')
  services.sources.sourceIdOf = sourceIdOf
  await services.planStore.updateTeam(core.id, { supportPeople: 0 })
  expect(await choices()).not.toContain('None (support)')
})

it('adds a support issue, gives it to a project, and undoes that', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  const form = within(screen.getByRole('dialog'))
  await user.type(form.getByLabelText('Title'), 'Something new')
  await user.selectOptions(form.getByLabelText('Started project'), 'None (support)')
  await user.click(form.getByRole('button', { name: 'Add issue' }))
  await waitFor(() => {
    expect(cellOf('To do', 'Support').textContent).toContain('Something new')
  })
  await user.click(screen.getByRole('button', { name: 'Something new' }))
  const dialog = within(await screen.findByRole('dialog'))
  expect(dialog.queryByRole('link', { name: 'Open project' })).toBeNull()
  await user.selectOptions(dialog.getByLabelText('Project'), 'Security audit export')
  await screen.findByText(/^Moved “Something new” to “Security audit export”\./u)
  dialog.getByRole('link', { name: 'Open project' })
  await user.click(dialog.getByRole('button', { name: 'Close' }))
  expect(cellOf('To do', 'Support').textContent).not.toContain('Something new')
  await user.click(screen.getByRole('button', { name: 'Undo' }))
  await waitFor(() => {
    expect(cellOf('To do', 'Support').textContent).toContain('Something new')
  })
})

it('counts a finished support issue as finished in its new project', async () => {
  const { issues } = await services.tracker.load()
  const title = 'Wrong time zone in a report'
  const user = await open(issueHref(issues.find((one) => one.title === title)?.id ?? ''), title)
  await user.selectOptions(screen.getByLabelText('Project'), 'Search that forgives typos')
  const message = await screen.findByText(/^Moved “Wrong time zone in a report” to “Search/u)
  expect(message.textContent).not.toMatch(/later|after its end/u)
  const now = (await projectCalled('Search that forgives typos')).issues
  expect(now.some((one) => one.title === title)).toBe(true)
})

it('says where a support issue is when this board does not show it', async () => {
  const user = await open('#board', 'Core team board')
  await user.click(screen.getByRole('button', { name: 'Add issue' }))
  const form = within(screen.getByRole('dialog'))
  await user.type(form.getByLabelText('Title'), 'For the others')
  await user.selectOptions(form.getByLabelText('Started project'), 'None (support)')
  await user.selectOptions(form.getByLabelText('Assignee'), 'Mina Park')
  await user.click(form.getByRole('button', { name: 'Add issue' }))
  await screen.findByText('Added “For the others” for Mina Park. It is on the board of their team.')
})

it('says that an issue leaves the board with a project that has not started', async () => {
  const title = 'Reset link expires too early'
  const { issues } = await services.tracker.load()
  const user = await open(issueHref(issues.find((one) => one.title === title)?.id ?? ''), title)
  await user.selectOptions(screen.getByLabelText('Status'), 'To do')
  await user.selectOptions(screen.getByLabelText('Project'), 'Sign in with a passkey')
  await screen.findByText(/Its project has not started, so the team board leaves it out\./u)
})

it('asks about a project whose last open issue becomes support', async () => {
  const { project, issues } = await projectCalled('Search that forgives typos')
  const [last, ...others] = issues.filter(
    ({ statusChanges }) => statusChanges.at(-1)?.to !== 'done',
  )
  if (!last) {
    throw new Error('No open issue')
  }
  for (const { id } of others) {
    await services.tracker.moveIssue(id, 'done')
  }
  const user = await open(issueHref(last.id), last.title)
  await user.selectOptions(screen.getByLabelText('Project'), 'None (support)')
  await screen.findByText(
    `Moved “${last.title}” to support. It was the last open issue of “${project.title}”. Do customers have it?`,
  )
})

it('goes back to the board after someone cancels a support issue', async () => {
  const title = 'Reset link expires too early'
  const { issues } = await services.tracker.load()
  const user = await open(issueHref(issues.find((one) => one.title === title)?.id ?? ''), title)
  await user.click(screen.getByRole('button', { name: /^Cancel issue/u }))
  await screen.findByText(/^Canceled “Reset link expires too early”\. It stays in GitHub\.$/u)
  await screen.findByRole('heading', { level: 1, name: 'Core team board' })
  expect(screen.queryByRole('button', { name: title })).toBeNull()
})
