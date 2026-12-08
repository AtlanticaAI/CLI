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
  sovereignReview: string | null;
  ragPassages: number | null;
  citationsHeader: unknown;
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

export declare class CliError extends Error {
  exitCode: number;
  status: number | null;
  details: unknown;
  constructor(message: string, options?: { code?: number; status?: number | null; details?: unknown });
}

export declare function requireApiKey(runtime: AtlanticaRuntime): string;
export declare function fetchHealth(runtime: AtlanticaRuntime): Promise<Record<string, unknown>>;
export declare function fetchCatalog(runtime: AtlanticaRuntime): Promise<{ version?: number; updatedAt?: string; models: Array<Record<string, unknown>> }>;
export declare function fetchOpenAiModels(runtime: AtlanticaRuntime): Promise<Record<string, unknown>>;
export declare function fetchAccountViaMcp(runtime: AtlanticaRuntime): Promise<Record<string, unknown>>;
export declare function warmupModel(runtime: AtlanticaRuntime, model: string): Promise<Record<string, unknown>>;
export declare function extractAtlanticaHeaders(headers: Headers): AtlanticaHeaders;
export declare function createChatCompletion(
  runtime: AtlanticaRuntime,
  payload: Record<string, unknown>,
  options?: { onDelta?: ((delta: string) => void) | null },
): Promise<{ data: Record<string, unknown>; meta: AtlanticaHeaders }>;
export declare function transcribeAudioFile(
  runtime: AtlanticaRuntime,
  filePath: string,
  options?: {
    model?: string;
    script?: string;
    dialect?: string;
    diarize?: boolean;
    responseFormat?: string;
  },
): Promise<{ data: Record<string, unknown>; meta: AtlanticaHeaders }>;
export declare function synthesizeSpeech(
  runtime: AtlanticaRuntime,
  options: {
    input: string;
    model?: string;
    voice?: string;
    speed?: number;
    instructions?: string;
  },
): Promise<{ audio: Uint8Array; contentType: string; meta: AtlanticaHeaders }>;
export declare function estimateModelCost(
  spec: Record<string, unknown>,
  input?: CostEstimateInput,
): CostEstimateResult;
