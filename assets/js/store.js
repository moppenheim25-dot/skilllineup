// The lineup: a list of entry ids, kept in localStorage when the browser allows it.
export const LINEUP_KEY = "skilllineup.lineup";
const MAX_IDS = 200;

export function parseIds(input) {
  const list = Array.isArray(input) ? input : typeof input === "string" ? input.split(",") : [];
  const numbers = list
    .filter((v) => typeof v === "number" || typeof v === "string")
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);
  return [...new Set(numbers)].slice(0, MAX_IDS);
}

export const addIds = (ids, more) => parseIds([...ids, ...more]);
// Unknown entries and ones that did not pass never reach a plan.
export const addableIds = (ids, byId) => ids.filter((id) => byId.get(id)?.addable);
export const removeId = (ids, id) => ids.filter((other) => other !== id);
export const toggleId = (ids, id) => (ids.includes(id) ? removeId(ids, id) : addIds(ids, [id]));

function parseStored(raw) {
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? parseIds(value) : [];
  } catch {
    return [];
  }
}

// getStorage is a function because merely reading window.localStorage can throw.
export function createStore(getStorage) {
  let unsaved = null; // holds the lineup only when saving does not work

  const read = () => {
    if (unsaved) return unsaved;
    try {
      return parseStored(getStorage().getItem(LINEUP_KEY));
    } catch {
      return [];
    }
  };

  const write = (ids) => {
    const clean = parseIds(ids);
    try {
      getStorage().setItem(LINEUP_KEY, JSON.stringify(clean));
      unsaved = null;
      return true;
    } catch {
      unsaved = clean;
      return false;
    }
  };

  return { read, write };
}
