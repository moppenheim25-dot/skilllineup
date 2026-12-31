// Fingerprints of a skill folder, for comparing files on disk with the version
// that was tested.
//   text: the way the skills CLI (1.13.1) fills computedHash in skills-lock.json.
//         It ignores CRLF versus LF, and skips metadata.json and Python caches.
//   raw:  every byte of the same files, so a line-ending change shows up too.
// Whatever neither covers (links, skipped files, setuid files, empty folders, oversized or
// special files) is listed in `odd`, and callers must not call that folder tested.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { join } from "node:path";

const SKIPPED_FILES = new Set(["metadata.json"]);
// macOS leaves these behind; anything else under that name is not ignored.
const DS_STORE_START = Buffer.from("\0\0\0\x01Bud1", "latin1");
export const isFinderFile = (name, path) => name === ".DS_Store" && readFileSync(path).subarray(0, DS_STORE_START.length).equals(DS_STORE_START);
const PYTHON_CACHES = new Set(["__pycache__", "__pypackages__"]); // appear when a skill's scripts run
const MAX_FILE_BYTES = 10_000_000;
const MAX_FILES = 20_000;
const MAX_DEPTH = 12;
const SPECIAL_MODE_BITS = 0o7000;

class TooBig extends Error {}

export const isOnlyCompiled = (folder) => readdirSync(folder, { withFileTypes: true }).every((item) => item.isFile() && item.name.endsWith(".pyc"));

function list(folder, prefix, depth, found) {
  if (depth > MAX_DEPTH) throw new TooBig();
  const names = readdirSync(folder);
  if (!names.length) found.odd.push("an empty folder");
  for (const name of names) {
    const path = join(folder, name); const stat = lstatSync(path);
    if (found.files.length + found.odd.length > MAX_FILES) throw new TooBig();
    if (stat.isDirectory()) {
      if (PYTHON_CACHES.has(name)) {
        if (isOnlyCompiled(path)) found.cache = true;
        else found.odd.push(`a ${name} folder with other files in it`);
      }
      else if (name === ".git") found.odd.push("a .git folder");
      else list(path, `${prefix}${name}/`, depth + 1, found);
    } else if (stat.isSymbolicLink()) found.odd.push("a link");
    else if (!stat.isFile()) found.odd.push("a special file");
    else if (stat.size > MAX_FILE_BYTES) found.odd.push("a very large file");
    else if (isFinderFile(name, path)) continue;
    else if ([".DS_Store", "Thumbs.db", "desktop.ini"].includes(name)) found.odd.push(`a ${name} file`);
    else if (SKIPPED_FILES.has(name) && !found.keepAll) found.odd.push(`a ${name} file`);
    else {
      if (stat.mode & SPECIAL_MODE_BITS) found.odd.push("a file with special permissions");
      found.files.push(prefix + name);
    }
  }
}

const unixLines = (content) => content.includes(0) || !content.includes("\r\n") ? content
  : Buffer.from(content.toString("latin1").replaceAll("\r\n", "\n"), "latin1");
const add = (hash, path, content) => hash.update(path).update("\0").update(String(content.length)).update("\0").update(content);

// rewrite: undoes what an installer added. Every file is then read, metadata.json too.
export function inspectSkill(folder, rewrite) {
  const found = { files: [], odd: [], cache: false, keepAll: Boolean(rewrite) };
  const text = createHash("sha256"); const raw = createHash("sha256");
  try {
    list(realpathSync(folder), "", 0, found);
    for (const file of found.files.map((f) => Buffer.from(f)).sort(Buffer.compare)) {
      const read = readFileSync(join(folder, file.toString()));
      const content = rewrite ? rewrite(file.toString(), read) : read;
      add(text, file, unixLines(content)); add(raw, file, content);
    }
  }
  catch (error) {
    if (["EACCES", "EPERM"].includes(error.code)) return { text: null, raw: null, odd: ["you do not have permission to read all of it"] };
    if (error instanceof TooBig) return { text: null, raw: null, odd: ["too many files or folders to read"] };
    throw error;
  }
  return { text: text.digest("hex"), raw: raw.digest("hex"), odd: [...new Set(found.odd)], cache: found.cache };
}
