import { type ReactElement, useState } from 'react'
import { addDays } from '../core/day.ts'
import { type Period, shortName } from '../core/model.ts'
import { isUsualLength, lengthOf, nameWithLength } from '../core/periods.ts'
import { lastRank } from '../core/planning.ts'
import {
  AddButton,
  Checkbox,
  DATE_LIMITS,
  Dialog,
  DURATION_HINT,
  Field,
  hiddenIn,
  lengthText,
  NOT_BLANK,
  openSource,
  OWNER_HINT,
  PersonSelect,
  readForm,
  SourceSelect,
  spanText,
  teamFirst,
  usualSource,
} from './parts.tsx'
import { changePeriod, followingPeriod } from './planChanges.ts'
import { projectHref } from './route.ts'
import { useRemembered } from './useRemembered.ts'
import type { Workspace } from './useWorkspace.ts'

export const NewProjectDialog = ({
  workspace,
  period,
  onClose,
}: {
  workspace: Workspace
  period: Period
  onClose: () => void
}): ReactElement => {
  const { projects, plans, people, sources, tracker, planStore, run } = workspace
  const [ownerId, setOwnerId] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const isMissingOne =
    hiddenIn(
      workspace,
      workspace.periods.filter(
        ({ teamId, endOn }) => teamId === period.team.id && endOn >= workspace.today,
      ),
    ).length > 0
  const [lastSource, setLastSource] = useRemembered(`new projects ${period.team.id}`, '')
  const sourceId =
    openSource(
      sources,
      sources.some(({ id }) => id === lastSource)
        ? lastSource
        : usualSource(workspace, period.team.id),
    )?.id ?? ''
  return (
    <Dialog title="Add a project" closeText="Cancel" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const read = readForm(event.currentTarget)
          const title = read('title')
          const weeks = read('weeks')
          const periodId = read('where') === '' ? null : period.id
          const unfinished = projects.filter(
            ({ project, plan }) => plan.periodId === periodId && project.finishedOn === null,
          )
          // Nobody can count the ones that are hidden and not finished.
          const place =
            periodId === null || hiddenIn(workspace, [period]).length > 0
              ? null
              : unfinished.length + 1
          // Nobody can move it to another one here.
          const open = sources.filter(({ isLost }) => !isLost)
          const names = open.map(({ name }) => name)
          const source = open.find(({ id }) => id === sourceId)
          const to =
            source && (isMissingOne || open.length > 1)
              ? ` to ${shortName(source.name, names)}`
              : ''
          const form = event.currentTarget
          setIsSaving(true)
          void run(
            async () => {
              const project = await tracker.createProject(sourceId, {
                title,
                ownerId,
                startOn: null,
                dueOn: null,
                finishedOn: null,
              })
              await planStore.updatePlan(project.id, {
                periodId,
                rank: lastRank(plans, periodId),
                durationWeeks: weeks === '' ? null : Number(weeks),
              })
              return project
            },
            {
              notice: ({ id }) => ({
                text: `Added “${title}”${to}${place === null ? '' : ` as number ${place}`}.`,
                link: { text: 'Open project', href: projectHref(id) },
              }),
            },
          ).then((outcome) => {
            // Someone can have closed it, and opened a new one.
            if (!form.isConnected) {
              return
            }
            if (outcome === 'saved') {
              onClose()
            } else {
              setIsSaving(false)
            }
          })
        }}
      >
        <Field label="Name: what will customers get?">
          <input name="title" required pattern={NOT_BLANK} maxLength={120} data-first />
        </Field>
        {/* Before what can wait, so that a phone shows it: nobody can move the project to another one. */}
        <div className="pair">
          <Field label="Period">
            <select name="where">
              <option value={period.id}>{period.name}</option>
              <option value="">Backlog</option>
            </select>
          </Field>
          <SourceSelect
            workspace={workspace}
            value={sourceId}
            // The usual one of the team can be missing.
            showsOnlyOne={isMissingOne}
            onChange={setLastSource}
          />
        </div>
        <div className="setting">
          <PersonSelect
            label="Owner"
            value={ownerId}
            people={teamFirst(people, period.team)}
            onChange={setOwnerId}
          />
          <p>{OWNER_HINT}</p>
        </div>
        <div className="setting">
          <Field label="Duration in weeks">
            <input
              name="weeks"
              type="number"
              min="0.5"
              max="100"
              step="0.5"
              aria-describedby="weeks-hint"
            />
          </Field>
          <p id="weeks-hint">{DURATION_HINT}</p>
        </div>
        <div className="sticky">
          <AddButton isSaving={isSaving}>Add project</AddButton>
        </div>
      </form>
    </Dialog>
  )
}

