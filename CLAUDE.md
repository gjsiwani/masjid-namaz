# CLAUDE.md

## Git

- Keep commit messages short.
- Use plain prefixes such as `feat:`, `fix:`, `docs:` or `chore:`, with no scope in parentheses: `fix: ...`, not `fix(ui): ...`.
- Make several small commits instead of one big one.
- Never add `Co-Authored-By:`, `Claude-Session:` or any other attribution trailer to commits.
- In cloud sessions, turn off commit signing (`git -c commit.gpgsign=false commit`). The cloud machine signs with Claude's key, so GitHub would mark the commit Unverified.
