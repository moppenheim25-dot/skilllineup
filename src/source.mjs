// Where a lock entry says a skill came from. Anyone can write that line, so it is
// matched against a strict shape before it is shown or used in an address.
const REPOSITORY = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
const WEBSITE = /^(?=.{4,80}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
// "https://github.com/a/b.git" and "a/b" are the same place.
export const repositoryName = (source) => (typeof source === "string" ? source.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, "").replace(/\.git$/, "") : source);
export const isRepository = (source) => typeof source === "string" && REPOSITORY.test(source);
export const shownSource = (source) => (isRepository(repositoryName(source)) || (typeof source === "string" && WEBSITE.test(source)) ? repositoryName(source) : "[unusual source]");
const ownerOf = (source) => source.split("/")[0].toLowerCase();
// Other places the same author publishes from: renamed accounts and official sites.
const SAME_AUTHOR = [["shadcn/ui", "shadcn-ui/ui"], ["stripe/ai", "docs.stripe.com"], ["anthropics/skills", "anthropics/claude-plugins-official"]];
const isSame = (a, b) => a.toLowerCase() === b.toLowerCase();
export function sameAuthor(one, other) {
  const [a, b] = [repositoryName(one), repositoryName(other)];
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (isRepository(a) && isRepository(b) && ownerOf(a) === ownerOf(b)) return true;
  return SAME_AUTHOR.some((group) => [a, b].every((name) => group.some((place) => isSame(name, place))));
}
