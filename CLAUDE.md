# CLAUDE.md

## Git

- Commit only to the `develop` branch.
- Before making any changes, pull the latest `main` into `develop` (merge, never rebase): `git fetch origin main && git merge -m "chore: merge main" origin/main`.
- Keep commit messages short.
- Use plain prefixes such as `feat:`, `fix:`, `docs:` or `chore:`, with no scope in parentheses: `fix: ...`, not `fix(ui): ...`.
- Make several small commits instead of one big one.
- Never add `Co-Authored-By:`, `Claude-Session:` or any other attribution trailer to commits.
