export type TamazightScript = "tifinagh" | "latin" | "arabic";

export interface TifinaghOptions {
  /** Drop Latin schwa 'e' per IRCAM Neo-Tifinagh orthography (default: true). */
  dropSchwa?: boolean;
}

export interface LatinOptions {
  /** Render ⵖ as everyday 'gh' instead of academic 'ɣ' (default: false). */
  useGh?: boolean;
}

export interface ArabicOptions {
  /** Transliterate Arabizi digits (3 -> ع, 7 -> ح, 9 -> ق) into Arabic letters (default: false). */
  arabizi?: boolean;
}

export interface ConvertOptions extends TifinaghOptions, ArabicOptions {}

export interface AllScriptsResult {
  latin: string;
  tifinagh: string;
  arabic: string;
}

export interface ScriptRatiosResult {
  tifinagh: number;
  latin: number;
  arabic: number;
}

export declare const LATIN_TO_TIFINAGH: Readonly<Record<string, string>>;
export declare const TIFINAGH_TO_LATIN: Readonly<Record<string, string>>;
export declare const LATIN_DIGRAPHS_TO_TIFINAGH: Readonly<Record<string, string>>;
export declare const LATIN_DIGRAPHS_TO_ARABIC: Readonly<Record<string, string>>;
export declare const LATIN_TO_ARABIC: Readonly<Record<string, string>>;
export declare const ARABIZI_TO_ARABIC: Readonly<Record<string, string>>;
export declare const ARABIC_TO_LATIN: Readonly<Record<string, string>>;
export declare const PUNCTUATION: Set<string>;

export declare function isTifinagh(text: string): boolean;
export declare function detectScript(text: string): TamazightScript;
export declare function scriptRatios(text: string): ScriptRatiosResult;
export declare function tifinaghToLatinStrict(text: string, options?: LatinOptions): string | null;
export declare function latinToTifinaghStrict(text: string, options?: TifinaghOptions): string | null;
export declare function canonicalLatin(text: string, options?: TifinaghOptions): string;
export declare function arabicToLatin(text: string): string;
export declare function toLatin(text: string): string;
export declare function toTifinagh(text: string, options?: TifinaghOptions): string;
export declare function toArabic(text: string, options?: ArabicOptions): string;
export declare function convert(text: string, script?: TamazightScript, options?: ConvertOptions): string;
export declare function allScripts(text: string, options?: ConvertOptions): AllScriptsResult;
export declare function annotateTifinagh(text: string): string;
