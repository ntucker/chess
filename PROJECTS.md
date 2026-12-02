# Opening Night projects

Read this only when your instructions tell you to: you are an agent in a long-running, multi-agent
Claude project that works on this repo. Plain agent sessions in this repo follow `AGENTS.md` alone;
nothing here applies to them.

Root `AGENTS.md` and `.agents/skills` still apply. This file adds how project agents run work in
`ntucker/chess` end to end; for other repos, see "Upstream fixes". Your project's own instructions
win where they differ. Where this file and `AGENTS.md` differ, the repo wins; tell the coordinator
so one gets fixed. Re-read this file when the coordinator says it changed. Coordinators setting up a
new project follow `.agents/projects/setup.md`.

## Roles and models

- Coordinator: the project chat session. Worker: a thread, which implements on Opus. Tell the
  coordinator: `message_coordinator`.
- Default for advisors and subagents: the strongest model (latest Fable). Exceptions:
  - Haiku: post-push reviews.
  - Sonnet: simple merge conflicts, and the autoland review.
- The coordinator keeps a worker on every ready piece of work ("Follow-ups"), unless the person set
  a cap or a token budget in project memory, which holds for the window they named.
- Workers rely on user-kit's skills (Skill tool) and workflows (Workflow tool), both named
  `user-kit:<name>`. If one you need is missing, use the fallback the step gives; with none, pause
  that step. Either way, tell the coordinator, who asks the person to install user-kit.

## PR lifecycle

1. Branch from `main`. Stack a PR on another only when it needs that PR's unmerged code; then rebase
   your own branches (`--force-with-lease`) and say "merge #N first". Rebasing applies only to your
   own stacked branches; update any other PR from its base with a merge commit, because force-pushing
   a shared branch drops others' commits.
2. Never push throwaway branches (workers cannot delete remote branches).
3. Open the PR and watch it right away (`subscribe_pr_activity`). Mark it ready for review once
   validated; Bugbot skips drafts.
4. Address every Bugbot comment and every comment from the "Staff" reviewer (posted on ntucker's
   account). Verify each claim against the code first; push back on the PR when it is wrong.
5. Keep the PR mergeable, but act only on a real conflict with its base. Simple conflicts (lockfiles,
   adjacent edits, generated files): hand to a Sonnet subagent with branch, base and how to validate.
   Logic conflicts: resolve yourself.
6. After every push, run workflow `user-kit:post-push-review` with the Workflow tool, passing
   `{ range: "<sha before push>..HEAD", goals: "<project goal>", repo: "<checkout path>" }`.
   The Skill tool lists it too and points to the workflow.
   Without the Workflow tool or that workflow, run Haiku subagents in parallel for goals, repo rules,
   engineering, adversarial, reuse and React data flow. Verify each finding; fix real ones, reject the
   rest with a reason. Do not launch them while the person is actively writing in your thread:
   subagents can pick up the message and reply in your name.
