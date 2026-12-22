// @ts-self-types="./tifinagh.d.ts"
/**
 * @atlantica/tifinagh: Deterministic 3-script Moroccan Tamazight converter.
 * Supports IRCAM Neo-Tifinagh, everyday Moroccan Latin, and Moroccan Arabic script.
 * Zero runtime dependencies; works in Node.js, Cloudflare Workers, Deno, Bun, and browsers.
 */

export const LATIN_TO_TIFINAGH = Object.freeze({
  a: "ⴰ", b: "ⴱ", c: "ⵛ", d: "ⴷ", ḍ: "ⴹ", e: "ⴻ",
  f: "ⴼ", g: "ⴳ", ǧ: "ⴶ", ğ: "ⴶ", h: "ⵀ", ḥ: "ⵃ",
  i: "ⵉ", j: "ⵊ", k: "ⴽ", l: "ⵍ", m: "ⵎ", n: "ⵏ",
  o: "ⵓ", p: "ⵒ", q: "ⵇ", r: "ⵔ", ṛ: "ⵕ", s: "ⵙ",
  ṣ: "ⵚ", t: "ⵜ", ṭ: "ⵟ", u: "ⵓ", v: "ⵠ", w: "ⵡ",
  x: "ⵅ", y: "ⵢ", z: "ⵣ", ẓ: "ⵥ", ɛ: "ⵄ", ʕ: "ⵄ",
  ɣ: "ⵖ", ʷ: "ⵯ", ṯ: "ⵜ", ḏ: "ⴷ", č: "ⵛ", š: "ⵛ",
  ž: "ⵊ",
});

export const TIFINAGH_TO_LATIN = Object.freeze({
  "ⴰ": "a", "ⴱ": "b", "ⵛ": "c", "ⴷ": "d", "ⴹ": "ḍ", "ⴻ": "e",
  "ⴼ": "f", "ⴳ": "g", "ⴶ": "ǧ", "ⵀ": "h", "ⵃ": "ḥ", "ⵉ": "i",
  "ⵊ": "j", "ⴽ": "k", "ⵍ": "l", "ⵎ": "m", "ⵏ": "n", "ⵓ": "u",
  "ⵒ": "p", "ⵇ": "q", "ⵔ": "r", "ⵕ": "ṛ", "ⵙ": "s", "ⵚ": "ṣ",
  "ⵜ": "t", "ⵟ": "ṭ", "ⵡ": "w", "ⵅ": "x", "ⵢ": "y", "ⵣ": "z",
  "ⵥ": "ẓ", "ⵄ": "ɛ", "ⵖ": "ɣ", "ⵯ": "ʷ", "ⵠ": "v",
  // Tarifit letter outside the IRCAM set: read, but never written
  "ⵞ": "č",
});

export const LATIN_DIGRAPHS_TO_TIFINAGH = Object.freeze({
  gh: "ⵖ",
  kh: "ⵅ",
  ch: "ⵛ",
});

export const LATIN_DIGRAPHS_TO_ARABIC = Object.freeze({
  gh: "غ",
  kh: "خ",
  ch: "ش",
  sh: "ش",
  dj: "ج",
  ts: "تس",
  dz: "دز",
  "gʷ": "گو",
  "kʷ": "كو",
  gw: "گو",
  kw: "كو",
});

export const LATIN_TO_ARABIC = Object.freeze({
  a: "ا", b: "ب", c: "ش", č: "ش", š: "ش", d: "د",
  ḍ: "ض", ḏ: "د", e: "", f: "ف", g: "گ", ǧ: "ج",
  ğ: "ج", h: "ه", ḥ: "ح", i: "ي", j: "ج", k: "ك",
  l: "ل", m: "م", n: "ن", o: "و", p: "پ", q: "ق",
  r: "ر", ṛ: "ر", s: "س", ṣ: "ص", t: "ت", ṭ: "ط",
  ṯ: "ت", u: "و", v: "ڤ", w: "و", x: "خ", y: "ي",
  z: "ز", ẓ: "ز", ž: "ج", ɛ: "ع", ʕ: "ع", ɣ: "غ",
  ʷ: "و",
});

