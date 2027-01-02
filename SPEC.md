# Plankeeper: specification

A small planning and progress tool that sits on top of a tracker (GitHub today, with Jira and Linear on the wishlist). The tracker keeps the issues. This tool keeps the plan, shows progress, and runs the team's weekly review.

It exists to show the process described in _The End of Coding_, and to be copied and adapted.

## The idea in one paragraph

Put the projects in priority order, say about how long each one takes, and choose who does what and when. When you want help, ask the tool to suggest a schedule: every change comes with its reason, and nothing happens until a person accepts it. Then count finished issues, and talk about whatever is late, stuck, or has nobody on it.

## What it is for, and what it is not for

Everything is measured in **duration**: how long a project takes on the calendar, for the people who work on it. There are no estimates in hours, no logged time, and no capacity in percentages.

That is enough for most work. It is **not enough for a project with a firm date and high risk**. Those need a detailed breakdown, estimates, and logged time before anyone commits to the date. The book explains how. A team that needs it should extend its own copy of this tool, which is why the rules, the screens, and the tracker are kept apart. [README.md](README.md) says where to start.

## Concepts

| Concept      | Meaning                                                                                                                                                                                                                     |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Team**     | The people who work together, and a few settings. People stay on the team from one period to the next.                                                                                                                      |
| **Period**   | A planning window for one team, such as a quarter. It has a name, a first day, and a last day. The next one is always there.                                                                                                |
| **Project**  | An outcome with one owner, who answers for it, and the people who work on it, usually one. It has a duration, a start, and an end. It belongs to one period, where it has a place in the priority order, or to the backlog. |
| **Issue**    | One piece of work inside a project: title, description, assignee, status, comments.                                                                                                                                         |
| **Duration** | How many weeks a project takes when nothing goes wrong, for people who run their usual number of projects. A week is five days, Monday to Friday.                                                                           |
| **Buffer**   | Time added to every duration, for what always comes up: a day off, a sick day, an urgent question. 20% unless the team changes it.                                                                                          |
| **Turn**     | A stretch of days when someone looks after support.                                                                                                                                                                         |
| **Source**   | A place in the tracker that has projects and issues, such as a GitHub repository or a Jira space. A person chooses which ones this tool looks at.                                                                           |
| **Done**     | For a project: the people it is for have it, usually customers. Not "the code is merged".                                                                                                                                   |

### What other tools call them

They are called project and issue here, whatever the tracker calls them. There are no types of issues. Only a source has the tracker's own name on screen, such as "repository".

| Here        | GitHub                            | Jira (wishlist)                                                       | Linear (wishlist) |
| ----------- | --------------------------------- | --------------------------------------------------------------------- | ----------------- |
| **Project** | An issue with the label `project` | Epic                                                                  | Project           |
| **Issue**   | A sub-issue of that issue         | Work item, called issue until 2025: a story, a task, a bug, and so on | Issue             |
| **Source**  | Repository                        | Space, called project until 2025                                      | Team              |

GitHub also has Projects: tables and boards that show issues. They are something else, and this tool does not use them.

### Statuses

To do, In progress, Blocked, In review, Done. No others.

### Delivered

A project is delivered when a person says so, never because its last issue closed. When every issue is done, the tool asks: "Do customers have it?"

### Started

A project has started once its start date is today or earlier.

### Firm dates

An end date is a target, unless someone marks it as firm. A firm date changes three things: the project is scheduled before the others, except those with a start that a person has set, the schedule never moves its end date, and the tool warns when its scope grows. When someone moves a firm date, the tool keeps showing the one that was promised, such as "Feb 26, firm (was Jan 6)". To make a new promise, clear the checkbox and set it again.

People count on an end date that is not firm too, once the work has started. So from then on, the tool keeps the end that the project had before someone moved it for the first time, and shows it in the same way: "Jan 22 (was Dec 22)". It also says so when the project is delivered. Before the start, moving dates is planning, and leaves nothing behind. A date that someone changes in the tracker itself leaves nothing behind either.

### Relations

Two projects, or two issues, can have a relation. It lives in the tracker, and nobody has to use this. There are three kinds:

- **Blocked by:** the other one has to be done first.
- **Blocks:** the same relation, seen from the other end.
- **Relates to:** only a link, for who reads it. Both ends show it.

Someone can add and remove each kind on the page of a project and in an issue, with an undo. Two things should never block each other, also not through others, so those that would make such a circle are not offered. Neither are finished ones, except for "relates to". A project and an issue can have a relation in the tracker. The tool shows it, but does not offer it. For "blocked by" and "relates to", it says how many lead to something that is not in this tool. What something blocks outside this tool shows only in the tracker.

What a relation does:

- **Between two projects, "blocked by" has a meaning for the plan:** the project should start after the other one ends. This document also calls that waiting for the other project.
  - A project that is delivered or canceled holds nothing up anymore. Neither does one that this tool does not show.
  - It ends on its end date, or else when its duration and the buffer are over. Once it has started and its pace needs longer, its earliest expected finish counts. While it is not delivered, that is never before today.
  - When the tracker has a circle, there is a warning, and the schedule leaves those projects out, unless a person has set their start.
  - Nothing moves by itself. The tool warns, and a suggested schedule brings the dates in order.
- **Between two issues, nothing else changes.** The card of an issue, and its line on the page of its project, say what still blocks it, until that is done. Its status stays what it was: Blocked is a status that a person sets, for any reason.

## Rules

1. **Every fact lives in one place.** Issues, statuses, assignees, comments, relations, and the owner and dates of a project live in the tracker. Periods, teams, durations, priorities, support turns, and who works on which project live in this tool.
2. **The tool suggests, a person decides.** Anything can be set by hand. The tool warns about it, and never blocks it.
3. **What a person has set stays.** The schedule only moves projects that it placed itself.
4. **The same chart for every project:** finished issues against all issues, over time. The total is always visible, so growing scope is too. It appears on the day the project starts. A dashed line shows the even pace that the end date asks for.
5. **Changes go straight to the tracker**, under the name of the person who made them. On a team server, everyone shares one account.

## The team

People belong to a team, not to a period. Create a team, add its people, and it is ready to plan.