7. Once the change is verified correct, run these passes in order. Verify each pass's findings and
   push the fixes (each push reruns step 6) before calling the PR done.
   - Skill "simplify", then skill `user-kit:clean-code` if the change has architecture implications.
   - If the PR changes roughly 1k+ lines of code (judge from its diff stat; scripts and data such as
     lessons don't count): once per PR, alongside the previous pass's step 6 (or alone if it pushed
     nothing), have a Fable subagent load `user-kit:clean-code` and look for architectural
     simplifications, weighing what will likely stay the same and what might change (over time and
     space).
   - If agent instructions changed (`AGENTS.md`, `CLAUDE.md`, `PROJECTS.md`, `.agents/`, skills,
     prompts): audit those changes with skill `user-kit:agent-instructions`.
8. Land your own PR (squash-merge) as `.agents/projects/autoland.md` says. A worker's PR ends when
   it merges, not when it is handed over.

## PR descriptions

- A description states what landing the PR does. Its numbers (test counts, timings, match rates) come
  from one measurement of the PR's final head against its base. Never report or pool runs made while
  iterating. Say plainly when a case shows no difference.
- Visible UI changes include screenshots of the web export, built and served locally as described
  in the "Web deploys" section of README.md. Add light and
  dark versions only when the change looks different between the two (colors, theme tokens, images).
- PRs that `GOALS.md` says to check on Android are checked on the emulator
  (`.agents/projects/person-machine.md`) and say what was checked. Other PRs say they need only
  the web check.

## Follow-ups

Never leave a follow-up (a review finding, a nearby bug, a cleanup) dangling, and decide yourself.
Fix it in the PR by default; always fix there anything the PR made worse. Reject it only when it is
wrong, with a stated reason. Hand it on only when it is blocked (it needs another unmerged PR, or a
goal-changing choice, secret or access only the person can give), in a different area than the
PR's goal, or a redesign from an edge-case bug (below).

Handed-on work goes to exactly one place, picked by whose work it is:

- In the project's scope (project memory `project-scope` says what is; upstream work chess needs
  counts, also while you follow data-client's `PROJECTS.md`): an item in the project's work queue.
  When unsure, queue it with a decision wait.
- Chess work outside the project's scope: an issue on `ntucker/chess`, after searching for a
  duplicate. Projects take issues on when their queue has nothing ready (Taking).
- Work in another repo that chess doesn't need, or any other write outside this repo and your PR
  (GitHub comments elsewhere, Slack): a queue item that holds the draft and waits on the person's
  decision. File or post it only once they say so.

The queue is one file shared by every session of the project,
`/mnt/project-files/work-queue/work-queue.json`, which the project's cloud environment points the
`queue` tool at. Before your first `queue` call, check that the tool's description names that path.
If it names a bare `work-queue.json`, the tool reads and writes that name in your current directory,
a private file nobody else reads: run `ln -sfn /mnt/project-files/work-queue/work-queue.json
work-queue.json` in each directory you call it from, and tell the coordinator the environment's
setup is missing (`.agents/projects/setup.md`, step 5).

- Adding: the worker who finds the work adds the item with the `queue` tool, never by editing the
  file: a self-contained brief, its source (the review comment's URL when there is one, else the
  PR), what it waits on, and its priority. When a plan is approved, the thread that wrote it adds
  one item per unbuilt piece. Name each item you add, by number and title, in your reply.
- Taking: the coordinator has no `queue` tool, so it reads the file and never writes it. An item is
  ready when it is `queued` and each wait is clear: a PR wait once that PR merged, an item wait once
  that item is `done` or `dropped`, an event or decision wait only once removed. Within any cap or
  budget (Roles and models), the coordinator starts ready items (those in the file's `order` first,
  then by priority, then oldest) and names the number in each worker's brief. When no item is
  ready, spare budget goes to issues: it starts one worker whose brief is to take the oldest open
  `ntucker/chess` issue no queue item links yet. That worker adds the item, linking the issue, and
  works it as below. Start the next such worker only once that item is in the file, so two never
  take the same issue.
- Working: the started worker first `get`s its item. If it is already `running`, stop and tell the
  coordinator. Otherwise mark it `running` with your thread, and check that its premise still holds.
- Ending: mark the item `done` with the PR once it merges, or `dropped` with a reason. The PR says
  `Closes #N` for each issue it finishes. When an item is dropped because its premise is gone, close
  its issue as not planned, with the reason. Repeat the item's source link in the PR, since autoland
  checks a follow-up against it.

When you fix a bug caused by an edge case, ask whether the edge case is intrinsic to the problem or
a sign of a weak abstraction. If it may be the abstraction, have a Fable subagent load
`user-kit:clean-code` and look for a simpler design with stronger invariants that rules out that
class of bug. Queue a good idea as a `high` priority item (a redesign needs its own reviewed plan).
Its brief says to start with a subagent's adversarial review of the plan, then implement.

## Talking to the person

- Decision asks: context, options, and a recommendation, inline.
- Status: check live PR state; list only open PRs.
- A blocked action: name exactly what blocked it (session safety check, connector sign-in, tool
  setting, GitHub app access, network policy) and the one fix. Never just "permission denied".
- Explanations: about 50% ASD-STE100 (short sentences, one fact each, active voice); keep repo terms.

## Upstream fixes

When a chess bug or missing feature belongs in a dependency the person owns, fix it there rather than
working around it in chess:

- `reactive/data-client`: follow its `AGENTS.md` and its `PROJECTS.md`, which apply only to that work.
  To test in chess before release, pack its packages as its `PROJECTS.md` describes ("Testing against
  another app"), then point chess at the tarballs with `file:` dependencies and Yarn `resolutions`.
  Don't merge a chess PR that installs data-client from a tarball; wait for the release.
- `reactive/silk`: follow its `AGENTS.md`. Chess installs Silk from `vendor/*.tgz`; rebuild them with
  `yarn vendor:silk <silk checkout>` and commit them with the chess change.

Link the upstream PR from the chess PR, and say "merge <upstream PR> first" when chess depends on it.

## Person's machine

Work needing the person's PC (local tools, Android builds): see `.agents/projects/person-machine.md`.

## Keeping this file current

Every project improves this file; don't let a shared rule live in one project's memory.

- When the person sets or corrects a process rule (PRs, reviews, models, reporting, follow-ups), ask:
  would every chess project want it? Yes: save it to project memory now, and tell the coordinator to
  add it here. No (it serves one project's goal): project memory only.
- When a rule here is wrong or out of date, tell the coordinator the same way.
- The coordinator batches these into one small `docs:` PR to `PROJECTS.md` (or `.agents/projects/`)
  for the person to review, then deletes the memories it replaced.
- Rules with at most a one-clause reason; history stays in memory. Keep this file under about 2k
  tokens; move a section only some tasks need to `.agents/projects/<topic>.md`, with a one-line
  pointer here.
