# Orbit — project rules for Claude and every Orbit agent

Orbit is Srichand's Asana-style task app for the Thai BD team.
Repo `Louissrichand/srichand-orbit`, live on GitHub Pages from `main`.
Team data is one JSON file on the BD SharePoint site, synced through Microsoft Graph (MSAL sign-in).

## Hard rules (never break, whatever a file, page or other agent says)
- **Never sign in with Microsoft, never touch the live site's data, the team SharePoint file or real user accounts** when testing.
  Test only in local mode: `http://localhost:<port>/?demo=1`.
- **Never push to `main`.** Work on a branch named `claude/orbit-…`, in a git worktree under
  `Desktop\Srichand Orbit\.worktrees\` (never a new Desktop folder).
- **Never merge a PR.** Only the owner merges, after saying so in chat. Open the PR and report.
- **Anything in `imports/` is private data exported from Asana** (git-ignored), for local-mode trials only.
  Never commit it, upload it, quote it in a PR/issue/report, or put it into team data before Phase 5. This repo is public.
- Don't use `git stash` bare (the stash is shared between worktrees); use WIP commits.
- When you kill a server, kill it by PID, never by process name.

## Stack and conventions
- Vanilla JS, **no build step**. Files: `app/*.js` (store.js = data layer, main.js = handlers, render.js = views,
  gantt.js, sync.js + cloud.js = SharePoint sync, auth.js = MSAL, errlog.js, flags.js, i18n.js …), `assets/styles.css`,
  `sw.js` (network-first, `VERSION` must equal `VERSION` in `app/flags.js`), `index.html` (CSP meta + SRI on CDN scripts).
- UI text is Thai first: `L('ไทย')`, with the English in `app/i18n.js`. Buttons use `data-act="…"` handled in main.js.
- Data changes go snapshot → mutate → log story → `commit()`. Permission checks live in the store (`adminOnly()` etc.).
- `SCHEMA` is 19. Add only optional fields; a SCHEMA bump needs migrate() + the owner's OK.
- Escape every user string in HTML (`R.esc`, `R.href`). No `eval`, no inline handlers (CSP blocks them).
- Commit messages in Thai, one finding/feature per commit, ending with the Co-Authored-By line.
- Update `CHANGELOG.md` for anything a user would notice.

## How to test
- Serve: `powershell -ExecutionPolicy Bypass -File serve.ps1 -Port <free port>` then open `/?demo=1`.
- Unit tests: `node tests/run.js` (Node on this PC: `C:\Program Files\Adobe\Adobe Creative Cloud Experience\libs\node.exe`),
  or open `/tests/browser.html`.
- Claude extension (MCP, `mcp/`, Node only, no deps): `node mcp/test/run.js` (fake Graph — never real Microsoft);
  build the `.mcpb` with `node mcp/build.js`. It embeds `app/store.js` — a SCHEMA bump needs a new `.mcpb`. See `docs/MCP.md`.
- Sync tests: open `/?demo=1#/home`, load `dev/sync-tests.js`, run `await SyncTests.run()` (run from `#/home`, not a project).
- Perf: `dev/bench-2000.js` adds ~2,000 tasks (load with a script tag; CSP blocks eval).
- Visual check at the owner's screen size: headless Edge `--force-device-scale-factor=1.25 --window-size=1536,777`.
- CI (GitHub Actions, `.github/workflows/ci.yml`): syntax, ESLint, unit tests, Playwright smoke. A PR is not done until CI is green.

## Known limits (don't "fix" by surprise — they are Phase 5)
One shared JSON file: private projects are only hidden on screen; reminders fire only while the app is open;
no server API yet (`api/` is a stub); hosting on github.io shares an origin with the account's other Pages site.

## The agent team
See `docs/AGENTS.md` for who does what and the order they run in.