To add someone, type a part of their name, or what else the tracker can find a person by, such as an email address or a username. The search covers everyone who can get an issue in one of the sources, so that an issue and the plan mean the same person. When nobody matches, an admin of a source gets a link to where they can let someone in, when the tracker has a page for it. Only the people who are added are on the team. Before anyone types, it offers people who have a project or an issue and are not on the team yet. Lists of people elsewhere, such as the owner of a project, have everyone on a team and everyone who has a project or an issue. Anyone else can get one in the tracker.

Each person has:

- **Projects at once.** The team has a default, which is two until it changes, and a person can have a number of their own. Executing goes on in parallel with AI, but judging the result does not, so this is a limit on attention. It is a planning setting, and must never be used to compare people.
- **Takes support turns, or not.** Everyone does, until someone takes them out: a new joiner, for example.
- **Time off,** as dates. Only longer absences are worth entering, such as a week or more. The buffer covers the rest.

Someone who leaves the team keeps their name on their projects, finished or not. The tool says which unfinished ones those are, and how many support turns are left, and the plan still shows that person, marked as "Not on the team", until someone else takes over.

### Periods

Nobody has to create a period. There is always a period for today, and one more after the last one that is used. Its dates are what counts: nothing about periods is on the Team page.

- A new team plans by quarter. When less than a quarter of the current one is left, it starts with the next one. The others follow, without a day in between.
- To plan in another rhythm, change the dates of a period. When that makes it longer or shorter than new periods are, a checkbox offers to make those as long. It is off, because ending one period early says nothing about the next ones. Only when a team that has no project in any period yet changes the last day, it is on. Below the dates, the tool shows what the next period will be.
- A length is in whole months when the dates fit that, and in days otherwise. Monday to Friday counts as whole weeks, so that the next periods do not start on other days.
- A period of 3 months that starts with a quarter is named after it, such as "Q1 2027". The others count on from the last name: after "Sprint 9" comes "Sprint 10", and after a quarter comes the next one, or "Cycle 1" when new periods have another length. A first period takes part in that: when it gets shorter, and new ones do too, a name that nobody typed follows.
- A period is stored when something is first saved in it. The unused ones before it are stored with it. Until then, it follows from the one before, so a new length counts at once. Periods that went by unused are left out.
- The name and the last day of a period can be changed. The next period then starts the day after. It keeps its own last day when it is used. The tool says so, and it can be undone. Only the very first period has a first day to change.

### Several teams

Each team has its own people, settings, and periods, so teams can plan in different cycles. Every screen shows one team at a time. The backlog is shared: any team can take a project from it. The same person can be on two teams, and the projects, turns, and time off of both count. When the teams have different limits, planning follows the limit of the team that plans, and support pauses a project by the limit of the team it belongs to.

## Sources

A new copy starts by connecting a source. More can be added at any time, and all teams share them. The projects of every source are in one backlog, so a team can plan work from several.

- **A project lives in one source, and its issues can be in any.** That is how one project covers work in several repositories: each issue stays where its code is, and the project counts all of them. A source that is not chosen can still have issues of a project that is.
- **With more than one source,** a new project asks where to create it. It offers the last choice for that team in that browser, or else the source with most of the team's projects. A new issue goes where its project is, and a support issue where most of the team's projects are, unless someone chooses another place. With one source, nothing asks, but a new project still shows it when the team has hidden projects, because it may not be the usual one. Whenever a new project shows it, the message afterwards names it too.
- **Removing a source** hides its projects, with their issues, and changes nothing in the tracker. When some of them are on a plan and not finished, a warning comes first: which projects of which teams it hides, and who will look less busy than they are. It stays on the page as removed for as long as a current or later plan has projects from it. Until someone adds the source again, the plan, the board, the project page, and the suggested schedule say how many projects on the plan are hidden, and why, and nobody on one of them counts as free for a project. Support turns do not take it into account. The same goes for a source that cannot be read. An issue there that belongs to a project of another source stays, because the progress of that project would be wrong without it. The teams, their people, and the plan of the hidden projects are kept, and all of it is back when someone adds the source again. Its support issues leave the board too. Without any source, there is only the search for one.
- **A source that is gone,** or closed to the person who looks, is marked. The others go on.
- **Giving work to someone without access** to the source of the issue or project is refused, and an issue stays where it was. An admin gets a link to give them access, when the source is one of the chosen ones.

Sources are all from one tracker for now. A project knows its source, so that several trackers at once stay possible.

## The plan

A period has one list of projects, in priority order. A person changes the order by dragging a number, with its arrow keys, or on the project page. A project that joins the period goes last, also after projects that are hidden because their source was removed.

There is one timeline, which can be grouped in two ways: **by priority**, with a row for each project, or **by person**, with a row for each person, their projects, support turns, and time off. The first row there has the projects that nobody is on yet.

A duration is in weeks on the calendar, for someone who also has their other projects. The time a project needs is its duration plus the buffer, in working days, rounded up. Days when everyone on it is off do not count, so they push the end back. On the timeline, the buffer is the striped end of the bar. It is never longer than the real buffer: when the dates leave more time than the project needs, the rest looks planned, because nobody said that it is slack. A red edge means that the project is likely late, and an amber one that it needs attention.

An end date never moves on its own. An empty one is filled in when someone gives the project a start or a duration on its page, or moves a started one to a period, and that can be undone. It gets the planned end, also when its pace needs longer: the expected finish next to it says so. When the planned end is already over, a message asks for a date instead. When a project moves to a period without a duration, the message says so and leads to that field. In a period, a project without a duration and an end asks how many weeks it takes, right where the end date would be. When its pace misses the end date, or there is none, its page shows the expected finish right below that field. When the duration, the start, or someone's time off changes, the project page shows the new end, with a button to use it. An end that comes from this button counts as the tool's suggestion, so a later schedule may still move it. The page shows no new end for a firm date, when that end is already over, or when the expected finish is later than that end. Then, unless the date is firm, the button offers the later end of the expected finish instead.

When someone moves the start past the end, or the end before the start, the other date is wrong, so the tool empties it and says so. This can be undone. When a new start does that to an end that is not firm, and the duration is known, the planned end takes its place. A project without an end date is no longer firm.

When a project that has not started moves to another period, or to the backlog, the dates and the person that the tool had suggested are taken away. What a person has set comes along, except for dates that are not in the new period. An end after it stays when the start is in it. When dates are taken away by a move to another period, the tool says that the project has to be planned again. When one project moves and only its end is gone, it asks for another end date. A project can be moved from its page and, until it is delivered, from the menu of its row in the plan by priority. Dragging its number to the backlog, below the plan, moves it there too.

