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
  ž: "ⵣ",
});

export const TIFINAGH_TO_LATIN = Object.freeze({
  "ⴰ": "a", "ⴱ": "b", "ⵛ": "c", "ⴷ": "d", "ⴹ": "ḍ", "ⴻ": "e",
  "ⴼ": "f", "ⴳ": "g", "ⴶ": "ǧ", "ⵀ": "h", "ⵃ": "ḥ", "ⵉ": "i",
  "ⵊ": "j", "ⴽ": "k", "ⵍ": "l", "ⵎ": "m", "ⵏ": "n", "ⵓ": "u",
  "ⵒ": "p", "ⵇ": "q", "ⵔ": "r", "ⵕ": "ṛ", "ⵙ": "s", "ⵚ": "ṣ",
  "ⵜ": "t", "ⵟ": "ṭ", "ⵡ": "w", "ⵅ": "x", "ⵢ": "y", "ⵣ": "z",
  "ⵥ": "ẓ", "ⵄ": "ɛ", "ⵖ": "ɣ", "ⵯ": "ʷ", "ⵠ": "v",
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
  ʷ: "و", 3: "ع", 7: "ح", 9: "ق",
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
  ġ: "ɣ", Ġ: "ɣ", ḫ: "x", Ḫ: "x", ε: "ɛ", Ε: "ɛ",
  š: "c", Š: "c", ž: "j", Ž: "j", "‐": "-", "‑": "-", "ꞌ": "'", "’": "'",
});

export const PUNCTUATION = new Set(
  " .,!?;:()[]{}«»\"'’‘“”…-–—/\\|@#%&*+=_~`^$،؛؟۔\n\t0123456789".split(""),
);

const TIFINAGH_RE = /[\u2D30-\u2D7F]/;
const ARABIC_RE = /[\u0600-\u06FF]/;
const LATIN_OR_ARABIC_RE = /[A-Za-z\u0600-\u06FF]/;
const LATIN_RE = /[A-Za-z]/;
const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u0640]/g;
const TIFINAGH_RUN_RE = /[ⴰ-⵿]+(?:\s+[ⴰ-⵿]+)*/g;

const foldVariants = (text) =>
  [...text].map((ch) => VARIANT_FOLD[ch] ?? ch).join("");

export function isTifinagh(text) {
  return TIFINAGH_RE.test(text);
}

export function detectScript(text) {
  if (TIFINAGH_RE.test(text)) return "tifinagh";
  if (ARABIC_RE.test(text)) return "arabic";
  return "latin";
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

export function arabicToLatin(text) {
  const cleaned = text.normalize("NFC").replace(ARABIC_DIACRITICS_RE, "");
  return [...cleaned].map((ch) => ARABIC_TO_LATIN[ch] ?? ch).join("");
}

export function toLatin(text) {
  const normalized = text.normalize("NFC").trim();
  if (!normalized) return "";
  if (isTifinagh(normalized)) {
    const strict = tifinaghToLatinStrict(normalized, { useGh: true });
    if (strict !== null) return strict;
    return [...normalized]
      .map((ch) => (ch in TIFINAGH_TO_LATIN ? (ch === "ⵖ" ? "gh" : TIFINAGH_TO_LATIN[ch]) : ch))
      .join("");
  }
  if (ARABIC_RE.test(normalized)) {
    return arabicToLatin(normalized);
  }
  return foldVariants(normalized).replace(/ɣ/g, "gh");
}

export function toTifinagh(text, { dropSchwa = true } = {}) {
  const normalized = text.normalize("NFC").trim();
  if (!normalized) return "";
  if (isTifinagh(normalized) && !LATIN_OR_ARABIC_RE.test(normalized)) {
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

function latinWordToArabic(word) {
  const chars = [...word.normalize("NFC").toLowerCase()];
  if (!chars.length) return "";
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
      out.push(chars.length > 1 && chars[1] !== "a" ? "أ" : "آ");
      i += 1;
      continue;
    }
    const mapped = ch in LATIN_TO_ARABIC ? LATIN_TO_ARABIC[ch] : ch;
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
  return out.join("");
}

export function toArabic(text) {
  const normalized = text.normalize("NFC").trim();
  if (!normalized) return "";
  if (ARABIC_RE.test(normalized) && !isTifinagh(normalized) && !LATIN_RE.test(normalized)) {
    return normalized;
  }
  const latin = toLatin(normalized);
  return latin
    .split(/(\s+)/)
    .map((part) => (!part || /^\s+$/.test(part) ? part : latinWordToArabic(part)))
    .join("");
}

export function convert(text, script = "tifinagh", options = {}) {
  const target = String(script || "tifinagh").trim().toLowerCase();
  if (target === "tifinagh") return toTifinagh(text, options);
  if (target === "latin") return toLatin(text);
  if (target === "arabic") return toArabic(text);
  throw new RangeError(`Unsupported Tamazight script: ${script} (expected tifinagh|latin|arabic)`);
}

export function allScripts(text, options = {}) {
  return {
    latin: toLatin(text),
    tifinagh: toTifinagh(text, options),
    arabic: toArabic(text),
  };
}

export function annotateTifinagh(text) {
  return text.replace(TIFINAGH_RUN_RE, (run) => {
    const latin = tifinaghToLatinStrict(run, { useGh: true });
    return latin ? `${run} [${latin}]` : run;
  });
}
