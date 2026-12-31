# Skill Lineup

An independent check for agent skills, and a short list of ones that were really
installed and tested.

A lock file tells you a skill has not changed since somebody wrote the lock
file. Whoever edits the skill can edit the lock file too. Skill Lineup compares
your files with its own record of the version we tested, which is not in your
project.

Check the skills in a project you already have (needs Node 22.20 or newer):

```
npx -y skilllineup check
```

Or let your coding agent use it:

```
claude mcp add --scope user skill-lineup -- npx -y skilllineup
```

Then start a new session and ask: "are the skills in this project the real
ones?", "find me a skill that stress-tests my UI", or "which data table should I
use?"

Free, MIT, no account. It runs on your computer. The server returns
commands and warnings, and your agent runs them. It changes nothing itself, and
the only files of yours it reads are skills, lock files and package versions,
when it checks a project.

## Check the skills you already have

A skill is a set of instructions your agent follows with your permissions, so
it matters whether somebody changed it.

```
npx -y skilllineup check            # this project
npx -y skilllineup check --global   # your home folder
```

```
   frontend-design: tested version. files match what we tested on 2026-12-27
!! break-ui: changed since install. the files differ from what was installed. Read the changes before you use it.

   Not in our library, and no lock entry we can use. Changes to these would not be noticed:
   my-own-skill

Checked 3: 1 tested version, 1 with a problem (!!), 1 not in our library. This compares files; it is not a malware scan.
```

- `!!` is a problem. The command exits with an error, so you can run it in CI.
- `??` needs a look: the name is one we tested, the files are not. It may be an
  ordinary update, so it does not fail. The line links the original we tested.
  Extra files that the lock file does not cover get this mark too.
- **Not in our library** is not a verdict. A skill you wrote yourself always
  lands here, and `check` can only notice a change to it if it has an entry in
  `skills-lock.json`.
- **"differs from the lock file"** appears with lock files in the older format
  (`"version": 1`, written by skills 1.7 and earlier). Those can also be out of
  step after an update or a partial commit, or because the old installer left
  out a `metadata.json`, so compare before you conclude anything. Switching all
  files between Windows and Unix line endings is ignored. The old format can
  miss a file that was renamed or merged into another one. `check` reads both
  formats, `pin` only the newer one. Skill Lineup 0.5.1 and earlier wrongly
  reported most untouched skills under an old lock file as changed.

In a sub-folder, `check` also looks in every folder above it in the same git
repository, and says which is which. It looks in `.agents/skills` and
`.claude/skills` only. `npx -y skilllineup list` shows everything we tested.

### How this differs from `npx skills check`

The official installer has a check too, and you should use it. We ran both on
the same edited skills on 2026-12-30 (skills 1.13.1):

| Somebody edits a skill and | `skills check` | `skilllineup check` |
|---|---|---|
| leaves the lock file alone | local changes, fails | `!!`, fails |
| updates its fingerprint in the lock file, skill in `.agents/skills` | "up to date", passes | `!!`, fails |
| the same, skill only in `.claude/skills` | "has an update", fails | `!!`, fails |
| the same, but we never tested that skill | as in the two rows above | "not in our library", passes |

So ours adds something only for the 49 skills in its library, and only in a
project: `--global` does not read the global lock file. If somebody also changes
or removes the commit, source or path in the lock file, ours lists the skill as a
different version, `??`, which does not fail.

## Install exactly what was tested

Your agent does this for you with `install_plan`. By hand:

```
npx -y skilllineup pin break-ui
npx -y skills@1.13.1 install --frozen-lockfile -a claude-code
```

`pin` writes the tested version into `skills-lock.json`, the lock file the
`skills` installer already uses. The install stops if the files differ from it,
even when the author has published something newer. Commit `skills-lock.json` and
`skill-lineup.lock.json`, and your teammates get the same files.

`pin` refuses to replace a skill you already have, and it stops if you edited a
locked skill, because the installer would overwrite your edit. So run `pin`
before each install. It also stops if the lock file lists a skill that is not
installed and not in our library, since the installer would fetch that one too.

On Windows, git can change line endings, and `check` will say so. A
`.gitattributes` line, `.agents/** -text`, prevents it.

## Undo

```
npx -y skilllineup undo           # shows what it would remove
npx -y skilllineup undo --apply   # removes it
```

Undo deletes a skill only when its files are exactly the tested version (a
Python cache made by running it goes too). If you
edited it, or had it before, it stays. Packages are not touched: it prints the
npm command for you.

## What "tested" means

The library has 125 entries and 119 passed. Each one says how it was tested:

| Test | Entries | What it means |
|---|---|---|
| Shown in a browser | 58 | Installed, type-checked, built and rendered |
| Given a real task | 13 | Installed, then used once for its job |
| Installed and scanned | 48 | Skills: installed unattended, files checked for hidden text and known attack patterns. 39 were also read by an AI reviewer. **How well their advice works was not measured.** |

Tests ran in December 2026 on macOS with Vite, React, TypeScript and Tailwind
v4. 58 of the UI libraries were also built and
rendered on Next.js; each entry says so.

It does not catch everything. `check` compares files with a version we tested.
It cannot tell you that a skill is harmless, and it knows nothing about skills
outside its library. npm packages are compared by name and version number only.

Entries that need an account, cost money or can change live systems are marked,
and your agent is told to ask you first.

## Other agents

Any agent that supports local MCP servers can use it:

```json
{ "mcpServers": { "skill-lineup": { "command": "npx", "args": ["-y", "skilllineup"] } } }
```

Skills are installed to `.agents/skills`, which many agents read. The
`-a claude-code` part also links them where Claude Code looks.

Needs Node 22.20.0 or newer. To remove it: `claude mcp remove --scope user skill-lineup`.

## The tools your agent gets

| Tool | For |
|---|---|
| `search_library` | One skill, library or tool for one job |
| `get_entry` | Everything known about one entry |
| `find_design_bundle` | A matching set for a new site or app |
| `get_vibe_pack` | Six sets that were tested together |
| `install_plan` | The exact commands, warnings and what to ask you first |
| `check_installed_skills` | Whether skills on disk match the tested versions |

## Upgrading from 0.4.0

Do not use `rollback --apply` in 0.4.0: it can delete a skill you already had if
it shares a name with one in the lineup. 0.5.0 replaces that command. Delete any
`skill-lineup.lock.json` written by 0.4.0 and pin again.

## Something wrong?

Report a bad pick, a failed install or a security problem at
https://github.com/moppenheim25-dot/skilllineup/issues. For a security problem, use the
"Report a vulnerability" button on the Security tab instead of a public issue.