export const ARABIZI_TO_ARABIC = Object.freeze({
  3: "ع",
  7: "ح",
  9: "ق",
});

export const ARABIC_TO_LATIN = Object.freeze({
  "ا": "a", "أ": "a", "إ": "i", "آ": "a", "ب": "b", "پ": "p",
  "ت": "t", "ث": "t", "ج": "j", "ح": "ḥ", "خ": "x", "د": "d",
  "ذ": "d", "ر": "r", "ز": "z", "س": "s", "ش": "c", "ص": "ṣ",
  "ض": "ḍ", "ط": "ṭ", "ظ": "ẓ", "ع": "ɛ", "غ": "gh", "ف": "f",
  "ڤ": "v", "ق": "q", "ك": "k", "ک": "k", "گ": "g", "ڨ": "g",
  "ل": "l", "م": "m", "ن": "n", "ه": "h", "ة": "t", "و": "u",
  "ؤ": "u", "ي": "i", "ى": "a", "ئ": "i", "ء": "",
});

const VARIANT_FOLD = Object.freeze({
  Ɣ: "ɣ", ġ: "ɣ", Ġ: "ɣ", ḫ: "x", Ḫ: "x", ε: "ɛ", Ε: "ɛ",
  ž: "j", Ž: "j", "‐": "-", "‑": "-", "ꞌ": "'", "’": "'",
});

export const PUNCTUATION = new Set(
  " .,!?;:()[]{}«»\"'’‘“”…-–—/\\|@#%&*+=_~`^$،؛؟۔\n\t0123456789".split(""),
);

const EDGE_PUNCTUATION = new Set(
  [...PUNCTUATION].filter((ch) => ch < "0" || ch > "9"),
);

const TIFINAGH_RE = /[\u2D30-\u2D7F]/;
const ARABIC_RE = /[\u0600-\u06FF]/;
const LETTER_RE = /\p{L}/u;
const LATIN_LETTER_RE = /[\p{Script=Latin}εΕ]/u;
const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;
const IRCAM_TIFINAGH_CHARS = Object.keys(TIFINAGH_TO_LATIN).join("");
const TIFINAGH_RUN_RE = new RegExp(
  `[${IRCAM_TIFINAGH_CHARS}]+(?:\\s+[${IRCAM_TIFINAGH_CHARS}]+)*`,
  "g",
);

// š becomes c, except before h: "ch" would read as one sound
const foldVariants = (text) =>
  [...text.replace(/[šŠ](?![hH])/g, "c")].map((ch) => VARIANT_FOLD[ch] ?? ch).join("");

const isLatinLetter = (ch) => LETTER_RE.test(ch) && LATIN_LETTER_RE.test(ch);

const hasLatinLetter = (text) => [...text].some(isLatinLetter);

function splitEdgePunctuation(word) {
  const chars = [...word];
  let start = 0;
  let end = chars.length;
  while (start < end && EDGE_PUNCTUATION.has(chars[start])) {
    start += 1;
  }
  while (end > start && EDGE_PUNCTUATION.has(chars[end - 1])) {
    end -= 1;
  }
  return [
    chars.slice(0, start).join(""),
    chars.slice(start, end).join(""),
    chars.slice(end).join(""),
  ];
}

export function isTifinagh(text) {
  return TIFINAGH_RE.test(text);
}

export function detectScript(text) {
  if (TIFINAGH_RE.test(text)) return "tifinagh";
  if (ARABIC_RE.test(text)) return "arabic";
  return "latin";
}

