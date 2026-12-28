import type { AgentHistorySearchHit } from "@getpaseo/protocol/messages";

type Match = Pick<AgentHistorySearchHit, "count" | "terms" | "snippet">;
const words = /[\p{L}\p{N}]+(?:['’‘ʼ`][\p{L}\p{N}]+)*/gu;
const slavic =
  "ться ися ючи ущи ати ети ити яти ами ями ах ях ов ев єв ив їв ин їн ий ій ый ая яя ие ые ии ши ше ти ті ть ся сь ли ло ла ле ни ну на но не ам ям ує ює у ю и і ы а я е о є ї ь ъ ш".split(
    " ",
  );
const latin = "ingly izing ings ying edly ied ies ing ers ed es ly s".split(" ");

function fold(token: string) {
  return token
    .toLowerCase()
    .replace(/['’‘ʼ`]/gu, "")
    .replace(/ё/gu, "е");
}

// The fork's lang-match suffixes, without the typo/subsequence tiers. Strip
// endings before folding й so that який and яка both reduce to як.
function stem(word: string) {
  const suffixes = /\p{Script=Cyrillic}/u.test(word) ? slavic : latin;
  for (let i = 0; i < 2; i++) {
    const ending = suffixes.find((x) => word.endsWith(x));
    if (!ending || word.length - ending.length < 2 || (ending === "s" && word.endsWith("ss")))
      break;
    word = word.slice(0, -ending.length);
  }
  return word.replace(/й/gu, "і");
}

function strict(token: string) {
  return token.length < 3 || /^\p{N}+$/u.test(token);
}
function similarStems(a: string, b: string) {
  return (
    a === b ||
    (Math.min(a.length, b.length) >= 3 &&
      Math.abs(a.length - b.length) <= 3 &&
      (a.startsWith(b) || b.startsWith(a)))
  );
}

// A contentless, detail=none trigram index accepts only three-codepoint
// phrases. Separating folded words with spaces also indexes short stems.
export function indexText(blocks: readonly string[]) {
  const text = blocks.join("\n").replaceAll("\0", " ");
  const folded = Array.from(text.matchAll(words), ([word]) => fold(word).replace(/й/gu, "і"));
  return text.toLowerCase() + "\n " + folded.join(" ") + " ";
}

function ftsQuery(parts: string[]) {
  const grams = new Set<string>();
  for (const part of parts) {
    const chars = Array.from(part);
    for (let i = 0; i + 2 < chars.length && grams.size < 12; i++) {
      const gram = chars.slice(i, i + 3).join("");
      if (!gram.includes("\0")) grams.add('"' + gram.replaceAll('"', '""') + '"');
    }
  }
  return [...grams].join(" AND ") || null;
}

export function historyMatcher(input: string, mode: "literal" | "words" = "literal") {
  const query = input.trim();
  const tokens =
    mode === "words" ? [...new Set(Array.from(query.matchAll(words), ([word]) => fold(word)))] : [];
  const loose = tokens
    .filter((token) => !strict(token))
    .map((token) => ({ token, root: stem(token) }));
  const exact = new Set(tokens);
  function acceptWord(word: string, missing: Set<string>) {
    let matched = exact.has(word);
    if (matched) missing.delete(word);
    if (!loose.length) return matched;
    const root = stem(word);
    for (const entry of loose) {
      if (similarStems(entry.root, root)) {
        missing.delete(entry.token);
        matched = true;
      }
    }
    return matched;
  }
  const literal = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  // A stem can be up to three letters shorter than the query. Only
  // require the common initial letters in FTS; verify the rest below.
  const fts = ftsQuery(
    mode === "literal"
      ? [query.toLowerCase()]
      : tokens.map((token) => {
          const prefix = strict(token) ? token.replace(/й/gu, "і") + " " : stem(token).slice(0, 2);
          return " " + prefix;
        }),
  );
  function match(blocks: readonly string[]): Match | null {
    if (!query || (mode === "words" && !tokens.length)) return null;
    const missing = new Set(tokens);
    let count = 0,
      snippet = "";
    const terms = new Set<string>();
    for (const block of blocks) {
      for (const result of block.matchAll(mode === "literal" ? literal : words)) {
        const term = result[0];
        if (mode === "words" && !acceptWord(fold(term), missing)) continue;
        if (!count) {
          const start = Math.max(0, result.index - 80);
          const end = result.index + 180;
          snippet =
            (start ? "…" : "") +
            block.slice(start, end).replace(/\s+/gu, " ") +
            (end < block.length ? "…" : "");
        }
        count++;
        if (terms.size < 32) terms.add(term);
      }
    }
    return count && missing.size === 0 ? { count, snippet, terms: [...terms] } : null;
  }
  return { fts, match };
}
