/** What blocks an issue or a project, what it blocks, and what it relates to. */
import { type ReactElement, useEffect, useRef, useState } from 'react'
import { type Day, formatDay } from '../core/day.ts'
import {
  currentStatus,
  type Issue,
  plain,
  type PlannedProject,
  type Project,
  STATUS_LABELS,
} from '../core/model.ts'
import { byPriority } from '../core/planning.ts'
import {
  canRelate,
  isKeyOf,
  isRelated,
  type Relation,
  RELATIONS,
  withRelation,
} from '../core/relations.ts'
import { endOf, waitProblem } from '../core/waiting.ts'
import { Finder } from './Finder.tsx'
import { Icon } from './Icon.tsx'
import { endDayText, Field, plural, SUPPORT, tabFor, waitText } from './parts.tsx'
import { focusSoon, issueHref, projectHref } from './route.ts'
import type { Workspace } from './useWorkspace.ts'

const LABELS: Record<Relation, string> = {
  'blocked-by': 'Blocked by',
  blocks: 'Blocks',
  'relates-to': 'Relates to',
}
/** What each one does, for who chooses. */
const HINTS: Record<'issue' | 'project', Record<Relation, string>> = {
  issue: {
    'blocked-by': 'This issue cannot go on before the other one is done.',
    blocks: 'The other issue cannot go on before this one is done.',
    'relates-to': 'Only a link between the two.',
  },
  project: {
    'blocked-by': 'This project should start after the other one ends.',
    blocks: 'The other project should start after this one ends.',
    'relates-to': 'Only a link between the two. The plan does not change.',
  },
}
/** What a message says about the first one, now and no longer. */
const VERBS: Record<Relation, [now: string, before: string]> = {
  'blocked-by': ['is now blocked by', 'is no longer blocked by'],
  blocks: ['now blocks', 'no longer blocks'],
  'relates-to': ['now relates to', 'no longer relates to'],
}

/** Something that is here, and can be at either end. */
type Item =
  | { id: string; isIssue: true; of: Issue; planned: PlannedProject | null }
  | { id: string; isIssue: false; of: Project; planned: PlannedProject }

const itemsOf = ({ projects, support }: Workspace): Item[] => {
  const issueOf =
    (planned: PlannedProject | null) =>
    (issue: Issue): Item => ({ id: issue.id, isIssue: true, of: issue, planned })
  return [
    ...byPriority(projects).flatMap((planned): Item[] => [
      { id: planned.project.id, isIssue: false, of: planned.project, planned },
      ...planned.issues.map(issueOf(planned)),
    ]),
    ...support.map(issueOf(null)),
  ]
}

/** One relation, as it reads from the one that is on screen. */
type Link = { one: Item; other: Item; relation: Relation }

/** When a project that blocks another one is over, or that nobody knows. */
const endText = (planned: PlannedProject, workspace: Workspace): string => {
  const { today } = workspace
  if (planned.project.finishedOn !== null) {
    return 'Delivered'
  }
  const { end, isAtBest } = endOf(planned, workspace)
  if (end === null) {
    return 'No end date yet'
  }
  return end < today
    ? `Overdue since ${formatDay(end, today)}`
    : `Ends ${endDayText(end, isAtBest, today)}`
}

const startText = ({ startOn, finishedOn }: Project, today: Day): string => {
  if (finishedOn !== null) {
    return 'Delivered'
  }
  return startOn === null
    ? 'No start date yet'
    : `${startOn <= today ? 'Started' : 'Starts'} ${formatDay(startOn, today)}`
}

const stateText = (item: Item, relation: Relation, workspace: Workspace): string => {
  if (item.isIssue) {
    return STATUS_LABELS[currentStatus(item.of)]
  }
  return relation === 'blocked-by'
    ? endText(item.planned, workspace)
    : startText(item.of, workspace.today)
}

