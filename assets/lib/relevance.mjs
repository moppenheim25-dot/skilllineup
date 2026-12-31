// Matching a plain-language request to library entries.
const words1 = (text) => new Set(text.split(" "));
const FILLER = words1("a an the of and or for to in on with my me our your this that it is are be i we need want at by from as so " +
  "make build write add get use using find help please some new page site website app application project create not can cannot dont do does " +
  "how have has what which when idea sure keep user users up into let like something good look really very more tell if");
// Said about nearly everything, so they help order results but cannot earn a place alone.
const WEAK = words1("ci node backend express server api improve review fix check better best practice skill tool library package component code web ui react data design image work audit doc view file level input message video app generation text");
// How people say it, and how the library says it.
const PHRASES = [
  [/\b(break(s|ing)?|broke|got|gets?)\s+into\s+(my\s+|our\s+|their\s+)?(\w+\s+)?(accounts?|site|server|app|website)\b|\bsteal(s|ing)?\s+(\w+\s+){0,3}(data|info\w*|passwords?|accounts?|details)\b/gi, "security"],
  [/\bfeels?\s+(nice|good|satisfying)\s+(when|to)\b[^.,;]*?\b(press|click|tap|hover)\w*/gi, "motion polish"],
  [/\bhelm charts?\b/gi, "helm"], [/\bgoogle\s+(login|log[\s-]?in|sign[\s-]?in|auth\w*|oauth)\b/gi, "login auth"],
  [/copy(ing)?\s+(\w+\s+)?to\s+(the\s+)?clipboard/gi, "clipboard"], [/\bqr[\s-]?codes?/gi, "qrcode"],
  [/\b(dark|light)[\s-]?(mode|theme)/gi, "color token"], [/\bimages?\s+(are|is)\s+(too\s+|so\s+)?(big|large|heavy)|\b(shrink|compress)\w*/gi, "compress"], [/\breact[\s-]native\b/gi, "expo"],
  [/\bcode review\b|\breview\s+(my\s+|this\s+|the\s+)?(code|pr|pull request|diff)\b/gi, "codereview"], [/\bpush notifications?/gi, "webpush"],
  [/\b(git\s+)?commit messages?/gi, "commitmessage"], [/\bcolou?r picker/gi, "colorpicker"], [/\bdate format\w*/gi, "dateformat"], [/\bre-?render\w*/gi, "rerender"],
  [/\b(sign|log)[\s-]?(in|up)(\s+with\s+\w+)?\b/gi, "login"], [/\b(takes?|taking) (forever|ages|too long)( to load)?|\bload(ing)? times?\b/gi, "performance"],
  [/\b(hack(ed|ers?|ing)?|hackable)\b/gi, "security"], [/\bchat\s?bots?\b/gi, "ai chat"], [/\bvisitors?\b/gi, "analytics"],
  [/\b(homepage|landing page|marketing|website|page) (text|words|wording)\b/gi, "copywriting"], [/\beasier to read|\breadab\w+/gi, "typography"],
  [/\b(package|dependency|dependencies|library) (is |are )?(risky|trustworthy|dangerous|malicious)\b/gi, "supply chain"],
  [/\ba11y\b/gi, "accessibility"], [/\bgenerat(e|ing)\s+(an?\s+)?(image|picture|photo)s?/gi, "flux image"], [/\bflow\s?charts?/gi, "diagram"],
  [/infinite[\s-]scroll(ing)?/gi, "virtualization"],
  // Working with agents: who does what to whom decides which entry is meant.
  [/\b(test|evaluate|evals?|score|benchmark)\s+(\w+\s+){0,3}(agents?|prompts?|llms?)\b/gi, "evals promptfoo"],
  [/\blet\s+(\w+\s+){0,2}agents?\s+(use|control|click|browse)\b.*?\b(site|website|app|page)\b/gi, "webmcp"],
  [/\b(app|ui|widget|screen|interface|form|dashboard)s?\s+(inside|in|for)\s+(chatgpt|claude)\b(\s+(or|and)\s+(chatgpt|claude)\b)?/gi, "mcp chat ui"],
  [/\b(ai|model|llm|agent)\s+(to\s+)?(generate|build|draw|make)s?\s+(the\s+|a\s+|my\s+)?(ui|interface|screens?)\b/gi, "generative json render"],
  [/\bwhat\s+(my|the|an)\s+(\w+\s+)?agent\s+(actually\s+|really\s+)?(did|does|changed)\b|\bdid\s+(my|the)\s+(\w+\s+)?agent\s+(actually|really)\b.*/gi, "agent trace session"],
  [/\b(query|search|read|analy[sz]e)\s+(\w+\s+){0,3}(csv|parquet)\b/gi, "duckdb sql"],
  [/\b(explain|show)\s+how\s+(\w+\s+){0,3}(engine|motor|machine|pump|lock|gear\w*|clock|watch|brake|valve|turbine|mechanism)s?\s+works?\b|\bhow\s+(\w+\s+){1,4}works?\s+in\s+3d\b/gi, "explainer inkworks"],
  [/\bno longer\b|\bno more\b|\bno idea\b|\bnot sure\b/gi, " "], [/web[\s-]?scrap(ing|er|e)/gi, "scraping"],
  [/\b(review|audit|critique|check)\s+(the|my|our|this)?\s*(design|ui|ux|site|page|website|interface)\b(?!'s|\s+(for|speed|seo))/gi, "uiaudit"],
  [/(look|feel)s?\s+(a lot |much |more )?(better|nicer|good|great|professional|premium|polished|modern)|\b(ugly|generic)\b|ai[\s-](generated|slop|made|looking)|vibe[\s-]?coded/gi, "anti-slop"],
  [/\b(page|site|app|website|it|load(s|ing)?)\s+(is\s+|too\s+|so\s+|really\s+)*slow(ly)?\b|\b(faster|slow|speed up|page speed)\b/gi, "performance"],
];
const RELATED = {
  phone: ["mobile"], iphone: ["mobile"],
  vulnerability: ["security"], secret: ["security"], secure: ["security"], injection: ["security"], sql: ["postgres"],
  bug: ["debugging"], excel: ["spreadsheet"], notification: ["toast"], database: ["postgres"], drag: ["dnd"],
  authentication: ["auth", "login"], login: ["auth"], signin: ["auth", "login"], a11y: ["accessible", "accessibility"], accessibility: ["accessible"], accessible: ["accessibility"],
  video: ["remotion"], record: ["video"], google: ["ranking", "seo"], responsive: ["mobile"], graph: ["chart"], visualization: ["chart"],
  apple: ["clean", "calm", "tactile"], sport: ["film", "cinematic", "bold"], film: ["cinematic"], premium: ["luxury", "refined"],
  dashboard: ["dense", "chart"], admin: ["dashboard"], fun: ["playful"], ai: ["glass", "modern"], chat: ["ai"], landing: ["bold"],
  dark: ["cinematic"], minimal: ["clean"], animation: ["motion", "tactile"],
};
const stem = (word) => word.replace(/ies$/, "y").replace(/([^s])s$/, "$1");
const words = (text) => String(text ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(stem);
const meaningful = (text) => [...new Set(words(text.replace(/n't\b/gi, "nt")).filter((w) => !FILLER.has(w)))];

// "no heavy 3D" must not find 3D libraries. "The button is not accessible" must
// still find accessibility, so "not" counts only at the start of a clause.
const NEGATION = /(?:\b(?:no|without|avoid|never use|skip|(?:do not|don'?t)\s+(?:use|want|need|add|like))|(?:^|[,.;(]\s*|\bbut\s+)not)\s+([^,.;]+?)(?=\s+(?:but|and|with|need|just)\b|[,.;)]|$)/gi;
export function splitWishes(text) {
  const plain = PHRASES.reduce((t, [pattern, said]) => t.replace(pattern, ` ${said} `), String(text));
  return { wants: meaningful(plain.replace(NEGATION, " ")), avoids: meaningful([...plain.matchAll(NEGATION)].map((m) => m[1]).join(" ")) };
}

const LABEL_WEIGHT = 3; // names and tags say what an entry is; job and category mention more in passing
const fieldsOf = (e) => [[e.name, 4], [e.taste_tags.join(" "), LABEL_WEIGHT], [e.job, 2], [e.category, 2]]
  .map(([text, weight]) => [new Set(words(text)), weight]);

export function matcher(library) {
  // A word few entries use says more about what is wanted than a common one.
  const usedBy = new Map();
  for (const e of library) for (const w of new Set(fieldsOf(e).flatMap(([set]) => [...set]))) usedBy.set(w, (usedBy.get(w) ?? 0) + 1);
  const rarity = (word) => Math.log(1 + library.length / (usedBy.get(word) ?? library.length)) / Math.log(1 + library.length);

  return function relevance(e, wants, avoids = []) {
    const fields = fieldsOf(e);
    const isAvoided = avoids.some((word) => fields.some(([set, weight]) => weight >= LABEL_WEIGHT && set.has(word)) ||
      (word === "react" && e.needs === "react") || (word === "tailwind" && /tailwind/i.test(e.stack) && !/css or tailwind/i.test(e.stack)));
    if (isAvoided) return -Infinity;
    const score = (word) => fields.reduce((sum, [set, weight]) => sum + (set.has(word) ? weight : 0), 0) * rarity(word) * (WEAK.has(word) ? 0.3 : 1);
    const related = (word) => Math.max(0, ...(RELATED[word] ?? []).map((w) => score(stem(w))));
    const scores = wants.map((word) => score(word) + related(word) / 2);
    // One word in passing is not a match: it takes a name or tag, or two words of the job.
    const labels = new Set(fields.filter(([, weight]) => weight >= LABEL_WEIGHT).flatMap(([set]) => [...set]));
    const strong = wants.filter((w) => !WEAK.has(w));
    if (!strong.length && wants.every((w) => w === "better" || w === "fix" || w === "improve")) return 0;
    const inLabel = strong.some((w) => labels.has(w) || (RELATED[w] ?? []).some((other) => labels.has(stem(other))));
    if (strong.length && !inLabel && strong.filter((w) => score(w) > 0).length < 2) return 0;
    const covered = scores.filter((s) => s > 0).length / (wants.length || 1); // matching the whole request beats one strong word
    return scores.reduce((sum, s) => sum + s, 0) * (0.5 + covered / 2);
  };
}
