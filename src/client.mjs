// @ts-self-types="./client.d.ts"
import fs from "node:fs";
import path from "node:path";

export const CLI_VERSION = "0.2.0";
export const USER_AGENT = `atlantica-cli/${CLI_VERSION}`;
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export class CliError extends Error {
  constructor(message, { code = 1, status = null, details = null } = {}) {
    super(message);
    this.name = "CliError";
    this.exitCode = code;
    this.status = status;
    this.details = details;
  }
}

export function requireApiKey(runtime) {
  if (!runtime.apiKey) {
    throw new CliError(
      "Missing Atlantica API key. Run `atlantica login` or set ATLANTICA_API_KEY (create a key at https://atlantica.ma/console).",
      { code: 2 },
    );
  }
  return runtime.apiKey;
}

const RETRY_DELAYS_MS = [300, 800];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal, fallbackMs) {
  if (!headerVal) return fallbackMs;
  const secs = Number(headerVal);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(5000, Math.round(secs * 1000));
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) return Math.min(5000, Math.max(0, dateMs - Date.now()));
  return fallbackMs;
}

async function fetchWithRetry(url, init = {}, { maxRetries = 2 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    if ((res.status === 429 || res.status === 503) && attempt < maxRetries) {
      await res.body?.cancel().catch(() => {});
      const delayMs = parseRetryAfterMs(res.headers.get("retry-after"), RETRY_DELAYS_MS[attempt] ?? 800);
      await sleep(delayMs);
      continue;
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
  return new CliError(`API request failed (${res.status}): ${msg}`, {
    status: res.status,
    details: parsed,
  });
}

export async function fetchHealth(runtime) {
  const res = await fetchWithRetry(`${runtime.apiOrigin}/health`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

export async function fetchCatalog(runtime) {
  const res = await fetchWithRetry(`${runtime.siteUrl}/api/catalog`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

export async function fetchOpenAiModels(runtime) {
  const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };
  if (runtime.apiKey) headers.Authorization = `Bearer ${runtime.apiKey}`;
  const res = await fetchWithRetry(`${runtime.baseUrl}/models`, {
    headers,
    signal: AbortSignal.timeout(15_000),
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
    signal: AbortSignal.timeout(15_000),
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
    signal: AbortSignal.timeout(30_000),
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
  };
}

export async function createChatCompletion(runtime, payload, { onDelta = null } = {}) {
  const key = requireApiKey(runtime);
  const res = await fetchWithRetry(`${runtime.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Accept: payload.stream ? "text/event-stream" : "application/json",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw await parseErrorResponse(res);

  const meta = extractAtlanticaHeaders(res.headers);

  if (!payload.stream) {
    const data = await res.json();
    return { data, meta };
  }

  // Stream SSE chunks cleanly
  const reader = res.body?.getReader();
  if (!reader) throw new CliError("Streaming response body was empty.");

  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";
  let model = payload.model;
  let finishReason = null;
  let usage = null;
  let citations = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;
      let chunk;
      try {
        chunk = JSON.parse(raw);
      } catch {
        continue;
      }
      if (chunk.model) model = chunk.model;
      if (chunk.usage) usage = chunk.usage;
      if (Array.isArray(chunk.citations)) citations = chunk.citations;
      const choice = chunk.choices?.[0];
      const delta = choice?.delta?.content;
      if (delta) {
        fullText += delta;
        if (onDelta) onDelta(delta);
      }
      if (choice?.finish_reason) finishReason = choice.finish_reason;
    }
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
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw await parseErrorResponse(res);

  const meta = extractAtlanticaHeaders(res.headers);
  if (responseFormat === "text") {
    const text = await res.text();
    return { data: { text: text.trim() }, meta };
  }
  const data = await res.json();
  return { data, meta };
}

export async function synthesizeSpeech(
  runtime,
  { input, model = "atlantica-tts-1.0", voice = "salma", speed, instructions, responseFormat } = {},
) {
  const key = requireApiKey(runtime);
  const payload = { model, voice, input };
  if (speed !== undefined) payload.speed = speed;
  if (instructions) payload.instructions = instructions;
  if (responseFormat) payload.response_format = responseFormat;

  const res = await fetchWithRetry(`${runtime.baseUrl}/audio/speech`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120_000),
  });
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
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

export async function listBatches(runtime, { limit, status } = {}) {
  const key = requireApiKey(runtime);
  const params = new URLSearchParams();
  if (limit !== undefined) params.set("limit", String(limit));
  if (status) params.set("status", status);
  const qs = params.toString() ? `?${params}` : "";
  const res = await fetchWithRetry(`${runtime.baseUrl}/batches${qs}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

export async function getBatch(runtime, batchId) {
  const key = requireApiKey(runtime);
  const res = await fetchWithRetry(`${runtime.baseUrl}/batches/${encodeURIComponent(batchId)}`, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  return res.json();
}

export async function getBatchResults(runtime, batchId) {
  const key = requireApiKey(runtime);
  const res = await fetchWithRetry(`${runtime.baseUrl}/batches/${encodeURIComponent(batchId)}/results`, {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/x-ndjson, application/json, text/plain",
      "User-Agent": USER_AGENT,
    },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw await parseErrorResponse(res);
  const raw = await res.text();
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    try {
      return { raw, items: JSON.parse(raw), contentType };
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
  return { raw, items, contentType };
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
    signal: AbortSignal.timeout(30_000),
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
    signal: AbortSignal.timeout(30_000),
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
