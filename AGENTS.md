# Working on this project

For coding agents and people. [README.md](README.md) says what the tool is for, and [SPEC.md](SPEC.md) says how it must behave.

## Before you finish

- `npm run check` must pass: formatting, lint, types, unused code, and tests. `npm run format` fixes the formatting.
- When a rule, a number, or a concept changes, change `SPEC.md` in the same commit. If the code and the spec disagree, one of them is a bug: find out which before you change either.
- Look at any screen you changed, in light and dark, at desktop and phone width.

## Where things go

| You are changing                                                          | Look in                                         |
| ------------------------------------------------------------------------- | ----------------------------------------------- |
| A concept or its fields                                                   | `src/core/model.ts`                             |
| The suggested schedule                                                    | `src/core/schedule.ts`                          |
| Relations between issues, and between projects                            | `src/core/relations.ts`, `src/ui/Relations.tsx` |
| What a project that blocks another one does to the plan                   | `src/core/waiting.ts`                           |
| What changed in the plan, and when                                        | `src/core/history.ts`, `src/ui/History.tsx`     |
| The report for someone outside the team                                   | `src/core/report.ts`, `src/ui/ReportView.tsx`   |
| Support turns                                                             | `src/core/support.ts`                           |
| How long work takes, and when people are busy                             | `src/core/calendar.ts`                          |
| Who has no project or too many, and the expected finish with time off     | `src/core/staffing.ts`                          |
| The defaults of a team, and its people                                    | `src/core/team.ts`                              |
| Progress, and the expected finish at its pace                             | `src/core/progress.ts`                          |
| Warnings, and how a period is going                                       | `src/core/signals.ts`                           |
| What the board shows, and for how long                                    | `src/core/board.ts`                             |
| Priorities, project states, dates                                         | `src/core/planning.ts`                          |
| Which periods there are, and their names                                  | `src/core/periods.ts`                           |
| What moving a bar does                                                    | `src/core/moving.ts`                            |
| How lists are sorted by more than one thing                               | `src/core/sorting.ts`                           |
| What an adapter must do                                                   | `src/ports.ts`                                  |
| The demo                                                                  | `src/adapters/sample/data.ts`                   |
| Projects and issues in GitHub, and their history                          | `src/adapters/github/tracker.ts`                |
| Which repositories there are, and which ones someone chose                | `src/adapters/github/sources.ts`                |
| The plan of any adapter, over a few saved lists                           | `src/adapters/planStore.ts`                     |
| What asks GitHub, and keeps the plan, on your computer or a server        | `src/adapters/github/server.ts`, `src/serve.ts` |
| Loading, saving, and undo                                                 | `src/ui/useWorkspace.ts`                        |
| Links                                                                     | `src/ui/route.ts`                               |
| The team and period on screen                                             | `src/ui/useSelection.ts`                        |
| What a browser remembers about a screen                                   | `src/ui/useRemembered.ts`                       |
| Which dialog is open                                                      | `src/ui/useDialog.ts`                           |
| The two groupings of the timeline                                         | `src/ui/ByPriority.tsx`, `src/ui/ByPerson.tsx`  |
| A bar, and how it is dragged                                              | `src/ui/ProjectBar.tsx`, `src/ui/useBarDrag.ts` |
| Finding people in the tracker                                             | `src/ui/PersonFinder.tsx`                       |
| The search field for people and sources                                   | `src/ui/Finder.tsx`                             |
| The page with the sources                                                 | `src/ui/SourcesView.tsx`                        |
| What is on the board, and its filters                                     | `src/ui/BoardView.tsx`                          |
| The rows, columns, and cards of the board                                 | `src/ui/Lanes.tsx`                              |
| A list to choose several from                                             | `src/ui/Choices.tsx`                            |
| An issue, in a dialog or on its page, and adding one                      | `src/ui/IssueDialog.tsx`                        |
| The description and the comments of a project or an issue                 | `src/ui/Texts.tsx`                              |
| Canceling and deleting a project or an issue                              | `src/ui/Removal.tsx`                            |
| Writing a description or a comment                                        | `src/ui/TextEditor.tsx`                         |
| The start of a long text, with “Show more”                                | `src/ui/Fold.tsx`                               |
| Tagging people with "@"                                                   | `src/ui/TagList.tsx`                            |
| Who someone is, after a click on their name                               | `src/ui/PersonCard.tsx`                         |
| What formatting there is, and how it becomes Markdown                     | `src/ui/formatting.ts`                          |
| Texts that are not saved yet                                              | `src/ui/drafts.ts`                              |
| A control that several screens use                                        | `src/ui/parts.tsx`                              |
| A change to a plan that takes several saves, or that several screens make | `src/ui/planChanges.ts`                         |
| Light and dark                                                            | `src/ui/ThemeSwitch.tsx`                        |
| Colors and layout                                                         | `src/style.css`, with its variables at the top  |
| The icon of the tool                                                      | `src/icon.svg`                                  |

## Rules that keep it simple

