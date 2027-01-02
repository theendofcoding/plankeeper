// @vitest-environment happy-dom
/** Makes a text for someone outside the team, the way a person does. */
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { addDays } from '../core/day.ts'
import { changesHref, reportHref } from './route.ts'
import { allProjects, firstOf, open, projectCalled, services, setUp, TODAY } from './testing.tsx'

setUp()

const linesOf = (title: string): (string | null)[] => {
  const section = screen.getByRole('heading', { level: 3, name: title }).closest('section')
  return section === null
    ? []
    : within(section)
        .getAllByRole('listitem')
        .map(({ textContent }) => textContent)
}

it('says what a period delivered, moved, added, and stopped, and what needs a decision', async () => {
  const user = await open(changesHref('core-7', '2026-03-03'), 'What changed')
  await user.click(screen.getByRole('link', { name: 'Report' }))
  await screen.findByRole('heading', { level: 1, name: 'Report' })
  screen.getByRole('heading', { level: 2, name: 'Core team, Cycle 7' })
  screen.getByText(
    /^Cycle 7 is from .* This report is from Mar 31, with what changed since Mar 3\.$/u,
  )
  screen.getByText(
    /^9 projects: 1 is delivered, 1 needs a decision, 1 has a problem that the team can solve, /u,
  )
  expect(screen.queryByText(/^Nothing was/u)).toBeNull()
  expect(linesOf('Needs a decision')[0]).toMatch(
    /^Security audit export: Planned to end Apr \d+\. Likely late, /u,
  )
  expect(linesOf('Delivered')).toStrictEqual([
    'New billing emails: Delivered on Mar 10, 1 day later than planned.',
  ])
  expect(linesOf('Moved')).toContain(
    'File uploads on the new storage: Ends Apr 30 instead of Apr 23. Large customers have to move one at a time.',
  )
  expect(linesOf('Added')).toStrictEqual(['Import from other tools: No dates.'])
  expect(linesOf('Stopped or moved out')).toStrictEqual([
    'Logo of the customer on invoices: Canceled. Only one asked for it.',
    'Sharing outside the company: Moved to Core team, Cycle 8. It does not fit next to the new storage.',
  ])
})

it('never names a person who works on something', async () => {
  await open(reportHref('core-7', '2026-02-20'), 'Report')
  const { people } = await services.tracker.load()
  const report = screen.getByRole('article').textContent
  expect(people.length).toBeGreaterThan(0)
  expect(people.filter(({ name }) => report.includes(name))).toStrictEqual([])
  expect((await allProjects()).some(({ project }) => report.includes(project.title))).toBe(true)
})

it('copies the report as a text and as a page without links', async () => {
  const user = await open(reportHref('core-7', '2026-03-24'), 'Report')
  const written: Record<string, Promise<string>>[] = []
  vi.stubGlobal(
    'ClipboardItem',
    class {
      readonly types: string[]
      constructor(parts: Record<string, Promise<string>>) {
        this.types = Object.keys(parts)
        written.push(parts)
      }
    },
  )
  const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue()
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  await screen.findByText('Copied. Paste it into an email or a document.')
  const [text, html] = await Promise.all(Object.values(written[0] ?? {}))
  expect(text).toMatch(/^Core team, Cycle 7\n\nCycle 7 is from .*\n\n9 projects: /u)
  expect(text).toContain('\n\nAdded\n- Import from other tools: No dates.')
  expect(text).toContain('Needs a decision\nMove an end, ')
  expect(html).toContain('<b>Import from other tools</b>')
  expect(html).not.toContain('<a')

  // Right after typing another day, it is the report since that day.
  const since = screen.getByLabelText('Since', { selector: 'input' })
  await user.click(since)
  fireEvent.keyDown(since, { key: '8' })
  fireEvent.change(since, { target: { value: '2026-03-08' } })
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(await written[1]?.['text/plain']).toContain('with what changed since Mar 8.')

  write.mockRejectedValue(new Error('Not allowed'))
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  await waitFor(() => {
    screen.getByText(/^Your browser did not allow that\./u)
  })
  expect(getSelection()?.toString()).toContain('Import from other tools')
})

it('says it when nothing changed, or when there is nothing in the period', async () => {
  await open(reportHref('core-7', TODAY), 'Report')
  screen.getByText('Nothing was delivered, planned, moved, added, or stopped.')
  expect(linesOf('Needs a decision')).toHaveLength(1)
  cleanup()
  const projects = await allProjects()
  for (const { project, plan } of projects) {
    if (plan.periodId === 'core-8') {
      await services.planStore.updatePlan(project.id, { periodId: null })
    }
  }
  await open(reportHref('core-8', TODAY), 'Report')
  screen.getByText(/has no projects/u)
})

