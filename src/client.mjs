// @ts-self-types="./client.d.ts"
import fs from "node:fs";
import path from "node:path";

export const CLI_VERSION = "0.3.0";
export const USER_AGENT = `atlantica-cli/${CLI_VERSION}`;
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
/** ElevenLabs voice "Sarah", by ID: the ID works whether or not the API resolves names */
export const DEFAULT_ELEVENLABS_VOICE = "EXAVITQu4vr4xnSDxMaL";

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

export async function fetchCatalog(runtime) {
  const res = await fetchWithRetry(`${runtime.siteUrl}/api/catalog`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    timeoutMs: 15_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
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
  const body = await res.json();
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
    routedModel: headers.get("x-atlantica-routed-model") || null,
    routeMode: headers.get("x-atlantica-route-mode") || null,
    backend: headers.get("x-atlantica-backend") || null,
    zdr: headers.get("x-atlantica-zdr") || null,
    sovereignReview: headers.get("x-atlantica-sovereign-review") || null,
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
  { model = "atlantica-asr-1.0", language, script, dialect, diarize, responseFormat = "json" } = {},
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
  if (diarize) form.append("diarize", "true");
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

/** Which service speaks for a TTS model id: "native", "elevenlabs" or "router" */
export function ttsProvider(model) {
  const id = String(model || "").trim().toLowerCase();
  if (/^(atlantica[-/])?ttsd?(-1\.0)?$/.test(id)) return "native";
  if (/^(eleven_|elevenlabs\/)/.test(id)) return "elevenlabs";
  return "router";
}

/** Default voice for a TTS model; router models use their own default */
export function defaultVoice(model) {
  return { native: "karim", elevenlabs: DEFAULT_ELEVENLABS_VOICE }[ttsProvider(model)];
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
    voice = defaultVoice(model),
    speed,
    instructions,
    responseFormat,
    prepareScript,
    diacritics,
  } = {},
) {
  const key = requireApiKey(runtime);
  const payload = { model, voice, input };
  if (speed !== undefined) payload.speed = speed;
  if (instructions) payload.instructions = instructions;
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

export async function createBatch(
  runtime,
  { model, requests, endpoint = "/v1/chat/completions", completionWindow, metadata } = {},
) {
  const key = requireApiKey(runtime);
  const payload = { endpoint, model };
  if (completionWindow) payload.completion_window = completionWindow;
  if (metadata) payload.metadata = metadata;
  // Keep metadata fields before `requests` (OpenRouter streams JSON payloads)
  payload.requests = requests;

  const res = await fetchWithRetry(`${runtime.baseUrl}/batches`, {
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
  return res.json();
}

const LIST_PAGE_MAX = 100;

async function fetchBatchPage(runtime, { limit, after } = {}) {
  const key = requireApiKey(runtime);
  const params = new URLSearchParams();
  if (limit !== undefined) params.set("limit", String(limit));
  if (after) params.set("after", after);
  const qs = params.toString() ? `?${params}` : "";
  const res = await fetchWithRetry(`${runtime.baseUrl}/batches${qs}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    timeoutMs: 30_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

const normalizeStatus = (status) => String(status || "").trim().toLowerCase().replace("canceled", "cancelled");

/** The API neither filters by status nor returns over 100 rows, so both are done here, page by page. */
export async function listBatches(runtime, { limit, status } = {}) {
  if (!status && (limit === undefined || limit <= LIST_PAGE_MAX)) return fetchBatchPage(runtime, { limit });

  const want = limit ?? 20;
  const wantedStatus = status ? normalizeStatus(status) : null;
  const found = [];
  let after;
  let more = true;
  while (more && found.length <= want) {
    const page = await fetchBatchPage(runtime, { limit: LIST_PAGE_MAX, after });
    const rows = Array.isArray(page.data) ? page.data : [];
    found.push(...rows.filter((b) => !wantedStatus || normalizeStatus(b.status) === wantedStatus));
    const next = page.last_id ?? rows[rows.length - 1]?.id;
    more = Boolean(page.has_more && next && next !== after);
    after = next;
  }
  const data = found.slice(0, want);
  return {
    object: "list",
    data,
    has_more: found.length > want,
    first_id: data[0]?.id ?? null,
    last_id: data[data.length - 1]?.id ?? null,
  };
}

export async function getBatch(runtime, batchId) {
  const key = requireApiKey(runtime);
  const res = await fetchWithRetry(`${runtime.baseUrl}/batches/${encodeURIComponent(batchId)}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    timeoutMs: 30_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

async function fetchResultsPage(runtime, batchId, { limit, after, cursor }) {
  const key = requireApiKey(runtime);
  const params = new URLSearchParams();
  if (limit !== undefined) params.set("limit", String(limit));
  if (after) params.set("after", after);
  if (cursor) params.set("cursor", cursor);
  const qs = params.toString() ? `?${params}` : "";
  const res = await fetchWithRetry(`${runtime.baseUrl}/batches/${encodeURIComponent(batchId)}/results${qs}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/x-ndjson, application/json, text/plain",
      "User-Agent": USER_AGENT,
    },
    timeoutMs: 120_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const raw = await res.text();
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      const parsed = JSON.parse(raw);
      const rows = [parsed, parsed?.data, parsed?.results].find(Array.isArray) ?? [parsed];
      return { raw, items: parsed, rows, contentType, envelope: Array.isArray(parsed) ? {} : parsed };
    } catch {
      // Fall through to JSONL parsing
    }
  }
  const items = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return line;
      }
    });
  return { raw, items, rows: items, contentType, envelope: {} };
}

/** First page size to try when the whole file is over the API's response limit; halved as needed */
const RESULTS_PAGE_SIZE = 512;

/**
 * Fetches every result. Small files come in one response; larger ones (HTTP 413) in pages, which
 * are joined as JSONL. `limit` is the page size, `after` the id to start from.
 */
export async function getBatchResults(runtime, batchId, { limit, after } = {}) {
  let pageSize = limit;
  let position = { after };
  let first = null;
  const rows = [];
  const seen = new Set();

  while (true) {
    let page;
    try {
      page = await fetchResultsPage(runtime, batchId, { limit: pageSize, ...position });
    } catch (err) {
      if (!(err instanceof CliError) || err.status !== 413 || pageSize === 1) throw err;
      pageSize = pageSize === undefined ? RESULTS_PAGE_SIZE : Math.floor(pageSize / 2);
      continue;
    }

    const rowId = (row) => row?.id ?? row?.custom_id;
    const firstId = rowId(page.rows[0]);
    if (firstId !== undefined && seen.has(firstId)) {
      throw new CliError("The API returned the same page of results twice, so the results are incomplete.");
    }
    page.rows.forEach((row) => seen.add(rowId(row)));

    const { has_more: hasMore, next_cursor: cursor, last_id: lastId } = page.envelope;
    // Without a has_more flag, a page of exactly the size asked for may have another after it
    const more = hasMore ?? (Boolean(cursor) || (pageSize !== undefined && page.rows.length === pageSize));
    const next = cursor ? { cursor } : { after: lastId ?? rowId(page.rows[page.rows.length - 1]) };

    if (!first && !more) return { raw: page.raw, items: page.items, contentType: page.contentType };
    first ??= page;
    rows.push(...page.rows);
    if (!more) break;
    if (!next.cursor && !next.after) {
      throw new CliError("The API did not say where the next page of results starts, so the results are incomplete.");
    }
    position = next;
  }

  const raw = rows.map((row) => (typeof row === "string" ? row : JSON.stringify(row))).join("\n") + "\n";
  return { raw, items: rows, contentType: "application/x-ndjson" };
}

export async function cancelBatch(runtime, batchId) {
  const key = requireApiKey(runtime);
  const res = await fetchWithRetry(`${runtime.baseUrl}/batches/${encodeURIComponent(batchId)}/cancel`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    timeoutMs: 30_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

export async function deleteBatch(runtime, batchId) {
  const key = requireApiKey(runtime);
  const res = await fetchWithRetry(`${runtime.baseUrl}/batches/${encodeURIComponent(batchId)}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    timeoutMs: 30_000,
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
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
    const minSec = spec.provider === "openrouter" ? 0 : 10;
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