export function scriptRatios(text) {
  const chars = [...text.normalize("NFC")];
  let total = 0;
  let tifinagh = 0;
  let latin = 0;
  let arabic = 0;
  for (const ch of chars) {
    const isTif = TIFINAGH_RE.test(ch);
    const isArab = ARABIC_RE.test(ch);
    if (LETTER_RE.test(ch) || isTif || isArab) {
      total += 1;
    }
    if (isTif) tifinagh += 1;
    if (isLatinLetter(ch)) latin += 1;
    if (isArab) arabic += 1;
  }
  const denom = Math.max(1, total);
  return {
    tifinagh: tifinagh / denom,
    latin: latin / denom,
    arabic: arabic / denom,
  };
}

export function tifinaghToLatinStrict(text, { useGh = false } = {}) {
  const out = [];
  for (const ch of text.normalize("NFC")) {
    if (ch in TIFINAGH_TO_LATIN) {
      out.push(useGh && ch === "ⵖ" ? "gh" : TIFINAGH_TO_LATIN[ch]);
    } else if (PUNCTUATION.has(ch)) {
      out.push(ch);
    } else {
      return null;
    }
  }
  return out.join("");
}

export function latinToTifinaghStrict(text, { dropSchwa = true } = {}) {
  const chars = [...foldVariants(text.normalize("NFC")).toLowerCase()];
  const out = [];
  for (let i = 0; i < chars.length; ) {
    const ch = chars[i];
    if (ch === "e" && dropSchwa) {
      i += 1;
      continue;
    }
    const pair = i + 1 < chars.length ? ch + chars[i + 1] : "";
    if (pair in LATIN_DIGRAPHS_TO_TIFINAGH) {
      out.push(LATIN_DIGRAPHS_TO_TIFINAGH[pair]);
      i += 2;
      continue;
    }
    if (ch in LATIN_TO_TIFINAGH) {
      out.push(LATIN_TO_TIFINAGH[ch]);
    } else if (PUNCTUATION.has(ch)) {
      out.push(ch);
    } else {
      return null;
    }
    i += 1;
  }
  return out.join("");
}

export function canonicalLatin(text, { dropSchwa = true } = {}) {
  let normalized = foldVariants(text.normalize("NFC")).toLowerCase();
  if (dropSchwa) {
    normalized = normalized.replace(/e/g, "");
  }
  return normalized
    .replace(/o/g, "u")
    .replace(/[čš]/g, "c")
    .replace(/ž/g, "j")
    .replace(/ʕ/g, "ɛ")
    .replace(/ğ/g, "ǧ")
    .replace(/ṯ/g, "t")
    .replace(/ḏ/g, "d")
    .replace(/ɣ/g, "gh");
}

export function arabicToLatin(text) {
  const cleaned = text.normalize("NFC").replace(ARABIC_DIACRITICS_RE, "");
  return [...cleaned].map((ch) => ARABIC_TO_LATIN[ch] ?? ch).join("");
}

export function toLatin(text) {
  let normalized = text.normalize("NFC").trim();
  if (!normalized) return "";
  if (isTifinagh(normalized)) {
    const strict = tifinaghToLatinStrict(normalized, { useGh: true });
    if (strict !== null) return strict;
    normalized = [...normalized]
      .map((ch) => (ch in TIFINAGH_TO_LATIN ? (ch === "ⵖ" ? "gh" : TIFINAGH_TO_LATIN[ch]) : ch))
      .join("");
  }
  if (ARABIC_RE.test(normalized)) {
    normalized = arabicToLatin(normalized);
  }
  return foldVariants(normalized).replace(/ɣ/g, "gh");
}

