// @ts-self-types="./client.d.ts"
import fs from "node:fs";
import path from "node:path";

export const CLI_VERSION = "0.4.0";
export const USER_AGENT = `atlantica-cli/${CLI_VERSION}`;
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
/** Voices of Atlantica TTS (atlantica-tts-1.0); the first is the default */
export const TTS_VOICES = ["karim", "khadija", "rachid"];
export const DEFAULT_VOICE = TTS_VOICES[0];

export class CliError extends Error {
  constructor(message, { code = 1, status = null, details = null } = {}) {
    super(message);
    this.name = "CliError";
    this.exitCode = code;
    this.status = status;
    this.details = details;
  }
}

/** Rejects a key that cannot go in a header, without echoing it (fetch would print it in full) */
export function assertCleanApiKey(key) {
  if (/[^\x21-\x7e]/.test(key)) {
    throw new CliError(
      "The API key contains a line break, a space, or another invalid character. Copy it again from https://atlantica.ma/console.",
      { code: 2 },
    );
  }
  return key;
}

export function requireApiKey(runtime) {
  if (!runtime.apiKey) {
    throw new CliError(
      "Missing Atlantica API key. Run `atlantica login` or set ATLANTICA_API_KEY (create a key at https://atlantica.ma/console).",
      { code: 2 },
    );
  }
  return assertCleanApiKey(runtime.apiKey);
}

const RETRY_DELAYS_MS = [300, 800];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const MAX_RETRY_WAIT_MS = 30_000;
/** Connection errors that happen before a request is sent, so retrying cannot bill twice */
const NOT_SENT_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT"]);

function parseRetryAfterMs(headerVal, fallbackMs) {
  if (!headerVal) return fallbackMs;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) return Math.round(secs * 1000);
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) return Math.max(0, dateMs - Date.now());
  return fallbackMs;
}

/**
 * `billed` marks requests that can cost credit. The API can charge for work done before a 503, so
 * those are retried only on 429 and on connection errors that prove nothing was sent.
 */
async function fetchWithRetry(url, { timeoutMs, ...init } = {}, { maxRetries = 2, billed = false } = {}) {
  for (let attempt = 0; ; attempt++) {
    const fallbackMs = RETRY_DELAYS_MS[attempt] ?? 800;
    let res;
    try {
      res = await fetch(url, timeoutMs ? { ...init, signal: AbortSignal.timeout(timeoutMs) } : init);
    } catch (err) {
      if (attempt < maxRetries && NOT_SENT_CODES.has(err?.cause?.code)) {
        await sleep(fallbackMs);
        continue;
      }
      if (err instanceof CliError) throw err;
      const causeCode = err?.cause?.code || (err?.name === "TimeoutError" ? "TIMEOUT" : null);
      const causeMsg = err?.cause?.message || err?.message || String(err);
      const host = (() => {
        try {
          return new URL(url).host;
        } catch {
          return String(url);
        }
      })();
      throw new CliError(
        `Network error reaching ${host}${causeCode ? ` (${causeCode})` : ""}: ${causeMsg}`,
        { code: 1, details: causeCode ? { code: causeCode } : null },
      );
    }
    if ((res.status === 429 || (res.status === 503 && !billed)) && attempt < maxRetries) {
      const delayMs = parseRetryAfterMs(res.headers.get("retry-after"), fallbackMs);
      // Asking again before the server is ready would only waste the attempt
      if (delayMs <= MAX_RETRY_WAIT_MS) {
        await res.body?.cancel().catch(() => {});
        await sleep(delayMs);
        continue;
      }
    }
    return res;
  }
}

async function parseErrorResponse(res) {
  const raw = await res.text().catch(() => "");
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    // Plain text response
  }
  const msg =
    parsed?.error?.message ||
    parsed?.message ||
    parsed?.error_description ||
    parsed?.error ||
    (raw ? raw.slice(0, 240) : `HTTP ${res.status}`);

  if (res.status === 401) {
    return new CliError(`Authentication failed (401): ${msg}`, { status: 401, details: parsed });
  }
  if (res.status === 402) {
    return new CliError(
      `Insufficient MAD credits (402): ${msg}. Top up at https://atlantica.ma/checkout`,
      { status: 402, details: parsed },
    );
  }
  if (res.status === 429) {
    return new CliError(`Rate limit reached (429): ${msg}`, { status: 429, details: parsed });
  }
  const retryAfter = res.status === 503 ? Number(res.headers.get("retry-after")) : 0;
  const hint = retryAfter > 0 ? ` (try again in ${retryAfter}s)` : "";
  return new CliError(`API request failed (${res.status}): ${msg}${hint}`, {
    status: res.status,
    details: parsed,
  });
}

