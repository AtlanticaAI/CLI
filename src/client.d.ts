export interface AtlanticaRuntime {
  apiKey: string;
  apiKeySource: "flag" | "env" | "config" | "none";
  baseUrl: string;
  apiOrigin: string;
  siteUrl: string;
  configFile: string;
}

export interface AtlanticaHeaders {
  route: string | null;
  backend: string | null;
  zdr: string | null;
  ragPassages: number | null;
  citationsHeader: unknown;
  scriptPrepared: string | null;
  diacritics: string | null;
  preparedScript: string | null;
}

export interface CostEstimateInput {
  inputTokens?: number;
  outputTokens?: number;
  audioSeconds?: number;
  characters?: number;
}

export interface CostEstimateResult {
  model: string;
  name: string;
  kind: string;
  provider: string;
  zeroDataRetention: boolean;
  estimatedMad: number;
  currency: "MAD";
  breakdown: Record<string, unknown>;
}

export declare const CLI_VERSION: string;
export declare const USER_AGENT: string;
export declare const MAX_AUDIO_BYTES: number;
export declare const TTS_VOICES: readonly string[];
export declare const DEFAULT_VOICE: string;

export declare class CliError extends Error {
  exitCode: number;
  status: number | null;
  details: unknown;
  constructor(message: string, options?: { code?: number; status?: number | null; details?: unknown });
}

export declare function assertCleanApiKey(key: string): string;
export declare function requireApiKey(runtime: AtlanticaRuntime): string;
export declare function fetchHealth(runtime: AtlanticaRuntime): Promise<Record<string, unknown>>;
export interface FeatureItem {
  key: string;
  name?: string;
  enabled: boolean;
  pricing?: {
    mad?: number;
    unit?: string;
  };
  [key: string]: unknown;
}

export interface FeaturesResponse {
  data?: FeatureItem[];
  features?: Record<string, boolean>;
  [key: string]: unknown;
}

export interface WebSearchPayload {
  query: string;
  limit?: number;
  language?: string;
}

export interface WebSearchResult {
  title: string;
  url: string;
  snippet?: string;
  [key: string]: unknown;
}

export interface WebSearchResponse {
  results?: WebSearchResult[];
  [key: string]: unknown;
}

export interface WebFetchPayload {
  url: string;
}

export interface WebFetchResponse {
  title?: string;
  url?: string;
  markdown?: string;
  [key: string]: unknown;
}

export interface BrowserRenderPayload {
  url: string;
  mode?: "markdown" | "content" | "screenshot" | "pdf" | "links" | string;
}

export interface BrowserRenderResponse {
  result?: string;
  data_base64?: string;
  [key: string]: unknown;
}

export interface SandboxExecPayload {
  command: string;
  runtime?: "bash" | "python" | "node" | string;
  timeout_s?: number;
  allow_network?: boolean;
}

export interface SandboxExecResponse {
  stdout?: string;
  stderr?: string;
  exit_code?: number;
  [key: string]: unknown;
}

export declare function fetchCatalog(
  runtime: AtlanticaRuntime,
  options?: { ttlMs?: number; noCache?: boolean },
): Promise<{ version?: number; updatedAt?: string; models: Array<Record<string, unknown>> }>;
export declare function fetchOpenAiModels(runtime: AtlanticaRuntime): Promise<Record<string, unknown>>;
export declare function fetchAccountViaMcp(runtime: AtlanticaRuntime): Promise<Record<string, unknown>>;
export declare function warmupModel(runtime: AtlanticaRuntime, model: string): Promise<Record<string, unknown>>;
export declare function extractAtlanticaHeaders(headers: Headers): AtlanticaHeaders;
export declare function createChatCompletion(
  runtime: AtlanticaRuntime,
  payload: Record<string, unknown>,
  options?: { onDelta?: ((delta: string) => void) | null; idleTimeoutMs?: number },
): Promise<{ data: Record<string, unknown>; meta: AtlanticaHeaders }>;
export declare function transcribeAudioFile(
  runtime: AtlanticaRuntime,
  filePath: string,
  options?: {
    model?: string;
    language?: string;
    script?: string;
    dialect?: string;
    responseFormat?: string;
  },
): Promise<{ data: Record<string, unknown>; meta: AtlanticaHeaders }>;
export declare function prepareSpeechScript(
  runtime: AtlanticaRuntime,
  options: {
    input: string;
    diacritics?: "targeted" | "light" | "none";
    style?: string;
  },
): Promise<{ data: Record<string, unknown>; meta: AtlanticaHeaders }>;
export declare function synthesizeSpeech(
  runtime: AtlanticaRuntime,
  options: {
    input: string;
    model?: string;
    voice?: string;
    responseFormat?: string;
    prepareScript?: boolean | "auto" | "llm";
    diacritics?: "targeted" | "light" | "none";
  },
): Promise<{ audio: Uint8Array; contentType: string; meta: AtlanticaHeaders }>;
export declare function estimateModelCost(
  spec: Record<string, unknown>,
  input?: CostEstimateInput,
): CostEstimateResult;
export declare function getFeatures(runtime: AtlanticaRuntime): Promise<FeaturesResponse>;
export declare function updateFeatures(
  runtime: AtlanticaRuntime,
  features: Record<string, boolean>,
): Promise<FeaturesResponse>;
export declare function webSearch(
  runtime: AtlanticaRuntime,
  payload: WebSearchPayload,
): Promise<WebSearchResponse>;
export declare function webFetch(
  runtime: AtlanticaRuntime,
  payload: WebFetchPayload,
): Promise<WebFetchResponse>;
export declare function browserRender(
  runtime: AtlanticaRuntime,
  payload: BrowserRenderPayload,
): Promise<BrowserRenderResponse>;
export declare function sandboxExec(
  runtime: AtlanticaRuntime,
  payload: SandboxExecPayload,
): Promise<SandboxExecResponse>;