**A second person rarely halves the time,** so the tool does not guess. When someone joins a project, a person decides whether the duration changes.

A project of another period that goes on during this one is named below the rows by priority. By person, it is on the rows of its people, because they are busy with it.

When a period ends, its undelivered projects show on the Plan screen of current and coming periods, under "Not finished in earlier periods" with their progress and signals, until someone brings them into a period or marks them as delivered. The period that is over keeps count of them: its summary says "1 of 9 projects delivered" and "8 not finished", also how many of them moved on, and a list says where those are now. In its new period, a project says which one it came from.

### Moving a project on the timeline

A person can drag a bar to other dates, pull its left edge to change only the start or its right edge to change only the end, or, by person, drop it on someone else's row. The arrow keys do the same: left and right move it, with Alt they change only the start, with Shift only the end, and up and down change the person. Enter keeps the move, and so does leaving the bar. Escape cancels it.

- While the bar moves, a label shows the new dates, how many working days earlier or later that is, and who gets the project. It warns when someone would have too many projects at once, or is off during those dates, when another project would wait for support, when the dates leave less time than the project needs, and when it, or a project that waits for it, would start too early. An outline stays at the old place. Meanwhile, the last message is hidden, so that it covers no row. Nothing is saved before the bar is dropped, and then it can be undone.
- Starts and ends are always working days, and neither can cross the other.
- Work that has started can move too: it may have started on another day than planned, or stopped for something else. When the start goes past today, in either direction, the label and the message say that the project now counts as started, or no longer does.
- An edge that is beyond the timeline goes to the pointer when it is pulled into view.
- Dropping it on another row keeps its dates, unless it also moved well to the side. A project that had no start gets working days. A small slip of the hand changes nothing.
- What a person has moved counts as set by them, so a later schedule leaves it there. When they have not set the end, it follows from the duration and the buffer. When they have, it moves along, and keeps the same number of working days. Pulling the start leaves the end where it is, or lets it follow from the duration when there is none.
- Dropping it on someone's row replaces the person of the row that it came from. Anyone else on the project stays.
- A project with a duration but no start waits as a dashed bar: right before its end date, or else on the next working day, or the first one of the period if that is later, and after the projects it waits for, when those have an end in time. It is planned once someone moves it, or gives it to someone. It has no bar when no working day is left before its end date. Without a duration, the timeline asks for it.
- When it would end after the period, the label and the message say so.
- An overdue bar is drawn up to today, because it still keeps people busy, but moving all of it counts from its real end. Pulling its end starts from today.
- A project of another period or team shows on a person's row, because it keeps them busy, but can only be moved in its own plan.

With a finger, dragging would get in the way of scrolling. The project page has the same dates, people, and priority as fields. A new start also fills in the end, when there is none. A new date there saves when someone leaves the field. One from the calendar also saves after a short pause, but not one that someone types, because it can be half of a date, and not one that would empty the other date. A message shows the old one, and can be undone. It also says when someone now has too many projects at once.

### When is a person busy with a project?

From its start to its end, to the day it was delivered, or to today if it is overdue. Without an end date, the end comes from its duration, or it is the end of its period if there is no duration. Without a start date, or in the backlog, it keeps nobody busy.

A support turn takes the place of one project while it lasts. If that leaves too few for all of their projects, the lowest ones in the priority list pause until the turn is over. A project from an earlier period comes before those of a later one. Those days do not count for them, like days off, so their ends move back. The timeline, the schedule, the end that the project page offers, the striped buffer, and the “Short of time” signal all follow this, also for a project without an end date.

## Suggest a schedule

A button on the Plan screen. It lists what would change, with a reason for each change and what it was before, what does not fit, and what stays because someone set it by hand. "Use this schedule" applies all of it, and can be undone. For a project that was set by hand, "Let the tool plan this project" shows what the tool would do with it, which also counts only once someone uses the schedule. A project opened from the list has a way back to the suggestion, worked out anew, and so does Back. What someone let the tool choose there stays that way, unless they set something else for that project. It is a simple rule that anyone can follow by hand, not an optimizer.

**What stays as it is:**

- Projects that have started, or are delivered, except that a started one without an end date gets one, unless all of its issues are done. A suggestion never starts today: the earliest is the next working day, or the first one of the period if that is later.
- Dates and people that a person has set, here or in the tracker. The tool remembers what it suggested. If the project has something else now, a person chose it. To let the tool choose again, clear the field, or use the button in the list of projects that were set by hand.
- The end date of a project, once it is firm.
- Support turns that already have enough people. If one of them is off, or left the rotation, the plan says so, and a person decides. Only someone who left the team is replaced.

**What it does, in this order:**

1. **Support turns.** Each turn that is not over and misses someone gets the person with the fewest turns in this period. Between equals, it takes someone who has room, then someone without a turn right before or after, then the one whose last turn is longest ago, earlier periods included, then the order of the team. It leaves out people who are not in the rotation, who are off for three working days or more of what is left of the turn (or for all of it, when it is shorter), or who are on support for another team then. A shorter absence is only mentioned. When a turn leaves a project without a place, or without the time it needs, or pushes it out of the period, or makes a started one late, the tool gives that turn to someone else if it can, and keeps that when more of the plan works out. If someone gets two or more turns in a row, it says so, because that is a lot to ask, and what speaks against each of the others in the rotation, with the project that would pause or miss time. It does not when there is nobody else.
2. **Projects,** one at a time: first those with a start that a person has set (and among them, those with people set too), then those with a firm date, then the others, each in priority order. The projects that one waits for get their place right before it, also when they are lower in the list. Those that a project with a start set by a person waits for come after the firm dates and before the others, so that they can end before that start. This holds also when it does not help in the end, because the work that others wait for has to happen first. When that puts one before a more important project, the reason says so.
   - **Who:** the people that a person has put on it. Otherwise its owner, if they are on the team. Otherwise the one person who can finish it first or, when a person has set the end, who has the most of the time it needs. Someone who is on a hidden project comes after everyone else who has the time, because they may have less room than it seems, unless the tool had already chosen them. Between equals, it is the one who was suggested before, then the one with the fewest projects while this period lasts, also from earlier ones, then someone without a support turn during it, then the order of the team. The owner never changes.
   - **When:** the earliest start with enough room, up to an end inside the period. A project that is longer than a whole period would never fit, so it may go on in the next one. A date that a person has set can take it past that end.
   - **After the projects it waits for:** it starts on the first working day after the last of them ends, or later. The reason names that project when it is what holds this one back. A start that a person has set stays, and the tool warns when it is too early.
   - **With only a start,** the tool fills in the end. If the people are set too, it does so even without room: that was a person's choice, and the timeline warns about it.
   - **With only an end,** the project starts as late as its duration and buffer allow, so that it does not keep someone busy for longer than needed. If there is no room then, it starts at the first day with room, and the tool says how much of the time or the buffer is missing.
   - **Room** means that everyone on it stays within their number of projects on every working day, from the start to the end.