it('counts what a period did not finish after it is over, and what the next one got from it', async () => {
  services.today = () => '2026-06-30'
  await open(reportHref('core-7', '2026-06-29'), 'Report')
  screen.getByText(/^Cycle 7 was from /u)
  screen.getByText('9 projects: 1 is delivered and 8 are not finished.')
  cleanup()
  const user = await open(reportHref('core-8', '2026-06-29'), 'Report')
  screen.getByText(/^8 projects from earlier periods are not finished, and \d need a decision\.$/u)
  expect(linesOf('Needs a decision')[0]).toMatch(
    /^Security audit export: Left over from Cycle 7\./u,
  )
  await user.click(screen.getByRole('link', { name: 'Cycle 8' }))
  await user.click(await screen.findByRole('button', { name: /^Add all/u }))
  await waitFor(async () => {
    expect((await allProjects()).filter(({ plan }) => plan.periodId === 'core-7')).toHaveLength(1)
  })
  cleanup()
  await open(reportHref('core-7', '2026-06-30'), 'Report')
  screen.getByText('9 projects: 1 is delivered and 8 moved on unfinished.')
  cleanup()
  // A new end is next to the old one, also for something that came from before.
  const moved = (await allProjects()).find(
    ({ project }) => project.title === 'Security audit export',
  )
  await services.tracker.updateProject(moved?.project.id ?? '', { dueOn: '2026-08-01' })
  await open(reportHref('core-8', '2026-06-30'), 'Report')
  expect(linesOf('Added')[0]).toMatch(
    /^Security audit export: Came from Core team, Cycle 7\. Ends Aug 1 instead of Apr \d+\./u,
  )
})

it('has the reason that someone just gave for a date', async () => {
  const user = await open(changesHref('core-7'), 'What changed')
  const project = '“Sign in with a passkey”'
  await user.click(screen.getByRole('button', { name: `Add a reason for ${project}` }))
  screen.getByText('The report can show this to people outside the team.')
  await user.type(screen.getByLabelText(`Reason for ${project}`), 'The supplier is late{Enter}')
  await screen.findByText(/: The supplier is late$/u)
  await user.click(screen.getByRole('link', { name: 'Report' }))
  await screen.findByRole('heading', { level: 1, name: 'Report' })
  expect(linesOf('Moved').join(' ')).toMatch(/passkey: Starts .* The supplier is late\./u)
})

it('says what it cannot count after a source was removed', async () => {
  const { project } = await projectCalled('Security audit export')
  await services.sources.remove(services.sources.sourceIdOf(project.id))
  await open(reportHref('core-7', '2026-03-24'), 'Report')
  screen.getByText(/^\d projects are not counted, because Plankeeper cannot read them\.$/u)
  screen.getByRole('link', { name: 'See the sources' })
  expect(screen.queryByText(/has no projects/u)).toBeNull()
})

it('tells what became of the projects that the last period did not finish', async () => {
  const all = await allProjects()
  const left = all.filter(
    ({ plan, project }) => plan.periodId === 'core-7' && project.finishedOn === null,
  )
  const { endOn } = firstOf(left.flatMap(({ period }) => period ?? []))
  services.today = () => addDays(endOn, 1)
  const [delivered, moved, canceled] = left
  await services.tracker.updateProject(delivered?.project.id ?? '', {
    finishedOn: addDays(endOn, 1),
  })
  await services.tracker.updateProject(moved?.project.id ?? '', { dueOn: addDays(endOn, 20) })
  await services.tracker.cancel(canceled?.project.id ?? '')
  await open(reportHref('core-8', endOn), 'Report')
  for (const [name, text] of [
    ['Delivered', / Left over from Cycle 7\. Delivered on [^.]+\.$/u],
    ['Moved', / Left over from Cycle 7\. Ends [^.]+\.$/u],
    ['Stopped or moved out', / Left over from Cycle 7\. Canceled\.$/u],
  ] as const) {
    expect(linesOf(name)).toStrictEqual([expect.stringMatching(text)])
  }
  // Its change is in the period that had it.
  const link = screen.getByRole('link', { name: canceled?.project.title ?? '' })
  expect(link.getAttribute('href')).toBe(changesHref('core-7', endOn))
})
