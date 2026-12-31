// Pure rules for showing the library a page at a time.
import { countText } from "./search.js";

export const PAGE_SIZE = 25;

// ?show=50 keeps the open rows across a reload or the back button. Whole pages only.
export function readShown(queryString) {
  const asked = Number(new URLSearchParams(queryString).get("show"));
  if (!Number.isSafeInteger(asked) || asked <= PAGE_SIZE) return PAGE_SIZE;
  return Math.ceil(asked / PAGE_SIZE) * PAGE_SIZE;
}

export function withShown(query, shown) {
  if (shown <= PAGE_SIZE) return query;
  return `${query}${query ? "&" : "?"}show=${shown}`;
}

export const moreLabel = (remaining) => `Show ${Math.min(PAGE_SIZE, remaining)} more`;

export function pagedCountText(visible, matched, total) {
  if (visible === matched) return countText(matched, total);
  return `Showing ${visible} of ${matched} ${matched === total ? "" : "matching "}entries`;
}