A project can pause for one that gets its place later, so the tool goes through the list again until nothing moves. Suggesting again, without any change in between, then changes nothing. Rarely, a plan never settles: one with a date set by hand, or one with support turns where a project waits for a less important one. The project page then offers another end for one of its projects.

**What does not fit** is listed with the reason: it has no duration, the team has no people, it is longer than what is left of the period, or nobody has room for it. Or it waits for a project that has no end yet, that ends too late for anyone, or that waits for it in turn. When someone with more time could still do it after that one, the reason is that nobody has room, and it also says until when it waits. The name of that project leads to its page, and the button to move it to the next period is there unless they wait for each other, or the other one only needs an end date. When it would fit without the time off or the support turns of the people it was tried with, it says when those are. When it was tried with the whole team, it only says that it would fit without them. When it was tried with someone in particular, it names the projects they have in that time, unless only their time off is in the way. A turn takes the place of one project, so it also says whether this schedule put them there, with a button to choose who is on that turn. A button moves it to the next period. The same goes for a turn that nobody can take. If the tool had placed the project earlier, it proposes to take away what it had filled in: the dates, and the person. The options are the usual ones: put it higher in the list, choose someone else, add a person and shorten the duration, make it smaller, or leave it for later.

**Started projects without anyone on them** are listed first. The owner is not always who does the work, so the tool does not guess, but until someone says who does, that person looks free.

**Started projects without a duration or an end date** come next, unless all of their issues are done. Nothing says when they end, so the schedule cannot give them an end date, and keeps their people busy with them until the period ends. Their links go to the duration. With a duration, the schedule proposes the end that follows from the start, the duration, and the buffer.

**Projects that take longer than planned** follow, because their people look free too early. Their end date has passed or, without one, their duration and buffer are used up. Or, at their pace, the earliest finish is after their end. One that finishes before this period starts is left out. Give them a new end date before you use the schedule: their links go to that field.

**What does not work out** comes next: projects of the period that the schedule leaves as they are, because they have started or a person has set them, but whose dates leave too little time, that have not started and have something wrong with a project they wait for (the same as in the warning below), or that give someone too many projects at once. When support takes that time, it names the turn, with the same button. For the ones that a person has set, the tool can choose instead, also when the schedule fills in the rest, or finds no room for it. When the schedule itself places a project on someone's hand-set start or person, and that is one too many, it says so at that project.

**Support turns to check** have someone who is off by now, and the schedule leaves those as they are. Or the schedule gives someone two or more turns in a row. Each one leads to its field, and from there back to the suggestion.

**Started work that pauses** is listed when a new support turn, or a new project above it, leaves no room for it. It says from when to when, for each time it pauses, and whether that makes the project late. The support turn leads to its field. When only one of the people on a shared project has no room, it says who, and who from the team goes on with it.

**Projects that only people who left the team are on** are listed too, if a person had chosen them or the work has started. They stay as they are until a person chooses someone else.

## Support rotation

A team has two settings: how many people take support at the same time (one, or zero for no rotation), and how many weeks a turn lasts (two). A team without a rotation lets the buffer cover support, so support is never counted twice. That only works when support is rare. When only one person can take turns, the plan and the suggested schedule say that a rotation takes room from all of their projects, and lead to the setting. The schedule says it next to the projects that do not fit, when support is the reason. Turns that were already filled stop counting when the rotation is turned off.

A person's turn counts from its first day, also when they are put on it halfway. Turns follow each other from the first day of the period. One is shorter when the period ends, or when the next one already has its dates. A turn that someone is on keeps its dates when the period gets longer. Changing how long a turn lasts, turning the rotation off, or moving the first day of a period removes the turns that have not started yet, so that they can be filled again. Ending the period earlier removes the turns after its new end, and shortens one that crosses it. This can be undone.

Anyone on the team can be put on a turn by hand. The tool warns, without blocking, when that person is not on the team, is not in the rotation, or is off for that long during the turn. It also says when one of their projects has to pause, or when they have no time for one that others are on too.

### Support issues

Some work comes in and belongs to no project: a question, a complaint, a small repair. In the tracker, those are the issues with the label `support` that are in no project, also not in one of a source that is not here. Those that are done leave after two weeks, as on the board, and then only the tracker has them. An issue without a project and without that label is not work that this tool knows about.

- They are not a project: no end date, no progress, no place in the priority list.
- On the board, they have a row at the top, called "Support", because they interrupt everything else. It says who is on support now, and until when. It has the same five columns, and a card works as any other.
- Without any support issue, there is no row. A new issue can be one: in the list of projects, it is the choice "None (support)".
- An issue that someone has is on the boards of their teams. One that nobody has, or someone without a team, is on the board of every team with a rotation. A team without one does not see those, and cannot add any.
- In an issue, the field "Project" gives it to a project when it turns out to be more than support, and back, with an undo. Once it has the label, it keeps it. What is in a source that nobody chose cannot become support, because it would be out of sight. The message says what an issue does to the expected finish of its new project, or that it was the last open one of the one before. An issue that goes from one project to another uses the same field.
- The board of chosen projects leaves them out. That of some people has what they have.

## History of the plan

A plan changes, and after a few weeks nobody remembers what it was, or why. So the tool keeps what the plan said about each project at the end of every day on which it changed: its period, its place in the priorities, its dates, its people, its issues, and whether it was delivered or canceled.

- It starts on the first day that someone opens the tool with a project in a period. What came before is not known, so the plan of that day is where it begins.
- A project comes in once it is in a period. In the backlog, it is only an idea.
- Only the end of the day counts. What someone changed and took back on the same day is not a change.
- Every change of a date counts, also before the work starts, because that moves the plan too. The first end date on the page of a project stays as it is: it is about a promise, and only begins with the start.
- What someone changes in the tracker, such as a new issue, is found when someone next opens the tool, and is kept under that day.
- Each change has a place for a short reason. Nobody has to give one.
- It says what changed, and when, but not who did it. On a server, everyone uses one account of the tracker, and a history with names reads as a list of who to blame.
- It is kept as long as the plan, with the plan, and it is small: a few hundred characters for each change, or about two thousand for a project with a hundred issues.
- When a source is removed, or cannot be read, nobody knows what became of its projects. They stay as they were, and are not canceled.