/** The name and dates of a period. Its neighbors follow, so there is only one way to set each day. */
export const PeriodDialog = ({
  workspace,
  period,
  previous,
  next,
  onClose,
}: {
  workspace: Workspace
  period: Period
  previous: Period | undefined
  next: Period | undefined
  onClose: () => void
}): ReactElement => {
  const { projects, isUsed, today } = workspace
  const { team } = period
  const [typed, setTyped] = useState<string | null>(null)
  const [startOn, setStartOn] = useState(period.startOn)
  const [endOn, setEndOn] = useState(period.endOn)
  // The last day of a team that has no plan yet says how it wants to plan.
  const isNew = projects.every((one) => one.period?.teamId !== team.id)
  const [choice, setChoice] = useState<boolean | null>(null)
  const isRepeated = choice ?? (isNew && endOn !== period.endOn)

  const dates = { startOn, endOn }
  const isValid = startOn !== '' && endOn !== '' && startOn <= endOn
  const isUnusual = isValid && !isUsualLength(dates, team)
  const length = isUnusual && isRepeated ? lengthOf(dates) : null
  const name = typed ?? (length ? nameWithLength(period, previous, length) : period.name)
  const fields = { name: name.trim(), endOn, ...(!previous && { startOn }) }
  const following = isValid
    ? followingPeriod(workspace, period, { fields, next }, length ?? team.periodLength)
    : undefined
  return (
    <Dialog title="Edit period" closeText="Cancel" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void changePeriod(workspace, period, { fields, next }, length).then((outcome) => {
            if (outcome === 'saved') {
              onClose()
            }
          })
        }}
      >
        <Field label="Name">
          <input
            required
            pattern={NOT_BLANK}
            maxLength={60}
            value={name}
            onChange={(event) => {
              setTyped(event.target.value)
            }}
          />
        </Field>
        <div className="pair">
          {!previous && (
            <Field label="First day">
              <input
                type="date"
                required
                min={DATE_LIMITS.min}
                max={endOn === '' ? DATE_LIMITS.max : endOn}
                value={startOn}
                onChange={(event) => {
                  setStartOn(event.target.value)
                }}
              />
            </Field>
          )}
          <Field label="Last day">
            <input
              type="date"
              required
              min={startOn === '' ? DATE_LIMITS.min : startOn}
              max={next && isUsed(next) ? addDays(next.endOn, -1) : DATE_LIMITS.max}
              value={endOn}
              onChange={(event) => {
                setEndOn(event.target.value)
              }}
            />
          </Field>
        </div>
        {isUnusual && (
          <Checkbox
            label={`Make new periods ${lengthText(lengthOf(dates))} long too, instead of ${lengthText(team.periodLength)}`}
            checked={isRepeated}
            onChange={setChoice}
          />
        )}
        {following && (
          <p role="status">
            After it comes {following.name},{' '}
            {spanText({ from: following.startOn, to: following.endOn }, today)}.
          </p>
        )}
        <button type="submit" className="primary">
          Save period
        </button>
      </form>
    </Dialog>
  )
}
