# checkly-plugin

Checkly skills for AI coding agents packaged as a single plugin that targets Codex, Claude Code, Cursor, and generic agent SDKs. It also bundles the [Checkly MCP server](https://www.checklyhq.com/docs/ai/mcp-server/) for live account operations.

## What's in here

```
.codex-plugin/       Codex plugin manifest
.claude-plugin/      Claude Code marketplace + plugin manifest
.cursor-plugin/      Cursor plugin manifest
.plugin/             Generic agent plugin manifest
skills/              Skills (one directory per skill)
.mcp.json            Checkly MCP server configuration
tooling/             Dev tooling (npm scripts, tests); never part of the installed plugin
tooling/scripts/sync.ts     Pulls externally-authored skills from their source repos
tooling/scripts/package.ts  Builds the ZIP for OpenAI plugin submission
tooling/skills.config.ts    Declares where each externally-authored skill comes from
```

The repo root is the plugin folder that every marketplace installs, so it holds no `package.json` or lockfile: Claude Code would install those dependencies on every user's machine. All dev tooling lives in `tooling/`; run its npm commands from there (or with `npm --prefix tooling`).

## What the Checkly MCP server can do in your account

The plugin connects to the Checkly MCP server at `https://api.checklyhq.com/mcp`. After you sign in with Checkly, its tools act in your Checkly account, as you, with your account role. Besides reading checks, results, incidents and usage, they can:

- **Delete:** permanently delete checks and check groups, including their result history; delete on-call overrides.
- **Create and change:** create and update checks, monitors and check groups; run checks on demand, which uses your check quota; start root cause analyses.
- **Send and notify people:** page a teammate about an alert by call, text or push; escalate alert groups; send account invitation emails.
- **Publish:** create, update and resolve incidents on your status pages, which can be public and can notify their subscribers; post incident updates.
- **Change access and on-call duty:** invite new members to your account with a role you choose (admin, read-write, read-run or read-only); put teammates on call in place of the schedule.
- **Manage incidents and alerts:** declare and update incidents, link Slack channels to them, and acknowledge, snooze or resolve alert groups.

The server asks you to confirm before it runs most of these actions. The plugin requests only the OAuth scopes listed in [`.mcp.json`](.mcp.json); it does not request the scopes for writing environment variables, projects or billing, so it cannot change your plan or pay for anything.

## Installing

### Codex

```bash
codex plugin marketplace add checkly/checkly-plugin
codex
```

Then open Codex and enable the Checkly plugin via `/plugins`.

```
/plugins
```

### Plugins CLI

```
npx plugins add checkly/checkly-plugin
```

### Claude Code

Install the official listing from the Anthropic plugin directory, which is built into Claude Code:

```
/plugin install checkly@anthropic-plugin-directory
```

You can also add it [on claude.ai](https://claude.ai/customize/plugins/id/c94c03e6-4a16-400c-b416-242481804dd7%40anthropic-plugin-directory) to use it in Claude chat, Cowork, and Claude Code.

To install from this repository instead, add it as a marketplace. Claude Code then lists it as **Checkly (GitHub)**, next to the official **Checkly**; you only need one of them.

```
/plugin marketplace add checkly/checkly-plugin
/plugin install checkly@checkly
```

To go back to the official listing only, run `/plugin marketplace remove checkly`. It also uninstalls the plugin you installed from this repository.

### Cursor

Point Cursor at this repo to install the plugin.

## Skills shipped here

| Skill                                                                                | Source                                                                                                                              |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| [checkly](skills/checkly/)                                                           | [checkly/checkly-cli](https://github.com/checkly/checkly-cli/tree/main/skills/checkly) — tracks `main`, synced daily                |
| [playwright-best-practices-for-agents](skills/playwright-best-practices-for-agents/) | [checkly/docs](https://github.com/checkly/docs/tree/main/skills/playwright-best-practices-for-agents) — tracks `main`, synced daily |

## Packaging for OpenAI submission

```
npm --prefix tooling run package
```

Writes `dist/checkly-plugin-<version>.zip` as an Agent Plugins portable package: a root `plugin.json` and `mcp.json` generated from the repo's compatibility manifests, plus `skills/`, `assets/`, `LICENSE`, and `README.md`. The verbatim file list comes from `git ls-files`, so untracked files such as `.env` never end up in the archive.

Both manifests are generated rather than copied, and the repo files are left alone so Claude Code, Cursor and Codex marketplace installs keep working:

- `plugin.json` keeps the portable identity fields at the root and moves `interface` under `extensions["com.openai"]`, which replaces the `.codex-plugin/plugin.json` overlay entirely. `skills` and `mcpServers` are dropped, because portable packages discover `skills/` and `mcp.json` by path.
- `mcp.json` renames the transport from Claude Code's `http` to the portable `streamable-http`, moves the OAuth scopes into `extensions["com.openai"].auth.baseScopes`, pins `defaultScopes` to `[]` so the portal can't fall back to every scope the server advertises, and declares `client.mode: "cimd"` as the registration method. It also repeats the OAuth settings Checkly's discovery documents publish (`resource`, the authorization server, supported scopes, revocation and OpenID Connect endpoints), because the portal treats any it doesn't find in the ZIP as removed.
- `.app.json` and the manifest `apps` field stay out: a directory submission can't reference a registered MCP app.

Upload the ZIP at the [OpenAI plugin dashboard](https://developers.openai.com/plugins/deploy/submission).

## Adding more

- **Externally-authored** (lives in another repo, synced here): add an entry to [`tooling/skills.config.ts`](tooling/skills.config.ts) and run `npm --prefix tooling run sync`.
- **Plugin-native** (authored here directly): drop a `skills/<name>/SKILL.md` into the `skills/` directory.

See [CONTRIBUTING.md](CONTRIBUTING.md) for details.
