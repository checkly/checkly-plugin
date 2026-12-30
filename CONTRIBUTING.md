# Contributing

## Dev tooling lives in `tooling/`

The repo root is the plugin folder that Claude Code, Codex and Cursor install, so it must not hold a `package.json` or lockfile: Claude Code would install those dependencies on every user's machine, and the Claude plugin directory holds a plugin that does. The npm scripts, tests, TypeScript and lint config all live in [`tooling/`](tooling/). Run `npm install` and every `npm run …` command there, or from the root with `npm --prefix tooling run …`.

## Two kinds of skills

Skills in this repo come in two flavours:

1. **Externally-authored** — the skill is authored in another Checkly repo and mirrored here automatically. Listed in [`tooling/skills.config.ts`](tooling/skills.config.ts). **Do not edit these files in this repo** — the entire `skills/<name>/` directory is wiped and rewritten on every sync, so your changes will be overwritten. Open a PR against the source repo instead.
2. **Plugin-native** — the skill is authored here directly. Anything under `skills/<name>/` that is _not_ listed in `skills.config.ts` falls into this bucket.

For example, the `checkly` skill is externally-authored; it lives at [`checkly/checkly-cli`](https://github.com/checkly/checkly-cli/tree/main/skills/checkly).

> Heads up: in `checkly-cli`, the `skills/` directory at the repo root is itself generated at prepare time from `packages/cli/dist/ai-context/public-skills/`. The package source is the ultimate source of truth, but the committed `skills/<name>/` directory is what we pull from — that's what end users see.

## Adding an externally-authored skill

1. Add an entry to the `skills` array in `tooling/skills.config.ts`:
   ```ts
   {
     name: "<skill-name>",
     source: {
       repo: "<owner>/<repo>",
       path: "<path/to/skill/dir>",
       ref: "<tag-branch-or-sha>",
     },
   }
   ```
   The sync mirrors the **entire** `source.path` directory — every file under it, including nested directories like `references/`. There is no per-file list to maintain; files added or removed upstream flow through on the next sync. `ref` is required: point it at a branch (e.g. `main`) to track the latest, or a tag/SHA to pin a fixed version.
2. Run `npm run sync` to pull the files locally.
3. Commit `tooling/skills.config.ts` and `skills/<skill-name>/` together.

## Adding a plugin-native skill

1. Create `skills/<skill-name>/SKILL.md` with valid frontmatter (at minimum `name` and `description`).
2. Add any references it needs in the same directory.
3. Commit. No `skills.config.ts` entry needed.

## Adding an agent or command

These are listed explicitly in `.claude-plugin/plugin.json` (Claude Code requires file arrays). Cursor and the generic plugin discover them by convention from `agents/` and `commands/` at the repo root.

To add one:

1. Drop the file under `agents/<name>.md` or `commands/<name>.md`.
2. Add the path to the corresponding array in `.claude-plugin/plugin.json`.

## How syncing works

`tooling/scripts/sync.ts` reads `tooling/skills.config.ts` and, for each skill, lists every file under `source.path` at `source.ref` via the GitHub git-trees API, then fetches each file from `raw.githubusercontent.com`. It wipes and rewrites `skills/<name>/` so files removed upstream are removed here too. There is no transform — what's upstream lands here verbatim. If the git tree comes back truncated (a very large repo), the sync fails loudly rather than mirror an incomplete skill.

Set `GITHUB_TOKEN` in the environment to authenticate the git-trees calls and avoid the low anonymous rate limit. CI passes the Actions token automatically; locally it is only needed if you hit the limit.

To change the ref a synced skill tracks, edit its `source.ref` in `tooling/skills.config.ts` and run (from `tooling/`):

```bash
npm run sync
```

The sync also runs in CI via `.github/workflows/sync.yml`, on a daily schedule plus manual `workflow_dispatch`. The workflow runs `npm run sync` against whatever refs are pinned in `skills.config.ts`. When a skill changed, it goes out as a patch release (see [Releasing](#releasing)): the version goes up and Verify runs before anything reaches `main`. CI does not change the refs — that's a manual edit to `skills.config.ts`.

A failed sync posts to #team-ai in Slack. That needs the `SLACK_WEBHOOK` secret in this repo; without it the run only logs a warning. Run on another branch, the workflow is a rehearsal: the result lands on that branch, without a tag.

## Images

The Claude plugin directory refuses an update whose images differ from the live version's. The plugin therefore ships exactly one image, the SVG logo the live version shipped, byte for byte, and `tooling/test/directory-images.test.ts` guards that. Don't add, change, or rename images, including a listing icon: the directory takes the icon from the first submission only.

OpenAI's submission needs a square PNG logo, so `npm run package` renders one from the SVG into the ZIP. The PNG is never committed.

To run the plugin directory's local checks:

```bash
claude plugin validate . --profile directory
```

## Sign-in settings

The OpenAI ZIP repeats the sign-in settings and scopes that Checkly publishes, because the portal treats any it doesn't find as removed. They're kept by hand in `tooling/scripts/package.ts`, and `.mcp.json` lists the scopes the plugin asks for. To compare both with the published ones:

```bash
npm --prefix tooling run check:sign-in
```

The **Check sign-in settings** workflow does this every Monday and posts to #team-ai in Slack when something differs (that needs the `SLACK_WEBHOOK` secret in this repo). When the MCP server gets a new scope, add it to `scopesSupported`, and either to `.mcp.json` or to `LEFT_OUT_SCOPES` in `tooling/scripts/check-sign-in.ts`.

## Git hooks

`simple-git-hooks` installs two hooks, wired up automatically by the `postinstall` script the first time you run `npm install` in `tooling/`. The hook commands live in `tooling/simple-git-hooks.json`; git runs them from the repo root, so they call into `tooling/`:

- `pre-commit` runs `npm run lint`, `npm run format:check`, and `npm run typecheck`.
- `commit-msg` runs `commitlint` against the [Conventional Commits](https://www.conventionalcommits.org/) spec (header capped at 100 chars). See `tooling/commitlint.config.js`.

If the pre-commit hook fails on `format:check`, run `npm run format` and re-stage. To bypass the hooks for a single commit (rarely needed), set `SKIP_SIMPLE_GIT_HOOKS=1`.

## Releasing

Run the **Release** workflow on `main` (Actions → Release → Run workflow) and pick `patch`, `minor` or `major`. It:

1. raises the version in every file that carries it: the four plugin manifests, `tooling/package.json` and the lockfile;
2. runs the Verify workflow on that commit, on a temporary branch;
3. pushes the commit to `main` with the tag `v<version>`, only if Verify passed;
4. builds the OpenAI ZIP and keeps it as an artifact of the run.

A release needs a new version number: Claude Code keeps the installed copy until `version` changes, however many commits land on `main`.

What each store needs afterwards:

- **Claude plugin directory:** nothing, it follows `main`.
- **OpenAI:** upload the ZIP from the run in the [plugin dashboard](https://developers.openai.com/plugins/deploy/submission). Before a release that changes what the plugin can do, update `release_notes` in `.codex-plugin/plugin.json` in a pull request.

To raise the version by hand, run `npm --prefix tooling run bump -- patch`. A test fails when the files disagree.