A project that only got another place because others moved past it did not change. One that was deleted, or that is not a project anymore in the tracker, counts as canceled.

## Report

People outside the team ask what changed since last time, why a date moved, and what is needed from them. The report answers that on one page, for a period and since a day, so that nobody has to write it by hand.

- It starts with how the period is going today: how many projects are delivered, need a decision, have a problem that the team can solve, are on track, and so on. Each project counts once. For a period that is over, it is what was delivered, what was not, and what moved on. What earlier periods did not finish has a sentence of its own.
- **Needs a decision** has the projects with a signal that changes the promise: late or at risk, ends after the period, blocked by another project, without anyone, or with many more issues than at its start. A blocked issue, a week in which nothing moved, or someone with too little time is for the team to solve.
- **Delivered, planned, moved, added,** and **stopped or moved out** come from the history, and the chosen day counts too. Each project is in one of them, and one that came into the period with another end is under "Added". "Planned" is a project that got its first dates, and "Moved" is another start, end, or place in the priorities, or that something is open again after it was delivered. What happened to the projects that an earlier period did not finish is there too, unless they went to another period than the one of the report. What was delivered before a period ended is only in the report of that period. Who works on what, and how the work is cut into issues, is left out.
- A delivery is next to the end date that people counted on first. One that met a later date was not "as planned", unless someone made that date firm: then it is the new promise.
- It has the reasons that someone gave for the changes it tells. The field for a reason says so, because a reason can be private. A day has one reason, so the report can also show one that was about the people, when the dates changed on the same day.
- The title of each project leads to its page, which has its history. One that is not here anymore leads to "What changed" of the period that had it.
- When a source was removed or cannot be read, the report says how many projects it does not count.
- **It never says anything about one person,** not even who works on something. A report with names gets read as a list of who did well. Only a reason can have a name in it, when someone wrote one.
- One button copies it, as a formatted text for an email or a document, and as plain text. The links stay behind, because most readers cannot open this tool. When a browser refuses to copy, the page selects the text instead, with its links. The same text is enough for an agent that writes a shorter or a friendlier one, but nobody needs an agent to send it.

## Signals

A signal gives the number behind it where there is one, such as "Likely late, Feb 20 at best" or "Grew from 6 to 8 issues". Which issues those are is in the list of changes below the chart on the project page.

Only active projects have signals: started, and not delivered. The last three also show before a project starts, because that is the best moment to act on them. So does "Nobody on it", when everyone on the project has left the team.

| Signal                         | Shown when                                                                                                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Likely late**                | Even the faster of the two paces below misses the end date, or the end date has passed.                                                                                                                                                     |
| **Date at risk**               | Only the slower pace misses the end date.                                                                                                                                                                                                   |
| **Slow start**                 | There is no pace yet, after 14 days or half of the planned time, and the share of finished issues is less than half of what an even pace asks for.                                                                                          |
| **Nobody on it**               | No one from the team works on it. Not when the team has no people yet.                                                                                                                                                                      |
| **Stalled**                    | The project has started, has issues left or none at all, and none was added or moved for 7 days.                                                                                                                                            |
| **Scope grew**                 | The date is firm, and there are at least 20% more issues than on the day after the project started. Other projects are broken down as they go, so growth is expected.                                                                       |
| **Blocked**                    | At least one issue is blocked.                                                                                                                                                                                                              |
| **Short of time**              | Its dates leave at least half a week less than its duration, without the buffer, days off, and pauses for support, such as "Needs 4 weeks, but its dates leave only 2.2 because of time off and support". Not once the end date has passed. |
| **Ends after the period**      | Its end date is later than the last day of its period, while that lasts.                                                                                                                                                                    |
| **Blocked by another project** | It has a start, and a project it waits for ends later, has no end date, or is not delivered when it starts. Or it waits for itself, through others.                                                                                         |

The expected finish is a range built from two paces: since the project started, and over the last 14 days. Days from now on when nobody can work on the project, because everyone on it is off or support pauses it, make it later, and its page says how many there are. When only some of its people are off, or have no time for it during support, the pace does not know that, and the page says so. It appears only after 14 days and 3 finished issues. Before that, the page and the plan show an estimate: the share of the issues that is left, times the duration with its buffer (or the time between the dates, without a duration), counted from today. This estimate warns about nothing, because it says nothing about the real pace. The plan calls these projects "too early to tell". Without a duration and an end date, there is no estimate either, and the page says what is missing.

**Added work moves the expected finish, and the tool says so.** The message after adding an issue has the old and the new expected finish when they differ, and whether the new one is after the end date. An early estimate says when, without that warning. The page of the project keeps saying when it would be finished without the open issues that were added in the last 14 days, as long as others are left. Those of its first two days do not count, because the project started with them. Every issue counts as one, so a large one moves the date more when it is added as its parts.

By person, the timeline has two signals about people, from today to the end of the period:

- **No project:** 7 days or more without a project, a support turn, or time off. In the last days of a period, someone who is free today still shows, unless something starts within 7 days. The timeline draws every such stretch, and the text names the first two. If the person is on a project without a start date, it says that instead. When one of their projects needs longer than planned, it says so too, with or without a gap, because the time after it is not really free. It also says when someone is off for three working days or more of their support turn, and when support leaves them no time for a project that others go on with.
- **Too much at once:** more projects than the person's number on any working day. A support turn does not count here, because a project pauses for it.

**Blocked by another project** says what is wrong: "Starts before “Search” ends, Mar 20" (or "Mar 20 at best", when that day comes from its pace and not from its end date), "Blocked by “Search”, which has no end date", "Started before “Search” was delivered", or "Blocked by “Search”, and blocks it too". With several, the one that ends last counts, because starting after that one is enough.

## Screens

