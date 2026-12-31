# Skill Lineup

Two questions about the agent skills in your project: **is this the real one, and
what changed since I got it?** Plus a short list of skills and libraries that were
really installed and tested.

A lock file tells you a skill has not changed since somebody wrote the lock
file. Whoever edits the skill can edit the lock file too. Skill Lineup compares
your files with its own record of the version we tested, which is not in your
project.

Try it in a project you already have (needs Node 22.20 or newer, and git for the
second one):

```
npx -y skilllineup check      # changed, or not the version we tested?
npx -y skilllineup changes    # is it what the author published, and what is new?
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
when it checks a project. `check` works offline. `changes` contacts GitHub and
nothing else.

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
  A skill we have not tested also gets it when it holds extra files that the
  lock file does not cover. Extra files in a tested skill are marked `!!`.
- **Not in our library** is not a verdict. A skill you wrote yourself always
  lands here, and `check` can only notice a change to it if it has an entry in
  `skills-lock.json`.
- **"differs from the lock file"** appears with lock files in the older format
  (`"version": 1`, written by skills 1.7 and earlier). Those can also be out of
  step after an update or a partial commit, or because the old installer left
  out a `metadata.json`, so compare before you conclude anything. Switching all
  files between Windows and Unix line endings is ignored. The old format can
  miss a file that was renamed or merged into another one. `check` reads both
  formats, `pin` never writes the older one. Skill Lineup 0.5.1 and earlier wrongly
  reported most untouched skills under an old lock file as changed.

In a sub-folder, `check` also looks in every folder above it in the same git
repository, and says which is which. It looks in `.agents/skills` and
`.claude/skills` only. `npx -y skilllineup list` shows everything we tested.

## Is it the real one, and what changed?

```
npx -y skilllineup changes
```

```
   release-notes: the same files acme/skills published on 2026-06-29.
     Since then: 12 changes, the last on 2026-12-28. Different now: its instructions (SKILL.md); code: scripts/run.sh.
     https://github.com/acme/skills/commits/HEAD/skills/release-notes
?? deploy-helper: not the same as any version we found in acme/skills. 3 of the 4 files here are the same as in its version of 2026-05-02. Different or missing: SKILL.md.
     The author has not changed it since.
```

This works for any skill whose lock entry names a public GitHub repository, not
only the ones in our library. It downloads the repository's history of file names and
fingerprints, not the files, compares yours with the last 300 versions of that
skill on the main branch, and runs nothing. It does not use your
own git settings and logins (on Windows, git's system-wide settings still
apply), so private repositories come back as "cannot tell",
and so can public ones behind a company proxy that needs those settings. In a terminal it
also shows the author's own change notes. An agent does not get those unless you
add `--notes`, because they are free text from a stranger.

What it cannot tell you:

- **A match is not a clean bill of health.** It means the files are that
  repository's own. If the repository itself is a copy or malicious, they still match.
- It trusts the source named in `skills-lock.json`. For a name in our library,
  another source is pointed out by `check` only when the files differ from what
  we tested, and by `changes` only when it could compare the files.
- Some sources use links to share files between skills. Those are not followed. If
  nothing else differs, such a skill comes back as "cannot tell", with the files
  named, even if one of those copies was edited.
- Some differences do not count: Windows or Unix line endings, Mac `.DS_Store`
  files, file permissions, empty folders, Python `__pycache__` folders (listed as
  not compared), and missing files that installers may leave out (`metadata.json`
  and names starting with `.` or `_`).
- A skill with no lock entry has no source to compare with, unless we know its name.

### How this differs from `npx skills check`

The official installer has a check too, and you should use it. We ran both on
the same edited skills on 2026-12-30 (skills 1.13.1):

| Somebody edits a skill and | `skills check` | `skilllineup check` |
|---|---|---|
| leaves the lock file alone | local changes, fails | `!!`, fails |
| updates its fingerprint in the lock file, skill in `.agents/skills` | "up to date", passes | `!!`, fails |
| the same, skill only in `.claude/skills` | "has an update", fails | `!!`, fails |
| the same, but we never tested that skill | as in the two rows above | "not in our library", passes |

The second and third rows need the lock file to name the commit we tested. If the
author's repository had moved on when you installed, ours says `??` and passes.

So our `check` adds something only for the 73 skills in its library, and only in a
project: `--global` does not read the global lock file. If somebody also changes
or removes the commit, source or path in the lock file, ours lists the skill as
"different version" or "from another source", `??`, which does not fail.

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

If your `skills-lock.json` is in the older version 1 format, `pin` leaves it
alone. It downloads the tested version into a temporary folder, checks it, and
copies it into `.claude/skills` only where nothing of that name exists. Do not
run `skills install` after that; commit the folder instead. `undo` moves those
copies into `.skill-lineup-removed` rather than deleting them.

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

The library has 165 entries and 159 passed. Each one says how it was tested:

| Test | Entries | What it means |
|---|---|---|
| Built and shown | 68 | Installed and built. UI and browser libraries were also shown in a browser, some on Next.js only; for the two skills here, a page was built after installing |
| Given a real task | 24 | Installed, then used once for its job |
| Installed and scanned | 67 | Skills and project templates, installed unattended. For 63 of the skills, files were checked for hidden text and known attack patterns and read by an AI reviewer; the rest have scanner ratings only or no scan. **How well their advice works was not measured.** |

Tests ran in December 2026 on macOS with Vite, React, TypeScript and Tailwind
v4. 67 of the libraries were also built and
rendered on Next.js; each entry says so.

It does not catch everything. `check` compares files with a version we tested.
It cannot tell you that a skill is harmless, and it knows nothing about skills
outside its library. npm packages are compared by name and version number only.
Python tools install for your whole computer, so `pin`, `check` and `undo` do not
cover them: you get the exact tested version to install, and nothing after that.

Entries that we know need an account, cost money or can change live systems are
marked, and so is anything an outside scanner rated high or critical. Your agent
is told to ask you before installing those. Read the license line too.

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
| `see_skill_changes` | Whether they are what the author published, and what changed since |

## Upgrading from 0.4.0

Do not use `rollback --apply` in 0.4.0: it can delete a skill you already had if
it shares a name with one in the lineup. 0.5.0 replaces that command. Delete any
`skill-lineup.lock.json` written by 0.4.0 and pin again.

## Something wrong?

Report a bad pick, a failed install or a security problem at
https://github.com/moppenheim25-dot/skilllineup/issues. For a security problem, use the
"Report a vulnerability" button on the Security tab instead of a public issue.
