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
- The coordinator keeps a worker on all ready work ("Follow-ups"), unless the person set a cap or
  token budget in project memory, for the window they named.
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

Handed-on work goes to exactly one place:

- Project work (see project memory `project-scope`; includes upstream fixes chess needs, whichever
  repo's rules you follow): a work queue item. If unsure, queue it with a decision wait.
- Chess work outside the project: an issue on `ntucker/chess`, after searching for a duplicate.
- Work for another repo that chess doesn't need, or any other write outside this repo and your PR:
  a queue item holding the draft and waiting on the person's decision.

The queue is `/mnt/project-files/work-queue/work-queue.json`, shared by every session; change it
only through the `queue` tool. If the tool's description names a bare `work-queue.json`, it would
use a private file: `ln -sfn` the shared file into each directory you call it from, and tell the
coordinator (`.agents/projects/setup.md`, step 5).

- Add: a self-contained brief, its source (the review comment's URL, else the PR), waits and
  priority. Name each item (number and title) in your reply. Once a plan is approved, its author
  queues one item per unbuilt piece.
- Take: the coordinator has no `queue` tool and only reads the file. It starts every ready item
  (`queued`, and each wait cleared: PR merged, item ended, event or decision removed), in the
  file's `order`, then priority, then age, naming the item in the brief. With none ready, it starts
  one worker at a time on the oldest open chess issue no item links; that worker queues it.
- Work: `get` your item. If it is already `running`, stop and tell the coordinator; otherwise mark
  it `running` with your thread and check that its premise still holds.
- End: mark it `done` with the PR once that merges, or `dropped` with a reason, closing a stale
  item's issue as not planned. The PR says `Closes #N` and repeats the item's source, which autoland
  checks.

When a bug comes from an edge case, ask whether a weak abstraction allows it. If it may, have a
Fable subagent load `user-kit:clean-code` and look for a simpler design with stronger invariants
that rules out that class of bug. Queue a good idea as a `high` item; its brief starts with a
subagent's adversarial review of the plan.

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