1. **Plan.** First, how the period is going. Each project counts once, in the first group that fits: delivered, late or likely late, needs attention (any other signal), every issue done, not planned yet (without a start), without an end date, not started yet, on track, or too early to tell. A project is only on track when its pace says so. What was not finished in earlier periods is counted at the end. When a support turn has nobody, the plan says from when, and when someone is off for three working days or more of their turn, it says that too. Both lead to the turn. When someone has too many projects at once, it says who, or how many people, and leads to the row of the first one. Once a period is over, it only says what was delivered and what was not. One button brings all of that to the top of the period, started work first. A period that is over has no way to add projects, and leads to the one where the rest waits. Then the timeline, by priority or by person, with a line for today and a legend. The strip at the bottom of a bar is its share of finished issues. A bar that began before the period has a torn edge. Pointing at a bar, or going to it with the keys, shows its full name, dates, and signals, what it waits for while it has no start, and how to move it. The legend only has the marks that are on screen. A narrow screen has the names above the bars instead, and there a name takes a second line when it needs one. By priority, every active project also says when it is expected to be finished, at its own pace or at the planned one, unless a signal already does, or that there is no forecast yet. One that support pauses says until when, or from when to when, there and on its page. It leaves out the end of the pause when the project is over before that. Once all of them are done, the project asks whether customers have it. By priority, delivered projects sit below, with how many days before or after their end date that was. By person, the support turns do. Then come unfinished projects from earlier periods, and the backlog. Arrows next to the name go to the period before and after. While the team has no people, the plan leads to adding some, and has no schedule to suggest.
2. **Team.** Who is on the team, with a way to add, edit, and remove people. Below, each with what it does: the name of the team, the default for projects at once and who has another number, the buffer, and the support rotation. The name of a person in the plan opens the same fields.
3. **Project.** Its progress, end date, and expected finish, and how it is doing, also when nothing is wrong. Then the progress chart, with a list of the issues that were added, finished, and reopened on each day, its description, the issues, its relations, what changed in its plan by day with the reasons, its comments, the people and whether they have room until it is finished (its end, or its earliest expected finish when that is later), or by when each of them could finish it when it has no start yet, unless what it waits for ends too late for anyone, or has no end (less than a week between two full stretches is not room), who has open issues in it, the priority, the duration, and the dates. Arrows go to the project before and after it in the priority order, so that a team can go through them one by one, and go on after delivering one. Delivering says how many issues are still open. The day a project was delivered can be corrected.
4. **Board.** Support issues in a row of their own, above the projects, or first in To do without rows (see "Support rotation"). Then issues by status, for one project or all active ones, also those in the backlog that someone has started, and for everyone, some people, or the issues that nobody has. Started issues, and those finished lately, also show when their project has not started yet, or was delivered. The row of one that has not started says so, and so does the message when an issue goes back to To do there and leaves the board. The board of some people also has their issues to do in projects that start later, last and with that date. A card has the key of its issue, because people use it in talks and in code. A card cannot be dropped in its own column. The most important project comes first: those of an earlier period, then by priority, and the backlog last. Where all five columns fit, their names stay on screen while the page scrolls, and so does that of the project whose row goes on. Four controls say what is on the board. **Person** and **Project** filter the issues, each by one or more, and are part of the link. Their lists stay open while someone chooses, and the whole choice is one step for Back. A project that someone chose has a row with all its issues to do, also before it starts. **Group by project** gives each project a row of its own, with its progress and its first signal, and is on to begin with. A folded row says how many issues it hides, and how many of them are blocked. A new issue unfolds its row, and shows all of it. On the board of some people, and where one column shows at a time, no row is folded, and on that of some people, a blocked issue of someone else is left out of the signals. The board of one project has its progress and its signals below the lists, except the blocked issues, because they have a column. **Hide done** takes the whole Done column away, and the projects that have nothing else. An issue can still be finished, with its status. Both choices, and the rows that someone folded, stay in that person's browser. In a row, a card only goes to another column, because it stays with its project. The names of the columns take it from anywhere. A row with more than six issues to do shows the first five, and the rest on request, so that a large project does not push the next one away. The keyboard goes on at the first issue of the rest. Without filters, an active project has a row also when there is nothing to show in it. A screen too narrow for five columns shows one at a time, and each column names the projects inside it. There, the board of some people opens on what they are doing, and the one of a project on what is blocked. Moving a card changes its status. That shows at once, with a message to undo it. When the tracker refuses, it goes back. After a move to Blocked, the message has a link to say why. When nobody has an issue that starts, it has one to say who. An empty To do column of a person, or a board without any of their issues, leads to the issues without an assignee. The board of some people says when they are on support or off today. What moves out of To do on the issues without an assignee, when someone came there from their own board, goes to that person. After the last issue of a project, it asks whether customers have it. A comment that was typed but not sent is kept, and closing its issue says so. Arrows go from person to person, for a stand-up, and the board remembers whose issues it showed, also after that person looked at the issues that nobody has. Opening it allows editing. A click outside closes it, as in every dialog that saves by itself. The issues to do of a project are in the order of the tracker. Then the issue that has waited longest in a column is on top, except in Done, where the newest is. A started issue that nobody has stands out. A blocked issue says for how long, from the first day. An issue that another one still blocks says which. Any other started one does after 7 days in one status. With several projects on the board, finished issues leave after 14 days. With nothing in progress, it leads to the plan.
5. **What changed.** The plan of a period now, next to what it was before an earlier day: a week ago to begin with, and any day since the history began. What changed on that day counts too, so that someone who looks every week misses nothing. It counts what was delivered, added, moved out, and canceled. Then each project that changed, in the order of now, with the old value crossed out before the new one, and the reasons with their days. Those that left the period come last, and those that did not change are folded. It says how many projects are hidden because their source was removed or cannot be read. The day is part of the link.
6. **Report.** The same as a text, for someone outside the team. See "Report".
7. **Sources.** Which ones there are, each with its number of projects and, for an admin, a link to manage access, with a way to add and remove one. It says what counts as a project there. The search first offers the ones with the latest work.

Colors follow the device, until someone chooses light or dark at the top right. Their browser remembers it.

### An issue

An issue opens on top of the screen it was opened from, and closing it goes back there, also when that was another issue. One button gives it the whole page. Its link is the same in both, and someone who opens that link elsewhere gets the whole page. On the board, a click with Ctrl or Cmd opens it in a new tab.

The logo of the tracker, the key, and an arrow are one link to its page in the tracker, when the tracker has one. The project of an issue is a field with its status and its assignee, with a link to open it. It offers the projects that are not finished, those of this team and of the backlog first. Its relations are between its description and its comments.

