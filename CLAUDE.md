# CLAUDE.md

## Git

Someone else also updates `main` directly (not through `develop`), so `main` often has commits that `develop` does not have yet. That is expected, not an error. Before making any changes, bring those commits into `develop` with the commands below, then carry on with the task without asking.

### Before making any changes

```sh
git fetch origin
git checkout develop
git merge -m "chore: merge develop" origin/develop
git merge -m "chore: merge main" origin/main
```

- Always merge `origin/main` (the copy on GitHub), never the local `main` branch, which can be out of date.
- Use these commands, not `git pull`: `git pull` stops when both branches have new commits.
- Merge, never rebase, and never force-push `develop`.
- If a merge stops with conflicts, keep both the change from `main` and the work on `develop`, `git add` the files and finish with `git commit -m` and the same message as the merge (for example `git commit -m "chore: merge main"`). Ask the user only if the two changes cannot both be kept.

### Commits

- Commit and push only to `develop`, even if the session started on another branch. Never push to `main`.
- Keep commit messages short.
- Use plain prefixes such as `feat:`, `fix:`, `docs:` or `chore:`, with no scope in parentheses: `fix: ...`, not `fix(ui): ...`.
- Make several small commits instead of one big one.
- Never add `Co-Authored-By:`, `Claude-Session:` or any other attribution trailer to commits.
