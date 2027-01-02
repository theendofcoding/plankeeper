<img src="src/icon.svg" alt="" width="72" height="72" />

# Plankeeper

A small planning and progress tool for software teams. It sits on top of the tracker you already have: your issues stay there, and this tool adds the plan.

> **Status: early.** It works with GitHub today, on your computer or on a private server for a team, and with sample data anywhere. Jira and Linear are not connected yet, but it is [built so that they can be](#connect-another-tracker). They are on the [wishlist](#wishlist).

## Why

Trackers are good at keeping issues. They are less good at the questions a team asks every week: does this fit, who does it, and what is stuck?

This tool answers them with as little process as possible. Put the projects in priority order, say about how many weeks each one takes, and count finished issues. No story points, no estimates in hours, no logged time. It says "project" and "issue", like Linear. [A small table](SPEC.md#what-other-tools-call-them) says what they are in your tracker.

The name says what it does: your tracker keeps the issues, and Plankeeper keeps the plan. A keep is also the strongest tower of a castle, which is where the logo comes from.

It puts into practice the process from the book [_The End of Coding_](https://theendofcoding.com), which is free to read online. It also shows a point the book makes: when your tools are in the way, building your own takes days now, not months. One person and a coding agent built this one in a few days. So copy it, and [make it yours](#make-it-yours).

## What it answers

- **Does it all fit?** Every project on one timeline, by priority or by person, with a visible buffer, against the end of the period.
- **Who does what, and when?** Drag the projects to dates and people, or ask for a suggested schedule. It gives a reason for every change, and changes nothing until you accept it. When one project blocks another, the schedule keeps that order, and the plan warns when the dates break it.
- **Does everyone have the right amount of work?** Who has no project, and who has too many at once.
- **Who is on support?** A rotation that shares the turns, and plans the projects around them. What comes in has its own row at the top of the board.
- **What changed, and why?** The plan of today next to the one of any day since you started, with a place for the reasons.
- **What do I tell leadership?** One page with what was delivered, moved, added, and stopped, and what needs a decision, ready to copy into an email.
- **What needs a conversation this week?** Projects that are late, stalled, blocked, growing, or without anyone.
- **What is everyone doing today?** A board with the issues of one project, one person, or the whole team.

## What it does not do

It is not enough for a project with a firm date and high risk. Those need a detailed breakdown, estimates, and logged time before anyone promises a date. The book explains how to run one. If you have such projects, [extend your own copy](#make-it-yours): that has become cheap to do, and it will fit your team better than any setting could.

## Try it

**[Open the demo](https://theendofcoding.com/plankeeper/demo)**. It has sample data, and there is nothing to install or sign up for. Changes reset when you reload.

To run it yourself, you need Node.js 22.22.2 or later.

```bash
npm install
npm run dev
```

Then open <http://localhost:3100/?sample>, which has the same sample data.

To see an end date slip, open “Team invitations without support”, which is on track, and add two issues. Each one says how much later the project is expected. The warning shows on its page and in the plan, and the chart shows both the added work and the later finish.

`npm run build` runs every check and writes one file, `dist/index.html`. You can open it, host it on any site that uses HTTPS, or publish it as a Claude artifact. Its fonts are inside the file, for Latin letters. Other letters use your system's fonts.

## Try it with GitHub

You need the [`gh`](https://cli.github.com) program, version 2.99 or later, signed in with `gh auth login`. Then run `npm run dev`, open <http://localhost:3100>, and choose a repository. You can add more on the Sources page, at the top right.

Give the label `project` to an issue, and it is a project here. Its sub-issues are its issues, and they can be in other repositories. Give the label `support` to an issue without a project, and it is in the support row of the board: for the team of who has it, or for every team with a support rotation while nobody does. [SPEC.md](SPEC.md#github) says how the rest fits, and what GitHub does not know. Only people with access to one of the repositories can be added to your team.

What you change here changes your issues. The plan stays on your computer, in the folder `.data`, which git ignores. The history of statuses and of the plan is there too, so keep that folder. To share one plan, see [the next section](#share-it-with-a-team).

`gh` signs every question, so this tool never reads your password or token. It works with your whole GitHub access, so only use it with code you trust.

## Share it with a team

`npm start` builds the page and serves it on port 3100. Everyone who opens it sees the same plan. It is for a private server, which needs Node.js, `npm install`, and `gh`, like your computer above. It also needs three things around it:

- **Something that decides who gets in,** such as your VPN, or a proxy with your company's sign-in, like [oauth2-proxy](https://oauth2-proxy.github.io/oauth2-proxy/) or [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/). We have not tested these two with it. Let in your team only, because some sign-in services accept anyone. This tool has no sign-in, and never asks who someone is. Whoever can reach it can do anything its GitHub account can do.
- **HTTPS.** Without it, a browser does not say which site a question comes from, and the server refuses to answer: you see "The plan could not be loaded". Your proxy usually does this part, also behind a VPN. Give the tool an address of its own, not a folder of another site, and let requests of up to 15 MB through, for images. HTTPS does not keep anyone out.
- **A GitHub account of its own,** with write access to the repositories you plan with, and to nothing else. Sign `gh` in as the user that runs `npm start`, or set `GH_TOKEN`.

By default, only programs on the same computer can reach it, which is right for a proxy next to it. When the proxy is on another machine or in another container, set `HOST`, such as `HOST=0.0.0.0`, and `PORT` if you need another one. Then let only the proxy reach that port: whoever reaches it directly skips the sign-in. Back up the folder `.data`.

Know its limits first:

- Every change and comment appears in GitHub under the name of that one account. So everyone can also edit the comments that others wrote here.
- Everyone shares that account's hourly limit of questions to GitHub. Every tab in sight asks for changes each minute, so this is for one team with a few repositories. We have not tested it with a large team.
- When two people save the plan in the same second, the last one can undo the other.

A Claude artifact handles who gets in for you, but there it only runs on sample data today. The adapter that keeps the plan in the artifact's database, and reads your tracker through Claude's connectors, is not written yet.

## How it is built

```
src/
  core/       The rules, in plain TypeScript. No React, no tracker, no Claude.
  ports.ts    The three interfaces to the outside world.
  adapters/   What implements them: sample data, and GitHub.
  ui/         The screens, in React. They know the core and the interfaces.
  main.tsx    Picks the adapter and starts the app.
  serve.ts    The small server for a team.
```

The screens use the browser's own controls (dialogs, selects, date fields) and one stylesheet, without a component library. At run time, it needs React, and [Tiptap](https://tiptap.dev) for the editor of descriptions and comments, with two packages that turn Markdown into its format and back.

[SPEC.md](SPEC.md) explains every concept, rule, and number. It is the source of truth.

## Connect another tracker

Three interfaces in [src/ports.ts](src/ports.ts) separate the tool from the outside world:

- **`Tracker`** reads and changes projects and issues.
- **`SourceStore`** finds the places they are in, such as repositories, and keeps which ones someone chose.
- **`PlanStore`** keeps what trackers have no place for: teams, periods, support turns, and the plan of each project.

To add one:

1. Create a folder in `src/adapters/`. The app needs all three interfaces, and they can come from different adapters. [The sample adapter](src/adapters/sample/services.ts) is the shortest example: it keeps everything in memory. [The one for GitHub](src/adapters/github/tracker.ts) shows what a slow tracker needs. [planStore.ts](src/adapters/planStore.ts) is a `PlanStore` for anything that can load and save a few lists.
2. Give every project and issue an `id` that never changes, because plans and links use it. Its `key` is only shown.
3. Give it texts as Markdown, and take them as Markdown. Upload the images that come with a text, and put their new address in it.
4. Map your tracker's statuses to the five in `src/core/model.ts`, and its timestamps to days with `dayOf` in `src/core/day.ts`.
5. Give your `Services` to the app in `src/main.tsx`: the tracker, the sources, the plan store, and what day it is. The `notice` there is a short text at the top.

The tool never copies issues into the `PlanStore`, so any small database will do.

## Make it yours

The rules are plain functions in [src/core](src/core), with tests next to them, and [AGENTS.md](AGENTS.md) says which file holds what. Good first changes:

- **Another buffer or limit:** change them on the Team page. No code needed. The length of a period changes with its dates, on the Plan page.
- **Another rule for the schedule,** such as who gets a project first: `src/core/schedule.ts`.
- **Another warning:** `src/core/signals.ts`, and its text in `src/ui/parts.tsx`.
- **Estimates and logged time, for high-risk projects:** add the fields to `Issue` in `src/core/model.ts`, read them in your tracker's adapter, and count hours instead of issues in `src/core/progress.ts`. The chart and the expected finish work the same way with hours. Only their labels change, and how much finished work the expected finish waits for.

Change [SPEC.md](SPEC.md) first, then ask your coding agent to make the code match it.

## Wishlist

This tool does what it was built for: it shows the core of the book's process at work. It may keep growing, or it may stay as it is: there is no fixed roadmap, and there are no dates. These features would make it more complete. Each is an open [issue with the label `project`](https://github.com/theendofcoding/plankeeper/labels/project), so this tool can plan its own work:

- **A sign-in of its own,** with your company's account, such as Okta. A public address would then only need HTTPS in front, not something that checks who gets in, and the tool would know who made a change.
- **Intake:** collect ideas for projects, review them, and rank them by value and strategy, with an agent that proposes the order and gives its reasons.
- **Several versions of a plan,** to see what would happen. Jira has them in its Premium plan, as scenarios.
- **Asking an agent** to change the plan, in plain language. Jira's AI can do this for capacity, in the Premium plan, and Linear's agent can update projects.
- **Jira,** and then **Linear,** as two more trackers.

If you need one of these now, [add it to your copy](#make-it-yours).

## Contributing

Read [SPEC.md](SPEC.md) first: the tool stays small on purpose, and its last sections list what is left out. Run `npm run check` before you open a pull request. [AGENTS.md](AGENTS.md) has the conventions, for people and coding agents.

## License

[MIT](LICENSE)
