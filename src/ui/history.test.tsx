// @vitest-environment happy-dom
/** Reads what changed in the plan, and says why, the way a person does. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { addDays } from '../core/day.ts'
import { changesByDay, planOn } from '../core/history.ts'
import { changesHref, planHref, projectHref } from './route.ts'
import { open, projectCalled, services, setUp, TODAY } from './testing.tsx'

setUp()

const rowOf = (title: string): HTMLElement => {
  const row = screen.getByText(title).closest('tr')
  if (!row) {
    throw new Error(`No row for ${title}`)
  }
  return row
}
const cellsOf = (title: string): (string | null)[] =>
  within(rowOf(title))
    .getAllByRole('cell')
    .map((cell) => cell.textContent)

it('shows what changed in a period since an earlier day', async () => {
  const user = await open('#plan', 'Cycle 7')
  await user.click(screen.getByRole('link', { name: 'What changed' }))
  await screen.findByRole('heading', { level: 1, name: 'What changed' })
  expect(screen.getByRole('link', { name: 'Plan' }).getAttribute('aria-current')).not.toBeNull()
  screen.getByText(
    'Since Mar 24, 6 projects changed: 1 was added, 1 was moved out, and 1 was canceled.',
  )
  expect(cellsOf('File uploads on the new storage')).toStrictEqual([
    '4',
    expect.stringContaining('Large customers have to move one at a time.'),
    'was Mar 18 to Apr 23 now Mar 18 to Apr 30',
    'Wei Chen',
    '102 added',
  ])
  expect(rowOf('Logo of the customer on invoices').textContent).toContain('Canceled')
  expect(rowOf('Sharing outside the company').textContent).toContain('Moved to Core team, Cycle 8')
  expect(rowOf('Import from other tools').textContent).toContain('Added')
  screen.getByText('5 projects did not change')

  await user.click(screen.getByRole('link', { name: '4 weeks' }))
  await screen.findByText(/^Since Mar 3, .*1 was delivered/u)

  // The day is part of the link, and choosing one keeps the focus in its field.
  const since = screen.getByLabelText('Since', { selector: 'input' })
  const choose = (day: string): void => {
    fireEvent.change(since, { target: { value: day } })
    fireEvent.blur(since)
  }
  choose(addDays(TODAY, -31))
  await screen.findByText(/^Since Feb 28, /u)
  expect(cellsOf('Security audit export')[0]).toBe('was 2 now 1')
  // That day counts too.
  choose(addDays(TODAY, -1))
  await screen.findByText('Since Mar 30, 1 project changed.')
  choose(TODAY)
  await screen.findByText('Nothing changed in Cycle 7 since Mar 31.')
  expect(globalThis.location.hash).toBe('#changes-core-7--2026-03-31')
  expect(screen.getByLabelText('Since', { selector: 'input' })).toBe(since)
})

it.each([
  ['4 weeks', changesHref('core-7', '2026-03-03')],
  ['Cycle 7', planHref('core-7', 'priority')],
])('goes to “%s” when someone clicks that after they typed a day', async (name, href) => {
  const user = await open(changesHref('core-7'), 'What changed')
  const since = screen.getByLabelText('Since', { selector: 'input' })
  await user.click(since)
  fireEvent.keyDown(since, { key: '8' })
  fireEvent.change(since, { target: { value: addDays(TODAY, -3) } })
  await user.click(screen.getByRole('link', { name }))
  // What the field does on its own comes right after the click.
  await new Promise((resolve) => {
    setTimeout(resolve, 20)
  })
  expect(globalThis.location.hash).toBe(href)
})

it('has a place for the reason of the latest change, next to an earlier one', async () => {
  const { project } = await projectCalled('Security audit export')
  await services.tracker.updateProject(project.id, { dueOn: '2026-05-02' })
  const user = await open(changesHref('core-7', '2026-03-03'), 'What changed')
  const row = rowOf('Security audit export')
  within(row).getByText('Mar 19: The auditor asked for one more file format.')
  await user.click(
    within(row).getByRole('button', {
      name: 'Add a reason for Mar 31, “Security audit export”',
    }),
  )
  await user.type(
    screen.getByLabelText('Reason for Mar 31, “Security audit export”'),
    'Two more formats.{Enter}',
  )
  await within(row).findByText('Mar 31: Two more formats.')
  within(row).getByText('Mar 19: The auditor asked for one more file format.')
})

it('keeps what someone wrote when it cannot be saved', async () => {
  const user = await open(changesHref('core-7'), 'What changed')
  services.planStore.saveReason = async () => {
    throw new Error('The disk is full')
  }
  const row = within(rowOf('Sign in with a passkey'))
  await user.click(row.getByRole('button', { name: /^Add a reason/u }))
  await user.type(row.getByRole('textbox'), 'The team is smaller.{Enter}')
  await screen.findByText('That change could not be saved. Try again.')
  expect(row.getByRole<HTMLInputElement>('textbox').value).toBe('The team is smaller.')
})

it('keeps a reason for a change, and takes it away again', async () => {
  const user = await open(changesHref('core-7'), 'What changed')
  const project = '“Sign in with a passkey”'
  await user.click(screen.getByRole('button', { name: `Add a reason for ${project}` }))
  await user.type(screen.getByLabelText(`Reason for ${project}`), 'The team is smaller.{Enter}')
  await within(rowOf('Sign in with a passkey')).findByText('Mar 26: The team is smaller.')
  const edit = await screen.findByRole('button', {
    name: `Edit the reason for Mar 26, ${project}`,
  })
  await waitFor(() => {
    expect(document.activeElement).toBe(edit)
  })
  // Escape leaves it as it was.
  await user.click(edit)
  await user.type(screen.getByLabelText(`Reason for Mar 26, ${project}`), ' Or not{Escape}')
  within(rowOf('Sign in with a passkey')).getByText('Mar 26: The team is smaller.')
  await user.click(screen.getByRole('button', { name: `Edit the reason for Mar 26, ${project}` }))
  await user.clear(screen.getByLabelText(`Reason for Mar 26, ${project}`))
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('button', { name: `Add a reason for ${project}` })
})

it('has the history of a project on its page, and adds what changes now', async () => {
  const { project } = await projectCalled('Security audit export')
  const user = await open(projectHref(project.id), project.title)
  const section = (): HTMLElement => {
    const found = screen.getByRole('heading', { name: 'Plan history' }).closest('section')
    if (!found) {
      throw new Error('No history')
    }
    return found
  }
  within(section()).getByText('The auditor asked for one more file format.')
  await user.click(within(section()).getByRole('button', { name: /^Edit the .* Mar 19$/u }))
  within(section()).getByRole('textbox', { name: 'Reason for the change of Mar 19' })
  await user.click(within(section()).getByRole('button', { name: 'Cancel' }))
  expect(within(section()).queryByText('Today')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Show all 4 days' }))
  screen.getByRole('button', { name: 'Show fewer' })
  await user.selectOptions(screen.getByLabelText('Priority'), '1')
  await within(section()).findByText('Today')
  const { history } = await services.planStore.load()
  expect(changesByDay(project.id, history)[0]).toStrictEqual({
    on: TODAY,
    reason: '',
    changes: [{ kind: 'priority', from: 1, to: 2 }],
  })
})

it('starts on the first day someone uses it, and says so', async () => {
  const { load } = services.planStore
  services.planStore.load = async () => ({ ...(await load()), history: [] })
  await open(changesHref('core-7'), 'What changed')
  screen.getByText(/^The history of this plan starts today\./u)
  expect(screen.queryByLabelText('Since')).toBeNull()
})

it('shows what changed on the day after the first one', async () => {
  const { load } = services.planStore
  services.planStore.load = async () => {
    const { history, ...plans } = await load()
    const before = addDays(TODAY, -1)
    const start = [...planOn(history, before).values()].map((one) => ({ ...one, on: before }))
    return { ...plans, history: start }
  }
  await open(changesHref('core-7'), 'What changed')
  screen.getByText('Nothing changed in Cycle 7 since Mar 31.')
})

it('still shows the plan when the history cannot be saved', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const { load } = services.planStore
  services.planStore.load = async () => ({ ...(await load()), history: [] })
  const save = vi.fn(async () => {
    throw new Error('The disk is full')
  })
  services.planStore.saveHistory = save
  await open('#plan', 'Cycle 7')
  expect(save).toHaveBeenCalled()
  expect(logged).toHaveBeenCalled()
  screen.getAllByText('Security audit export')
  logged.mockRestore()
})