export async function fetchHealth(runtime) {
  const res = await fetchWithRetry(`${runtime.apiOrigin}/health`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    timeoutMs: 15_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

const CATALOG_CACHE_TTL_MS = 60 * 60 * 1000;

function catalogCacheFile(runtime) {
  if (!runtime?.configFile) return null;
  return path.join(path.dirname(runtime.configFile), "catalog-cache.json");
}

function readCatalogCache(file, siteUrl, ttlMs) {
  if (!file || !(ttlMs > 0)) return null;
  try {
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw);
    const entry = parsed?.entries?.[siteUrl];
    if (
      entry &&
      typeof entry.fetchedAt === "number" &&
      Date.now() - entry.fetchedAt < ttlMs &&
      entry.data &&
      typeof entry.data === "object" &&
      Array.isArray(entry.data.models)
    ) {
      return entry.data;
    }
  } catch {
    // Graceful fallback on missing/corrupt/unreadable cache file
  }
  return null;
}

function writeCatalogCache(file, siteUrl, data) {
  if (!file || !data || typeof data !== "object") return;
  try {
    const dir = path.dirname(file);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    let existing = {};
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (parsed && typeof parsed.entries === "object" && parsed.entries !== null) {
        existing = parsed.entries;
      }
    } catch {
      // Overwrite invalid cache
    }
    const next = {
      version: 1,
      entries: {
        ...existing,
        [siteUrl]: { fetchedAt: Date.now(), data },
      },
    };
    fs.writeFileSync(file, JSON.stringify(next) + "\n", { mode: 0o600 });
  } catch {
    // Graceful fallback on read-only or unwritable cache path
  }
}

