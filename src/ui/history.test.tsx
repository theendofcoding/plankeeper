// @vitest-environment happy-dom
/** Reads what changed in the plan, and says why, the way a person does. */
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { addDays } from '../core/day.ts'
import { changesByDay } from '../core/history.ts'
import { changesHref, projectHref } from './route.ts'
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
    'Since Mar 24: 6 projects changed, 1 was added, 1 was moved out, and 1 was canceled.',
  )
  expect(cellsOf('File uploads on the new storage')).toStrictEqual([
    '4',
    expect.stringContaining('Large customers have to move one at a time.'),
    'Mar 18 to Apr 23 Mar 18 to Apr 30',
    'Wei Chen',
    '102 added',
  ])
  expect(rowOf('Logo of the customer on invoices').textContent).toContain('Canceled')
  expect(rowOf('Sharing outside the company').textContent).toContain('Moved to Core team, Cycle 8')
  expect(rowOf('Import from other tools').textContent).toContain('Added')
  screen.getByText('5 projects did not change')

  await user.click(screen.getByRole('link', { name: '4 weeks' }))
  await screen.findByText(/^Since Mar 3: .*1 was delivered/u)

  // The day is part of the link.
  const choose = (day: string): void => {
    fireEvent.change(screen.getByLabelText('Since', { selector: 'input' }), {
      target: { value: day },
    })
  }
  choose(addDays(TODAY, -31))
  await screen.findByText(/^Since Feb 28: /u)
  expect(cellsOf('Security audit export')[0]).toBe('2 1')
  choose(addDays(TODAY, -1))
  await screen.findByText('Nothing changed in Cycle 7 since Mar 30.')
  expect(globalThis.location.hash).toBe('#changes-core-7--2026-03-30')
})

it('keeps a reason for a change, and takes it away again', async () => {
  const user = await open(changesHref('core-7'), 'What changed')
  const project = '“Sign in with a passkey”'
  await user.click(screen.getByRole('button', { name: `Add a reason for ${project}` }))
  await user.type(screen.getByLabelText(`Why ${project} changed`), 'The team is smaller.{Enter}')
  await within(rowOf('Sign in with a passkey')).findByText('The team is smaller.')
  const edit = await screen.findByRole('button', { name: `Edit the reason for ${project}` })
  await waitFor(() => {
    expect(document.activeElement).toBe(edit)
  })
  // Escape leaves it as it was.
  await user.click(edit)
  await user.type(screen.getByLabelText(`Why ${project} changed`), ' Or not{Escape}')
  within(rowOf('Sign in with a passkey')).getByText('The team is smaller.')
  await user.click(screen.getByRole('button', { name: `Edit the reason for ${project}` }))
  await user.clear(screen.getByLabelText(`Why ${project} changed`))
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
