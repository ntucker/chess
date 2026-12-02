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
- The coordinator runs at most 3 workers at once, unless the person set another cap in project memory.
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

Handed-on work has one home: an open issue on `ntucker/chess`. It is filed there and taken from
there, so nothing waits where nobody looks; project memory, queue files and PR descriptions never
hold it.

- Filing: the worker files it, one issue per piece of work, self-contained: what and why, where it
  came from (link the PR or review comment), and how to tell it is done. Search open issues first,
  and add to a match rather than file a duplicate. If it can't start yet, the body's first line is
  `Waits on:` with the issues, PRs or person's decision it needs. Label it `high priority` when it
  should start before older issues. Name the issues you filed in your reply.
- Approved plans: the coordinator files one issue per unbuilt piece, starting `Plan piece:
  <plan>/<piece>`.
- Taking: when a worker slot is free, the coordinator starts the next ready issue that serves the
  project's goal, `high priority` first, then oldest. Ready: nothing in its `Waits on:` line is
  still open, and no open PR closes it. The coordinator asks the person for any decision an issue
  waits on and writes the answer into the issue. Issues outside the goal stay open for the person.
  Whoever starts an issue first checks that its premise still holds.
- Closing: the PR that does the work says `Closes #N` for each issue it finishes, so merging closes
  them. Work that ends without a PR (stale, superseded, rejected): close the issue as not planned,
  with a one-line reason.
- Work in another repo that chess doesn't need: draft the issue and hand it to the coordinator; file
  it only when the person asked in their own words. The same holds for any other write outside this
  repo and your PR (GitHub comments elsewhere, Slack). Upstream work chess needs is a chess issue,
  fixed upstream ("Upstream fixes").

When you fix a bug caused by an edge case, ask whether the edge case is intrinsic to the problem or
a sign of a weak abstraction. If it may be the abstraction, have a Fable subagent load
`user-kit:clean-code` and look for a simpler design with stronger invariants that rules out that
class of bug. File a good idea as a `high priority` issue (a redesign needs its own reviewed plan).
Its body says to start with a subagent's adversarial review of the plan, then implement.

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