export async function fetchCatalog(runtime, { ttlMs = CATALOG_CACHE_TTL_MS, noCache = false } = {}) {
  const skipCache = noCache || process.env.ATLANTICA_NO_CACHE === "1";
  const cacheFile = skipCache ? null : catalogCacheFile(runtime);
  const cached = readCatalogCache(cacheFile, runtime.siteUrl, ttlMs);
  if (cached) return cached;

  const res = await fetchWithRetry(`${runtime.siteUrl}/api/catalog`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    timeoutMs: 15_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const data = await res.json();
  if (!skipCache) writeCatalogCache(cacheFile, runtime.siteUrl, data);
  return data;
}

export async function fetchOpenAiModels(runtime) {
  const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };
  if (runtime.apiKey) headers.Authorization = `Bearer ${assertCleanApiKey(runtime.apiKey)}`;
  const res = await fetchWithRetry(`${runtime.baseUrl}/models`, {
    headers,
    timeoutMs: 15_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

async function readMcpSseJsonRpc(res, expectedId = 1) {
  const reader = res.body?.getReader();
  if (!reader) throw new CliError("Empty SSE response from Atlantica MCP endpoint.");
  const decoder = new TextDecoder();
  let buffer = "";
  let dataLines = [];
  let fallback = null;

  const flushEvent = () => {
    if (dataLines.length === 0) return null;
    const raw = dataLines.join("\n").trim();
    dataLines = [];
    if (!raw || raw === "[DONE]") return null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        if (parsed.id === expectedId || "result" in parsed || "error" in parsed) {
          return parsed;
        }
        if (!fallback) fallback = parsed;
      }
    } catch {
      // Ignore non-JSON SSE events (e.g. endpoint notices or pings)
    }
    return null;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        if (line === "") {
          const msg = flushEvent();
          if (msg) return msg;
          continue;
        }
        if (line.startsWith(":")) continue;
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (done) {
        const msg = flushEvent();
        if (msg) return msg;
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  if (fallback) return fallback;
  throw new CliError("Unexpected empty SSE response from Atlantica MCP endpoint.");
}

export async function fetchAccountViaMcp(runtime) {
  const key = requireApiKey(runtime);
  const res = await fetchWithRetry(`${runtime.siteUrl}/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "get_account", arguments: {} },
    }),
    timeoutMs: 15_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const body = contentType.includes("text/event-stream")
    ? await readMcpSseJsonRpc(res, 1)
    : await res.json();
  if (body?.error) {
    throw new CliError(body.error.message || "Failed to fetch account details.", { details: body.error });
  }
  const structured = body?.result?.structuredContent;
  if (!structured) {
    throw new CliError("Unexpected account response from Atlantica MCP endpoint.");
  }
  return structured;
}

export async function warmupModel(runtime, model) {
  const key = requireApiKey(runtime);
  const res = await fetchWithRetry(`${runtime.baseUrl}/warmup?model=${encodeURIComponent(model)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    timeoutMs: 30_000,
  });
  if (!res.ok && res.status !== 202) throw await parseErrorResponse(res);
  const body = await res.json().catch(() => ({
    status: res.status === 200 ? "ready" : "warming_up",
  }));
  return { model, httpStatus: res.status, ...body };
}

export function extractAtlanticaHeaders(headers) {
  let citationsHeader = null;
  const rawCitations = headers.get("x-atlantica-citations");
  if (rawCitations) {
    let decoded = rawCitations;
    try {
      decoded = decodeURIComponent(rawCitations);
    } catch {
      // Raw header may contain unescaped '%' characters; try JSON.parse directly.
    }
    try {
      citationsHeader = JSON.parse(decoded);
    } catch {
      citationsHeader = rawCitations;
    }
  }
  let preparedScript = null;
  const rawPrepared = headers.get("x-atlantica-prepared-script");
  if (rawPrepared) {
    try {
      preparedScript = decodeURIComponent(rawPrepared);
    } catch {
      preparedScript = rawPrepared;
    }
  }
  return {
    route: headers.get("x-atlantica-route") || null,
    backend: headers.get("x-atlantica-backend") || null,
    zdr: headers.get("x-atlantica-zdr") || null,
    ragPassages: headers.get("x-atlantica-rag-passages")
      ? Number(headers.get("x-atlantica-rag-passages"))
      : null,
    citationsHeader,
    scriptPrepared: headers.get("x-atlantica-script-prepared") || null,
    diacritics: headers.get("x-atlantica-diacritics") || null,
    preparedScript,
  };
}

const CHAT_TIMEOUT_MS = 120_000;

/** An `error` object inside a 200 response, as sent once a stream is already open */
function bodyError(error, prefix) {
  const message = typeof error === "string" ? error : error?.message || "unknown error";
  const status = Number.isInteger(error?.code) ? error.code : null;
  return new CliError(`${prefix}: ${message}`, { status, details: error });
}

export async function createChatCompletion(
  runtime,
  payload,
  { onDelta = null, idleTimeoutMs = CHAT_TIMEOUT_MS } = {},
) {
  const key = requireApiKey(runtime);
  const init = {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Accept: payload.stream ? "text/event-stream" : "application/json",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(payload),
  };
  const url = `${runtime.baseUrl}/chat/completions`;

  if (!payload.stream) {
    const res = await fetchWithRetry(url, { ...init, timeoutMs: CHAT_TIMEOUT_MS }, { billed: true });
    if (!res.ok) throw await parseErrorResponse(res);
    const data = await res.json();
    if (data?.error) throw bodyError(data.error, "The API returned an error");
    return { data, meta: extractAtlanticaHeaders(res.headers) };
  }

  // A stream may run for as long as data keeps arriving: the timeout only covers silence.
  const controller = new AbortController();
  let timer;
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => controller.abort(new CliError(`No data from the API for ${Math.round(idleTimeoutMs / 1000)}s.`)),
      idleTimeoutMs,
    );
  };
  touch();
  try {
    const res = await fetchWithRetry(url, { ...init, signal: controller.signal }, { billed: true });
    if (!res.ok) throw await parseErrorResponse(res);
    return await readChatStream(res, payload, { onDelta, touch });
  } finally {
    clearTimeout(timer);
  }
}

async function readChatStream(res, payload, { onDelta, touch }) {
  const meta = extractAtlanticaHeaders(res.headers);
  const reader = res.body?.getReader();
  if (!reader) throw new CliError("Streaming response body was empty.");

  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let model = payload.model;
  let finishReason = null;
  let sawDone = false;
  let usage = null;
  let citations = [];

  const handleLine = (line) => {
    if (!line.startsWith("data:")) return;
    const raw = line.slice(5).trim();
    if (!raw) return;
    if (raw === "[DONE]") {
      sawDone = true;
      return;
    }
    let chunk;
    try {
      chunk = JSON.parse(raw);
    } catch {
      return;
    }
    if (chunk.error) throw bodyError(chunk.error, "The stream failed");
    if (chunk.model) model = chunk.model;
    if (chunk.usage) usage = chunk.usage;
    if (Array.isArray(chunk.citations)) citations = chunk.citations;
    const choice = chunk.choices?.[0];
    const delta = choice?.delta?.content;
    if (delta) {
      fullText += delta;
      if (onDelta) onDelta(delta);
    }
    if (choice?.finish_reason === "error") throw bodyError(choice.error, "The stream failed");
    if (choice?.finish_reason) finishReason = choice.finish_reason;
  };

  try {
    while (true) {
      let part;
      try {
        part = await reader.read();
      } catch (err) {
        if (err instanceof CliError) throw err;
        throw new CliError(`The stream was cut before the answer finished (${err?.message || err}).`);
      }
      touch();
      buffer += part.done ? decoder.decode() : decoder.decode(part.value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      // The last event may come without a trailing newline
      buffer = part.done ? "" : (lines.pop() ?? "");
      lines.forEach(handleLine);
      if (part.done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  // Some routes end with [DONE] but no finish_reason; a cut stream has neither
  if (!finishReason && !sawDone) {
    throw new CliError("The stream ended before the answer finished.");
  }

  return {
    data: {
      model,
      choices: [{ index: 0, message: { role: "assistant", content: fullText }, finish_reason: finishReason }],
      usage,
      citations: citations.length ? citations : Array.isArray(meta.citationsHeader) ? meta.citationsHeader : [],
    },
    meta,
  };
}

const MIME_BY_EXT = {
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".webm": "audio/webm",
  ".flac": "audio/flac",
  ".mp4": "audio/mp4",
};

export async function transcribeAudioFile(
  runtime,
  filePath,
  { model = "atlantica-asr-1.5", language, script, dialect, responseFormat = "json" } = {},
) {
  const key = requireApiKey(runtime);
  const resolved = path.resolve(filePath);
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new CliError(`Audio file not found: ${filePath}`);
  }
  if (!stat.isFile()) throw new CliError(`Not a file: ${filePath}`);
  if (stat.size === 0) throw new CliError(`Audio file is empty: ${filePath}`);
  if (stat.size > MAX_AUDIO_BYTES) {
    throw new CliError(
      `Audio file exceeds the 25 MB API limit (${(stat.size / (1024 * 1024)).toFixed(1)} MB).`,
    );
  }

  const ext = path.extname(resolved).toLowerCase();
  const mime = MIME_BY_EXT[ext] || "application/octet-stream";
  const bytes = fs.readFileSync(resolved);

  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mime }), path.basename(resolved));
  form.append("model", model);
  if (language) form.append("language", language);
  if (script) form.append("script", script);
  if (dialect) form.append("dialect", dialect);
  if (responseFormat) form.append("response_format", responseFormat);

  const res = await fetchWithRetry(`${runtime.baseUrl}/audio/transcriptions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "User-Agent": USER_AGENT,
    },
    body: form,
    timeoutMs: 120_000,
  }, { billed: true });
  if (!res.ok) throw await parseErrorResponse(res);

  const meta = extractAtlanticaHeaders(res.headers);
  // Some models answer in JSON whatever format was asked for
  if (responseFormat === "text" && !(res.headers.get("content-type") || "").includes("json")) {
    const text = await res.text();
    return { data: { text: text.trim() }, meta };
  }
  const data = await res.json();
  if (responseFormat === "text") return { data: { text: String(data?.text ?? "").trim() }, meta };
  return { data, meta };
}

export async function prepareSpeechScript(
  runtime,
  { input, diacritics = "targeted", style } = {},
) {
  const key = requireApiKey(runtime);
  const payload = { input, diacritics };
  if (style) payload.style = style;

  const res = await fetchWithRetry(`${runtime.baseUrl}/audio/speech/prepare`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(payload),
    timeoutMs: 60_000,
  }, { billed: true });
  if (!res.ok) throw await parseErrorResponse(res);

  const meta = extractAtlanticaHeaders(res.headers);
  const data = await res.json();
  return { data, meta };
}

export async function synthesizeSpeech(
  runtime,
  {
    input,
    model = "atlantica-tts-1.0",
    voice = DEFAULT_VOICE,
    responseFormat,
    prepareScript,
    diacritics,
  } = {},
) {
  const key = requireApiKey(runtime);
  const payload = { model, voice, input };
  if (responseFormat) payload.response_format = responseFormat;
  if (prepareScript !== undefined && prepareScript !== false) payload.prepare_script = prepareScript;
  if (diacritics) payload.diacritics = diacritics;

  const res = await fetchWithRetry(`${runtime.baseUrl}/audio/speech`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(payload),
    timeoutMs: 120_000,
  }, { billed: true });
  if (!res.ok) throw await parseErrorResponse(res);

  const meta = extractAtlanticaHeaders(res.headers);
  const contentType = res.headers.get("content-type") || "audio/mpeg";
  const audio = Buffer.from(await res.arrayBuffer());
  return { audio, contentType, meta };
}

export function estimateModelCost(spec, { inputTokens = 0, outputTokens = 0, audioSeconds = 0, characters = 0 } = {}) {
  let estimatedMad = 0;
  let breakdown = {};

  if (spec.price?.basis === "tokens") {
    const inMad = (inputTokens / 1_000_000) * Number(spec.price.in || 0);
    const outMad = (outputTokens / 1_000_000) * Number(spec.price.out || 0);
    estimatedMad = inMad + outMad;
    breakdown = {
      basis: "tokens",
      inputTokens,
      outputTokens,
      inputMadPer1M: spec.price.in,
      outputMadPer1M: spec.price.out,
    };
  } else if (spec.price?.basis === "minutes") {
    const minSec = 10;
    const billedSeconds = audioSeconds > 0 ? Math.max(minSec, Math.ceil(audioSeconds)) : 0;
    estimatedMad = (billedSeconds / 6000) * Number(spec.price.unit || 0);
    breakdown = {
      basis: "minutes",
      audioSeconds,
      billedSeconds,
      minBillableSeconds: minSec,
      madPer100Min: spec.price.unit,
    };
  } else if (spec.price?.basis === "chars") {
    // Catalogue stores TTS prices as MAD per 100,000 characters
    estimatedMad = (characters / 100_000) * Number(spec.price.unit || 0);
    breakdown = {
      basis: "chars",
      characters,
      madPer100KChars: spec.price.unit,
    };
  }

  return {
    model: spec.id,
    name: spec.name,
    kind: spec.kind,
    provider: spec.provider,
    zeroDataRetention: Boolean(spec.zdr),
    estimatedMad: Number(estimatedMad.toFixed(6)),
    currency: "MAD",
    breakdown,
  };
}

async function apiJsonRequest(runtime, method, path, body = undefined, { billed = false } = {}) {
  const key = requireApiKey(runtime);
  const init = {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    timeoutMs: CHAT_TIMEOUT_MS,
  };
  const res = await fetchWithRetry(`${runtime.baseUrl}${path}`, init, { billed });
  if (!res.ok) throw await parseErrorResponse(res);
  return await res.json();
}

export async function getFeatures(runtime) {
  return apiJsonRequest(runtime, "GET", "/features");
}

export async function updateFeatures(runtime, features) {
  return apiJsonRequest(runtime, "PATCH", "/features", { features });
}

export async function webSearch(runtime, payload) {
  return apiJsonRequest(runtime, "POST", "/web/search", payload, { billed: true });
}

export async function webFetch(runtime, payload) {
  return apiJsonRequest(runtime, "POST", "/web/fetch", payload, { billed: true });
}

export async function browserRender(runtime, payload) {
  return apiJsonRequest(runtime, "POST", "/browser/render", payload, { billed: true });
}

export async function sandboxExec(runtime, payload) {
  return apiJsonRequest(runtime, "POST", "/sandboxes/exec", payload, { billed: true });
}