export function toTifinagh(text, { dropSchwa = true } = {}) {
  const normalized = text.normalize("NFC").trim();
  if (!normalized) return "";
  if (isTifinagh(normalized) && !ARABIC_RE.test(normalized) && !hasLatinLetter(normalized)) {
    return normalized;
  }
  const latin = toLatin(normalized);
  const strict = latinToTifinaghStrict(latin, { dropSchwa });
  if (strict !== null) return strict;

  const chars = [...latin.toLowerCase()];
  const out = [];
  for (let i = 0; i < chars.length; ) {
    const ch = chars[i];
    if (ch === "e" && dropSchwa) {
      i += 1;
      continue;
    }
    const pair = i + 1 < chars.length ? ch + chars[i + 1] : "";
    if (pair in LATIN_DIGRAPHS_TO_TIFINAGH) {
      out.push(LATIN_DIGRAPHS_TO_TIFINAGH[pair]);
      i += 2;
      continue;
    }
    out.push(LATIN_TO_TIFINAGH[ch] ?? ch);
    i += 1;
  }
  return out.join("");
}

function latinWordToArabic(word, { arabizi = false } = {}) {
  const normalized = word.normalize("NFC");
  if (!normalized) return "";
  const [prefix, core, suffix] = splitEdgePunctuation(normalized);
  if (!core) return normalized;
  const chars = [...core.toLowerCase()];
  const out = [];
  for (let i = 0; i < chars.length; ) {
    const pair = i + 1 < chars.length ? chars[i] + chars[i + 1] : "";
    if (pair in LATIN_DIGRAPHS_TO_ARABIC) {
      out.push(LATIN_DIGRAPHS_TO_ARABIC[pair]);
      i += 2;
      continue;
    }
    const ch = chars[i];
    if (i === 0 && ch === "i") {
      out.push(chars.length > 1 ? "إي" : "إ");
      i += 1;
      continue;
    }
    if (i === 0 && (ch === "u" || ch === "o")) {
      out.push(chars.length > 1 ? "أو" : "أ");
      i += 1;
      continue;
    }
    if (i === 0 && ch === "a") {
      if (chars.length > 1 && chars[1] === "a") {
        out.push("آ");
        i += 2;
      } else {
        out.push("أ");
        i += 1;
      }
      continue;
    }
    const mapped =
      arabizi && ch in ARABIZI_TO_ARABIC
        ? ARABIZI_TO_ARABIC[ch]
        : ch in LATIN_TO_ARABIC
          ? LATIN_TO_ARABIC[ch]
          : ch;
    if (
      mapped &&
      out.length &&
      out[out.length - 1] === mapped &&
      mapped !== "ا" &&
      mapped !== "و" &&
      mapped !== "ي" &&
      ARABIC_RE.test(mapped)
    ) {
      i += 1;
      continue;
    }
    out.push(mapped);
    i += 1;
  }
  return prefix + out.join("") + suffix;
}

export function toArabic(text, { arabizi = false } = {}) {
  const normalized = text.normalize("NFC").trim();
  if (!normalized) return "";
  if (ARABIC_RE.test(normalized) && !isTifinagh(normalized) && !hasLatinLetter(normalized)) {
    return normalized;
  }
  const latin = toLatin(normalized);
  return latin
    .split(/(\s+)/)
    .map((part) => (!part || /^\s+$/.test(part) ? part : latinWordToArabic(part, { arabizi })))
    .join("");
}

export function convert(text, script = "tifinagh", options = {}) {
  const target = String(script || "tifinagh").trim().toLowerCase();
  if (target === "tifinagh") return toTifinagh(text, options);
  if (target === "latin") return toLatin(text);
  if (target === "arabic") return toArabic(text, options);
  throw new RangeError(`Unsupported Tamazight script: ${script} (expected tifinagh|latin|arabic)`);
}

export function allScripts(text, options = {}) {
  return {
    latin: toLatin(text),
    tifinagh: toTifinagh(text, options),
    arabic: toArabic(text, options),
  };
}

export function annotateTifinagh(text) {
  return text.replace(TIFINAGH_RUN_RE, (run) => {
    const latin = tifinaghToLatinStrict(run, { useGh: true });
    return latin ? `${run} [${latin}]` : run;
  });
}