/** What the dates of the two projects say about it, when one blocks the other. */
const problemText = ({ one, other, relation }: Link, workspace: Workspace): string => {
  if (relation === 'relates-to' || one.isIssue || other.isIssue) {
    return ''
  }
  const [blocked, by] = relation === 'blocked-by' ? [one, other] : [other, one]
  const { planned } = blocked
  const { project } = planned
  const next = {
    ...planned,
    project: { ...project, blockedByIds: [...project.blockedByIds, by.id] },
  }
  const projects = workspace.projects.map((each) => (each.project.id === blocked.id ? next : each))
  const wait = waitProblem(next, { ...workspace, projects })
  if (wait?.on.project.id !== by.id) {
    return ''
  }
  if (wait.problem === 'no-end') {
    return ` “${by.of.title}” has no end date yet.`
  }
  const [who, that] = relation === 'blocked-by' ? ['It', 'that'] : ['That one', 'this one']
  return ` ${who} ${waitText(wait, workspace.today, that)}.`
}

const save = (link: Link, isNow: boolean, workspace: Workspace): void => {
  const { one, other, relation } = link
  const { tracker, run } = workspace
  const change = async (isOn: boolean): Promise<void> => {
    switch (relation) {
      case 'blocked-by': {
        return tracker.setBlockedBy(one.id, other.id, isOn)
      }
      case 'blocks': {
        return tracker.setBlockedBy(other.id, one.id, isOn)
      }
      case 'relates-to': {
        return tracker.setRelated(one.id, other.id, isOn)
      }
    }
  }
  /** Shows at once. The other end of a link follows once it is saved. */
  const expected = (isOn: boolean): { id: string } & Partial<Issue & Project> => {
    const [at, id] = relation === 'blocks' ? [other, one.id] : [one, other.id]
    return relation === 'relates-to'
      ? { id: at.id, relatedIds: withRelation(at.of.relatedIds, id, isOn) }
      : { id: at.id, blockedByIds: withRelation(at.of.blockedByIds, id, isOn) }
  }
  const [now, before] = VERBS[relation]
  const problem = isNow ? problemText(link, workspace) : ''
  void run(async () => change(isNow), {
    notice: {
      text: `“${one.of.title}” ${isNow ? now : before} “${other.of.title}”.${problem}`,
      undo: async () => run(async () => change(!isNow), { expected: expected(!isNow) }),
    },
    expected: expected(isNow),
  })
}

const isOver = (item: Item): boolean =>
  item.isIssue ? currentStatus(item.of) === 'done' : item.of.finishedOn !== null

/** What is over holds nothing up, and nothing can hold it up. */
const relationsFor = (one: Item): readonly Relation[] =>
  isOver(one) ? RELATIONS.filter((each) => each === 'relates-to') : RELATIONS

/** An issue can be above the page of its project, which has the same field. */
const fieldOf = ({ isIssue }: Item): string => (isIssue ? 'relation' : 'project-relation')

/** Those to choose from: what is still open first, and what is close to it before the rest. */
const offeredFor = (one: Item, relation: Relation, workspace: Workspace): Item[] => {
  const all = itemsOf(workspace)
  const byId = new Map(all.map((each) => [each.id, each.of]))
  const isNear = ({ planned }: Item): boolean =>
    one.isIssue
      ? planned?.project.id === one.planned?.project.id
      : (planned?.period ?? null) !== null && planned?.period?.id === one.planned.period?.id
  const place = (each: Item): number => (isOver(each) ? 2 : 0) + (isNear(each) ? 0 : 1)
  return all
    .filter(
      (each) =>
        each.isIssue === one.isIssue &&
        canRelate(one.of, each.of, relation, byId) &&
        (relation === 'relates-to' || !isOver(each)),
    )
    .toSorted((first, second) => place(first) - place(second))
}

