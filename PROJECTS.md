# Opening Night projects

Read this only when your instructions tell you to: you are an agent in a long-running, multi-agent
project on this repo. Plain agent sessions follow `AGENTS.md` alone.

Follow skill "project-process" from user-kit (`user-kit:project-process`), with the values below.
The project chat, which can't load skills, reads it from
`https://raw.githubusercontent.com/ntucker/user-kit/main/skills/project-process/SKILL.md` and the
`references/` beside it. A worker without the skill stops and tells the coordinator, who asks the
person to [install user-kit](https://github.com/ntucker/user-kit#install-in-claude-code).

- Repository: `ntucker/chess`, default branch `main`.
- Required checks: `Format, lint, typecheck and test`, `Build`, `Publish`, `Layout`, `Cursor Bugbot`.
- Sign-off review: Staff, posting on ntucker's account. Its verdict is the most recently edited
  comment that starts with `**Staff Reviewer:**`, not counting those that go on `superseded by` or
  `adversarial`. It approves when it reads `LGTM <head>` or `LGTM+FOLLOW_UP <head>` (`at <head>`
  also counts; `<head>` is 7 or more characters of the head SHA). `reviewing` means wait, and so
  does an `adversarial` comment that reads `CHANGE_THIS_PR`. Lead's end-to-end comments don't gate
  autoland.
- PR preview: `https://ntucker.github.io/chess/pr-preview/pr-<N>/`.
- Waits for the person: `scripts/replace-site.mjs`.

## Upstream fixes

- `reactive/data-client`: to test here before release, pack its packages as its `PROJECTS.md`
  describes ("Testing against another app"), then point this repo at the tarballs with `file:`
  dependencies and Yarn `resolutions`. A PR that installs data-client from a tarball must not merge.
- `reactive/silk`: this repo installs Silk from `vendor/*.tgz`; rebuild them with
  `yarn vendor:silk <silk checkout>` and commit them with the change here.