- **Rules live in `src/core`.** It imports nothing from outside its folder. A screen asks the core and shows the answer. Lint checks the imports.
- **Screens never know the adapter.** They get `Services` and nothing else. Lint checks this too.
- **`today` is always passed in,** so tests can choose the day. It comes from `Services`.
- **Days are text** (`2026-03-31`), compared with `<` and `>`. Lint keeps `Date` out of the core and the screens, except in `src/core/day.ts`. An adapter turns a tracker's timestamp into a day with `dayOf`. Only a comment, and when an issue was added, keep their timestamp too, to show the time.
- **A project and an issue have an id and a key.** Plans, links, and changes use the id. The key is only for showing.
- **People are ids.** Turn one into a name only when showing it, with `nameOf`.
- **What the tool chose is marked** in `plan.suggested`. It is how the next suggestion knows what a person has changed, also in the tracker. `planChanges.ts` writes it, and so does the project page, when it fills in an end date or takes the one the tool offers.
- **Periods that nobody has used are not stored.** `allPeriods` works them out, and `useWorkspace.ts` stores one right before something is saved in it.
- **A change that someone can fix is a `Refusal`.** An adapter throws one, with a sentence and a link, and the screen shows it. A new issue that is not saved is one too, to say which.
- **Saving goes through `run`** in `useWorkspace.ts`. It queues changes, reloads, shows the message, and offers the undo. Send only the fields that changed. It also looks every minute for what others changed.
- **No new dependency** without a strong reason. Prefer what the browser already does. The editor is the one exception so far, because browsers have none: it more than doubles the size of the page.

## Updating packages

Use npm 11.10 or later, so check `npm -v` first. Older versions, such as the one that comes with Node 22, ignore the next rule, often without a warning.

When npm chooses versions, `.npmrc` makes it skip those published less than 7 days ago, because most malicious releases are found within days. `npm ci` does not check this: it installs what the lock file says. Do not work around the wait. The exception is an urgent security fix, when all of this is true:

1. The problem is serious, it affects the app or the computers we work on, and waiting is the bigger risk. A moderate warning in a development tool can wait.
2. You checked the exact version: its usual publisher released it, it matches the public source, and you read what changed in the published files. A valid signature alone proves little.
3. A maintainer approved it. An agent asks first, and never decides this alone.

Then shorten the wait for that one update:

1. Do not install yet. Change the lock file first, for example with `npm update ws --min-release-age=6 --package-lock-only`. For a package listed in `package.json`, use `npm install --save-exact vite@<version>` with the same two options. Shorten the wait by as little as needed.
2. Look at what changed in the lock file. The shorter wait also covers the packages that `ws` needs, so each new version must be one you checked, or older than 7 days.
3. Only then run `npm ci`. Say in the pull request why it could not wait.

Do not use `npm audit fix` for this, because it can update many packages. Do not use `min-release-age-exclude` either: it removes the whole wait for a package. Do not change `.npmrc`.

## Style

- Strict TypeScript, with the lint rules of [properties-file](https://github.com/properties-file/properties-file/blob/main/eslint/config.ts), except those that only matter to a library. `eslint.config.ts` says which kinds, and why. Types are contracts: no `any`, no casts, and every named function says what it returns.
- A comment cannot switch a lint rule off. An exception goes in `eslint.config.ts`, with its reason.
- What GitHub answers, and what is in the saved files, gets its type in `src/adapters/github/trusted.ts`. It is the only place with a cast.
- Errors are values: `noThrow` in `src/noThrow.ts` returns what was thrown, and `try` is refused everywhere else.
- A name of a boolean reads as a yes or no: `isLate`, `canStartOn`. Saving is not one. It answers `'saved'` or `'not-saved'`.
- Comment on what the code cannot say: why a rule exists, or what a value means. Skip the rest.
- Text on screen is plain and short, for someone who has never read the spec. Dates and numbers are rounded.
- Test the core with small, exact cases, built with `src/core/testing.ts`. The tests in `src/ui` use the real app the way a person does, for what the core cannot cover. There is one file for each screen, and `src/ui/testing.tsx` opens the app for them.

## Known limits

These matter with a slow tracker, and are harmless with sample data:

- Text typed while another change is being saved can be lost.
- A comment that fails to save after someone opened its issue again, or on the full page, is not in the field there. It is after the next time.
- The last one to save a description or a comment wins, also over a change that came while an editor was open, or in the minute before someone checked an item of it.
- Only moving an issue, giving it to someone, canceling or deleting an issue or a project, giving an issue to another project, adding or removing a relation, checking an item of a checklist, and editing a comment show at once. Other changes show once they are saved.
- With GitHub, two tabs or two people that save the plan, or the reason for a change, at the same moment can undo each other. And when someone in GitHub moves an issue to another project, or deletes it, windows that are open can disagree about the history of that day for up to 10 minutes.
- On the server of a team, everyone uses one GitHub account. So anyone can edit a comment that someone else wrote here, and GitHub does not know who did what.
- A project that someone transfers to another repository in GitHub gets another id, and loses its plan here.
- When an undo cannot be saved, its button is gone.
- A support issue that was under an issue that is not a project loses that place when it goes to a project. The undo does not give it back.
- Adding a project takes two saves, one in the tracker and one in the plan. If the second fails, the project is in the backlog.
- Using a suggested schedule takes several saves. If one fails, the rest is not saved, and the project it stopped at can look as if a person had planned it. Clear its dates, then suggest again.
- Only the tracker knows whether a project is finished, or was canceled. While a source is removed or cannot be read, those count as hidden too, and nothing says so for what an earlier period left unfinished. When a repository is gone for good, this lasts until the periods with its projects are over.