const AddRelation = ({
  one,
  workspace,
  onDone,
}: {
  one: Item
  workspace: Workspace
  onDone: () => void
}): ReactElement => {
  const relations = relationsFor(one)
  const [chosen, setChosen] = useState<Relation>('blocked-by')
  // It can be finished in the meantime.
  const relation = relations.includes(chosen) ? chosen : 'relates-to'
  const offered = offeredFor(one, relation, workspace)
  const what = one.isIssue ? 'issue' : 'project'
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The list can start below the edge of a phone.
    ref.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <div ref={ref} className="new-relation">
      <div>
        <Field label="Relation">
          <select
            name={fieldOf(one)}
            value={relation}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') {
                return
              }

              // In a window, it would close that too.
              event.preventDefault()
              onDone()
            }}
            onChange={(event) => {
              setChosen(RELATIONS.find((each) => each === event.target.value) ?? relation)
            }}
          >
            {relations.map((each) => (
              <option key={each} value={each}>
                {LABELS[each]}
              </option>
            ))}
          </select>
        </Field>
        <small>{HINTS[what][relation]}</small>
      </div>
      {offered.length === 0 ? (
        <p>There is no other {what} to choose.</p>
      ) : (
        <Finder
          // What someone can choose depends on it.
          key={relation}
          label={one.isIssue ? 'Issue' : 'Project'}
          name="related"
          placeholder="Title or number"
          things={one.isIssue ? 'Issues' : 'Projects'}
          suggested={offered}
          suggestedTitle="Choose one, or type to search"
          onEscape={onDone}
          find={async (text) => {
            const words = plain(text).split(' ')
            const isExact = ({ of }: Item): boolean => isKeyOf(text, of.key)
            return offered
              .filter(({ of }) => {
                const name = plain(`${of.title} ${of.key}`)
                return words.every((word) => name.includes(word))
              })
              .toSorted((first, second) => Number(isExact(second)) - Number(isExact(first)))
          }}
          show={(each) => ({
            name: each.of.title,
            detail: one.isIssue
              ? `${each.of.key} · ${each.planned?.project.title ?? SUPPORT}`
              : each.of.key,
            note: stateText(each, relation, workspace),
          })}
          countText={(count) => plural(count, what)}
          nobodyText={(text) =>
            `No ${what} to choose matches “${text}”. One that is ${relation === 'relates-to' ? 'there already' : 'there already, is finished, or would make a circle'} is not in this list.`
          }
          failedText="The search did not work."
          onAdd={(other) => {
            save({ one, other, relation }, true, workspace)
            onDone()
          }}
        />
      )}
    </div>
  )
}

export const Relations = ({
  of,
  workspace,
}: {
  of: Issue | Project
  workspace: Workspace
}): ReactElement | null => {
  const [isAdding, setIsAdding] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const items = itemsOf(workspace)
  const one = items.find(({ id }) => id === of.id)
  if (!one) {
    return null
  }
  const known = new Set(items.map(({ id }) => id))
  const unknown = new Set([...of.blockedByIds, ...of.relatedIds].filter((id) => !known.has(id)))
    .size
  const shown = RELATIONS.map((relation) => ({
    relation,
    others: items.filter((each) => isRelated(of, each.of, relation)),
  })).filter(({ others }) => others.length > 0)
  const more = shown.length > 0 ? ' more' : ''
  return (
    <section className="texts relations">
      <div className="issue-heading">
        <h2>Relations</h2>
        <button
          ref={buttonRef}
          type="button"
          className="quiet"
          onClick={() => {
            setIsAdding(!isAdding)
            if (!isAdding) {
              focusSoon(fieldOf(one))
            }
          }}
        >
          {isAdding ? 'Cancel' : 'Add relation'}
        </button>
      </div>
      {isAdding && (
        <AddRelation
          one={one}
          workspace={workspace}
          onDone={() => {
            setIsAdding(false)
            focusSoon(() => buttonRef.current)
          }}
        />
      )}
      {shown.map(({ relation, others }) => (
        <div key={relation} role="group" aria-label={LABELS[relation]}>
          <small>{LABELS[relation]}</small>
          <ul>
            {others.map((other) => (
              <li key={other.id}>
                <a href={other.isIssue ? issueHref(other.id) : projectHref(other.id)}>
                  {other.of.title}
                </a>
                <small>
                  {other.isIssue && `${other.of.key} · `}
                  {stateText(other, relation, workspace)}
                </small>
                <button
                  type="button"
                  className="quiet"
                  aria-label={`Remove “${other.of.title}” from “${LABELS[relation]}”`}
                  title="Remove"
                  onClick={() => {
                    save({ one, other, relation }, false, workspace)
                    // With the form open, that button is the one that closes it.
                    focusSoon(isAdding ? fieldOf(one) : () => buttonRef.current)
                  }}
                >
                  <Icon lines="M6 6l12 12M18 6 6 18" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {unknown > 0 && (
        <small>
          {unknown === 1 ? `One${more} is` : `${unknown}${more} are`} not in this tool.
          {of.url !== null && (
            <>
              {' '}
              <a href={of.url} {...tabFor(of.url)}>
                See {unknown === 1 ? 'it' : 'them'} in {workspace.tracker.name}
              </a>
            </>
          )}
        </small>
      )}
    </section>
  )
}