**An issue or a project that nobody needs anymore has two ways out,** in the menu with three dots at its top. Both lead to the screen that an issue was opened from, or else to its project, for support to the board, and for a project to the plan. It leaves the screen at once, also with a slow tracker. When that could not be saved, it comes back, with a message that names it and leads to it. The message for an issue says what that does to the expected finish of its project, or that it was the last open one.

- **Cancel** keeps it in the tracker, takes it out of this tool, and can be undone. One that is done has nothing left to cancel. The issues of a canceled project stay in the tracker as they were, and this tool leaves them out too.
- **Delete** is for good, and asks first, in a window of its own that starts on “Keep it”. It is only there for someone whom the tracker lets do that. The issues of a deleted project stay in the tracker.

A project has a description and comments on its page, which work like those of an issue. That page has a lot more on it, so a long text there shows its start, and “Show more” the rest.

The description and the comments are formatted: bold, italic, code, links, headings, lists, numbered lists, checklists, quotes, blocks of code, and images. The editor shows a text as it will look, and its tools appear with the first click. Someone who types Markdown, or pastes several lines of it, gets the formatting too. An image can be chosen, pasted, or dropped.

- **Every tracker gets its own format.** Between the screens and an adapter, a text is Markdown. GitHub and Linear keep it as it is. An adapter for Jira has to turn it into Jira's format, and back. So the editor only has what all three know.
- **It never changes what it does not know.** A text that would not come out of the editor as it went in, such as one with a footnote or a folded part, is edited as Markdown. There, an image can only be written as Markdown too.
- **The title saves when someone leaves it,** and Escape takes back what was typed. The description saves with its button, like a comment, or with Ctrl+Enter or Cmd+Enter.
- **The items of a checklist can be checked without the editor,** in the description and in comments, also in those of others when the tracker allows that. That changes the sign of the item, and nothing else in the text. A list with numbers, or with other items between the checks, has no boxes here, because not every tracker knows those.
- **An "@" tags someone.** It opens a list of people, first those of the team, then everyone else with work here, and whoever the tracker finds by what someone types. The arrows and Enter choose one, and Escape closes the list. The text gets their handle, such as `@ana`, and the tracker tells them. A tag stands out in a text when the tracker knows the person. A text that is edited as Markdown has no list.
- **A click on a tag, or on who wrote a comment, shows who that is:** their picture, handle, and teams, whether they are off or on support today, how many started issues they have, with a list that opens, and the links to their board and to their page in the tracker. Closing an issue that was opened from another one leads back to that one. Someone without any work here only has what the tracker knows. A bot has no card.
- **What was typed is not lost.** Closing an issue with a comment or a description that is not saved says so, with a way back, and the text is still there until the page is closed. So is a new issue that was not added, unless someone is writing the next one by the time that its save fails. The page asks before it closes with such a text in a field.
- The hidden notes of a template (`<!-- like this -->`) show in the editor, and not to a reader.
- **A long text scrolls in its editor,** so that what is below it stays in reach.
- An image opens in a new tab with a click, in its full size.
- **Cancel can be undone,** so it does not ask a second question. That includes a new comment.
- An image from another website loads from there, in the browser of the reader.
- **People change only their own comments,** apart from the items of a checklist. On the server of a team, everyone uses one account, so every comment written here counts as their own. An image can be added to a new comment and to the description, but not to a comment that is already there.
- **A new issue has a window of its own,** the same one on the board and on the page of a project. For a known project, a title and Enter are enough. The rest, such as the description, is optional. “Add another” keeps the window open for the next one. When only the description cannot be saved, the issue is there, and the text waits in it.

**The newest comment comes first,** right below the field for a new one, as in Jira. Most people open an issue to see what is new, and this tool is where they look first. The price is that a long conversation reads from the bottom up, and in another order than in GitHub. Five show at first, and a button loads the ones before them, twenty at a time.

An issue says when it was added, and a comment when it was written, with the day and the time, in the time zone of the reader. Comments load when an issue opens, and every minute while it is in sight.

The top of every screen has the choice of team, which also creates a new one, and the three main screens: Plan, Board, and Team. On the right is a link to Sources, because all teams share them. It says when one cannot be read.

A change that can be undone shows a message with an Undo button. Outside a text field, Ctrl+Z or Cmd+Z does the same while the message is there. It leaves after 20 seconds, or after 6 when there is nothing to do in it. A message about a change that could not be saved stays until someone closes it, or makes another change. A tab that closes before everything is saved asks first. For a whole schedule it stays until someone closes it, or until the next change, because the team looks at the timeline first.

### Links

Every page has its own link, so that back, forward, bookmarks, and shared links work: each period in each grouping, each team, each board with its filters, each project, each issue, and the sources. A new page starts at its top, and back and forward keep the place on the page. A link is a `#` with letters, digits, and hyphens only, because that is all a Claude artifact passes on. It is made of ids, so renaming a team, a period, or a repository does not break it. Two hyphens separate a board from its people, as in `#board-core--person-2--person-4`, and three come before its projects. A link to a period that is gone opens the team's period of today.

## Architecture

- **Core:** plain TypeScript with no dependency on React, Claude, or any tracker. Holds the concepts, the schedule, progress, and signals. Tested.
- **Three interfaces:** `Tracker` (issues and projects), `SourceStore` (which sources there are), and `PlanStore` (teams, periods, and the plan of each project). Everything outside the core goes through them.
- **Adapters:** sample data, and GitHub for `npm run dev` and `npm start`. Not written yet: Jira through a Claude connector, with the plan in the artifact's database. Others later. One copy uses one tracker.
- **Screens:** React. They only know the core and the three interfaces.

| Where it runs                                | Tracker                                 | Plan                                       |
| -------------------------------------------- | --------------------------------------- | ------------------------------------------ |
| Public demo, or a Claude artifact today      | Sample data                             | Memory, reset on reload                    |
| Your computer, with `npm run dev`            | GitHub, through its `gh` program        | Files                                      |
| A private server of a team, with `npm start` | The same, with one account for everyone | Files on the server, one plan for everyone |
| Claude artifact (not written yet)            | The viewer's own Jira connection        | The artifact's database                    |

The tool has no sign-in. One is on the wishlist. Today, who may open it is up to what it runs behind: the artifact, or the private network or proxy of a team. So the server only listens on its own computer unless someone says otherwise. No other website can show the page of that server inside its own. README.md says what a team needs around it.

