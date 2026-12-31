// Reads the public git history of a skill's source. It fetches names and
// fingerprints of files, never their contents, and checks nothing out, so
// nothing from the repository can run.
import { execFile } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const FETCH_MS = 120_000;
const READ_MS = 30_000;
const MAX_OUTPUT = 100_000_000;
const MAX_DOWNLOAD = 500_000_000;
const WATCH_MS = 500;
const MAX_VERSIONS = 300;
const MAX_WATCHED = 200;
const MAX_WATCHED_LENGTH = 16_000; // Windows allows about 32,000 characters in a command
const OPTIONS = ["-c", "credential.helper=", "-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false"];
const ONLY_HTTPS = ["-c", "protocol.allow=never", "-c", "protocol.https.allow=always"];
const TOO_LONG = "reading its history took too long";

// Git obeys many variables and settings that could point it at another
// repository or host, so it gets none of the user's. On Windows the system-wide
// settings stay, because Git for Windows keeps its certificates there.
function environment(home) {
  const kept = Object.entries(process.env).filter(([name]) => !/^(GIT_|SSH_ASKPASS|XDG_CONFIG_HOME$)/i.test(name));
  return { ...Object.fromEntries(kept), HOME: home, GIT_CONFIG_GLOBAL: "/dev/null", GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1", GIT_NO_REPLACE_OBJECTS: "1",
    ...(process.platform === "win32" ? {} : { GIT_CONFIG_NOSYSTEM: "1" }) };
}

function plainReason(error) {
  if (error.code === "ENOENT") return "this needs git, and git is not installed";
  if (error.name === "AbortError") return "its repository is too large to read";
  if (error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return "its history is too large to read";
  return error.killed ? TOO_LONG : "its source could not be read. It may be private, removed or renamed, or your network may need git settings that this ignores";
}
async function git(repo, args, { limit = READ_MS, signal, options = [] } = {}) {
  const timeout = Math.min(limit, repo.deadline - Date.now());
  if (timeout <= 0) throw new Error(TOO_LONG);
  try { return (await run("git", [...OPTIONS, ...options, ...args], { env: environment(repo.home), encoding: "utf8", maxBuffer: MAX_OUTPUT, timeout, signal })).stdout; }
  catch (error) { throw new Error(plainReason(error)); }
}
const lines = (text) => text.split("\n").filter(Boolean);
const records = (text) => text.split("\0").filter(Boolean);

// --- The temporary copy ---------------------------------------------------------
const open = new Set();
const remove = (dir) => { rmSync(dir, { recursive: true, force: true, maxRetries: 3 }); open.delete(dir); };
const STOPS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
const onStop = Object.fromEntries(Object.entries(STOPS).map(([signal, code]) => [signal, () => { for (const dir of [...open]) remove(dir); process.exit(code); }]));
function track(dir) {
  if (!open.size) for (const [signal, stop] of Object.entries(onStop)) process.on(signal, stop);
  open.add(dir);
}
function release(dir) {
  remove(dir);
  if (!open.size) for (const [signal, stop] of Object.entries(onStop)) process.off(signal, stop);
}

function downloaded(dir) {
  try { return readdirSync(join(dir, "objects/pack")).reduce((sum, name) => sum + (statSync(join(dir, "objects/pack", name), { throwIfNoEntry: false })?.size ?? 0), 0); } catch { return 0; }
}
async function clone(repo, address, options) {
  const tooBig = new AbortController();
  const watch = setInterval(() => { if (downloaded(repo.dir) > MAX_DOWNLOAD) tooBig.abort(); }, WATCH_MS);
  try { await git(repo, ["clone", "-q", "--bare", "--filter=blob:none", "--", address, repo.dir], { limit: FETCH_MS, signal: tooBig.signal, options }); }
  finally { clearInterval(watch); }
}

const githubAddress = (source) => `https://github.com/${source}.git`;
// remote: only the tests pass one.
export async function withHistory(source, { remote, deadline = Date.now() + FETCH_MS * 2 }, use) {
  const home = mkdtempSync(join(tmpdir(), "skilllineup-")); track(home);
  const repo = { home, dir: join(home, "r"), deadline };
  try {
    await clone(repo, (remote ?? githubAddress)(source), remote ? [] : ONLY_HTTPS);
    return await use(repo);
  } finally { release(home); }
}

// Path to fingerprint. Null when the folder is not there in that version. A
// failure is thrown, so that running out of time never looks like "removed".
export async function filesAt(repo, commit, folder) {
  const prefix = folder === "." ? "" : `${folder}/`;
  const found = records(await git(repo, ["-C", repo.dir, "ls-tree", "-r", "-z", "--full-tree", commit, ...(prefix ? ["--", prefix] : [])]));
  return found.length ? new Map(found.map((line) => {
    const tab = line.indexOf("\t"); const [mode, , id] = line.slice(0, tab).split(" ");
    return [line.slice(tab + 1 + prefix.length), { id, link: mode === "120000" }];
  })) : null;
}

// How many times the whole project changed after a version, and when it last did.
export async function changesAfter(repo, commit) {
  const count = await git(repo, ["-C", repo.dir, "rev-list", "--count", "--first-parent", `${commit}..HEAD`]);
  const [head, date, ...text] = (await git(repo, ["-C", repo.dir, "log", "-n", "1", "--format=%H%x09%cs%x09%s", "HEAD"])).trim().split("\t");
  return { count: Number(count), latest: { commit: head, date, text: text.join(" ") } };
}

export function shortList(paths) {
  let length = 0;
  return [...paths].sort((a, b) => (b === "SKILL.md") - (a === "SKILL.md")).slice(0, MAX_WATCHED).filter((path) => (length += path.length + 16) < MAX_WATCHED_LENGTH);
}
const literal = (path) => `:(top,literal)${path}`;
// Newest first, as the main branch had it: a draft on a side branch was not published. A skill at the top of a repository is followed by its own files,
// or every change to the whole project would count.
export async function versionsOf(repo, folder, paths) {
  const watched = folder === "." ? shortList(paths) : [folder];
  const text = await git(repo, ["-C", repo.dir, "log", "--first-parent", "-n", String(MAX_VERSIONS), "--format=%H%x09%cs%x09%s", "HEAD", "--", ...watched.map(literal)]);
  return lines(text).map((line) => { const [commit, date, ...rest] = line.split("\t"); return { commit, date, text: rest.join(" ") }; });
}

// Every folder that ever held a SKILL.md, with the fingerprints that file had.
export async function skillFolders(repo) {
  const text = await git(repo, ["-C", repo.dir, "log", "--first-parent", "-m", "--raw", "--no-abbrev", "--no-renames", "-z", "--format=", "HEAD", "--", ":(top,glob)**/SKILL.md"], { limit: FETCH_MS });
  const parts = records(text); const folders = new Map();
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const id = parts[i].trim().split(" ")[3]; const folder = posix.dirname(parts[i + 1]);
    folders.set(folder, (folders.get(folder) ?? new Set()).add(id));
  }
  return folders;
}