### What a tracker has to offer

The `Tracker` interface was checked, on paper, against Jira, Linear, and GitHub. It asks for no more than all three have:

- A project and an issue have an id that never changes, for plans and links, and a key that people know, such as `DEMO-101`. In a tracker without such a key, the adapter picks what to show.
- The chart needs only two days for each issue: when it was added, and when it was done. "Stalled" and the days an issue has waited also use the last change of status.
- Comments are loaded for one issue or project at a time, the newest ones first.
- An issue and a project can be canceled, which a person can take back, and some people can delete one.
- A project and an issue can have the address of their page in the tracker.
- A project belongs to a source, and can have issues in others.
- Two projects, or two issues, can have a relation: GitHub, Jira, and Linear all have "blocked by" and "relates to".
- In a text, "@" and a handle tag someone. GitHub reads that as it is. An adapter for Jira or Linear has to turn it into the tag of its tracker, and back.
- People are found by a text. The adapter says what kind, such as a name, an email address, or a username. The name of someone without any work in the tracker is kept with the plan, as it was when they were added.

GitHub came first, because it was the quickest to try. Jira is next: the documentation of its connector lists a way to read the history of an issue.

### GitHub

A source is a repository. A project is an issue with the label `project`, and its issues are its sub-issues, in any repository. An issue with the label `support`, in one of the sources and in no project, is a support issue. A sub-issue of a canceled project is not one. A label works in every account, and the tool adds the ones it needs.

The search for a repository covers the hundred with the latest work, and leaves out those whose issues a person cannot change. Any other one is found by its whole name, or the address of its page. The key of an issue is `#12`, or `shop#12` when there are several repositories.

| Here            | From GitHub                                                          | A move sets                                                    |
| --------------- | -------------------------------------------------------------------- | -------------------------------------------------------------- |
| **To do**       | Any other open issue, such as one in the category Backlog or Planned | Todo                                                           |
| **In progress** | Open, in the category Started, and none of the next two              | In progress                                                    |
| **Blocked**     | Open, with the label `blocked`, whatever its status is               | The label, and In progress when it was closed or had no status |
| **In review**   | Open, in the category Started, with "review" in the status's name    | In review                                                      |
| **Done**        | Closed                                                               | Done, which closes it                                          |

Issues closed as not planned, or as duplicates, are left out. Canceling closes one as not planned, and the undo gives it back the status it had. GitHub lets only some people delete an issue, such as the admins of its repository.

The names on the right are those that every repository has today. The tool looks for the category, and only for the word "review" in a name, so a status that a team adds or renames has a place here too. When a repository has none that fits, the move is not saved, and a message says which status is missing.

A move sets the first GitHub status that fits, or the one the issue had before, when it goes back while the page is still open. So the undo of a move also brings back a status such as Backlog. A blocked issue keeps its status.

**GitHub does not tell when a status changed.** It only has the status of now, and when an issue was closed. So this tool keeps the last status it saw of each issue. When it sees another one, it records the change on the day the issue was last changed:

- That day is right, also when the tool was closed at that moment, unless someone changed something else in the issue later, before the tool looked. Then it is too late, but never too early.
- For what happened before the first connection, only the day of the last change is known. So "in progress for 10 days" can be longer in the first weeks.
- When an issue goes through two statuses between two looks, only the last one is recorded.

GitHub calls these statuses of issues a preview, so they can still change.

Only people with access to one of the repositories can be added to a team, because GitHub does not let others be assigned to its issues, apart from people who commented on one. GitHub says nothing when it leaves someone out, so this tool checks before it saves. It lets a person who had an issue have that one again. An admin gives access in the settings of the repository. Someone who gets an invitation is found once they accept it. Someone from outside the organization needs write access.

It looks when the page opens, when someone comes back to it, and every minute while it is in sight. It asks only for what changed, and every ten minutes for everything, because GitHub does not count giving an issue another parent, or a relation, as a change. The first issue in a repository that nobody chose shows up then too.

A project that someone starts in GitHub has started on that day, unless it has a start date here. Its dates are kept with the plan, because a repository does not always have date fields. Delivering a project closes its own issue in GitHub. Another day than today is only known here. An issue or a project has one person here: the first assignee. Giving it to someone else replaces all of its assignees.

The relations are those that GitHub lists under "Relationships". The tool reads up to 50 of "Blocked by" and "Relates to" for each issue, and "Blocking" follows from the others. They can lead to issues that are not in this tool, and the tool leaves those alone. "Blocked by" is something else than the label `blocked`, which is the status.

GitHub has no way to upload an image from its API, but its `gh` program does. So the images of a text go through a folder where that program runs, which is removed right after. An image can have up to 10 MB. In a private repository, GitHub only shows an image from an address that expires after five minutes, so this tool asks for a new one in time.

With 4 projects and 16 issues, the board opened in 0.7 seconds, and a move was saved in 1.2 seconds (measured in December 2026). A large public repository answered in about 2 seconds for 100 issues.

### Storage limits in a Claude artifact

25,000 documents in total and 100 MB per artifact, with up to 256 KB per document. One document per team, one per period, and one per project's plan keeps a team in the hundreds of documents a year. Issues are never copied there.

## Not in this version

Left out on purpose, to keep the tool simple. The book explains the first two in depth:

- Estimates in hours, logged time, and planning levels
- Capacity in percentages: time on development, average time off, support
- Skills or expertise when choosing a person
- Individual performance numbers
- A true optimizer

On the wishlist, as issues in the repository:

- A sign-in with the account of a company, off by default
- Intake of ideas, before they are projects
- Several versions of a plan to compare, and changing the plan by asking an agent
- Jira and Linear

Not needed yet:

- Totals across teams, and removing a team
- Holiday calendars per country, and weeks that are not Monday to Friday
- Custom fields or workflows, and statuses beyond the five
- For each source, choosing which of its statuses is which of the five here. Every GitHub repository has the same statuses today, so the rules above are enough. Jira needs it, and the same choice can then serve GitHub
- Notifications
- Sources from several trackers at once
- Moving a project or an issue to another source, and copying issues between trackers

## Open questions

1. Does the Jira connection return the history of an issue, for a whole team, fast enough to run a live meeting? GitHub is fast enough, but it has no history of statuses, so this tool keeps its own.
2. Is 20% the right buffer? It is a guess until teams compare what they planned with what happened.
