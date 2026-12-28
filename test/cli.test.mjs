import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BIN = path.resolve(__dirname, "../bin/atlantica.mjs");

const VERSION = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../package.json"), "utf8")).version;
/** The suite also runs under Deno, whose executable needs a subcommand */
const RUNTIME_ARGS = process.versions.deno ? ["run", "-A"] : [];

const MOCK_CATALOG = {
  version: 1,
  updatedAt: "2026-12-20T03:17:19.837Z",
  models: [
    {
      id: "atlantica-1.5",
      name: "Atlantica 1.5",
      lab: "atlantica",
      kind: "chat",
      provider: "native",
      zdr: true,
      price: { basis: "tokens", in: 3, out: 10 },
    },
    {
      id: "atlantica-1.0",
      name: "Atlantica 1.0",
      lab: "atlantica",
      kind: "chat",
      provider: "native",
      zdr: true,
      price: { basis: "tokens", in: 3, out: 10 },
    },
    {
      id: "deepseek/deepseek-v4.1-flash-1214",
      name: "DeepSeek V4.1 Flash",
      lab: "deepseek",
      kind: "chat",
      provider: "openrouter",
      zdr: false,
      price: { basis: "tokens", in: 1.5, out: 4.5 },
    },
    {
      id: "atlantica-asr-1.5",
      name: "Atlantica ASR 1.5",
      lab: "atlantica",
      kind: "stt",
      provider: "native",
      zdr: true,
      price: { basis: "minutes", unit: 8 },
    },
    {
      id: "atlantica-asr-1.0",
      name: "Atlantica ASR 1.0",
      lab: "atlantica",
      kind: "stt",
      provider: "native",
      zdr: true,
      price: { basis: "minutes", unit: 8 },
    },
    {
      id: "atlantica-tts-1.0",
      name: "Atlantica TTS",
      lab: "atlantica",
      kind: "tts",
      provider: "native",
      zdr: true,
      price: { basis: "chars", unit: 15 }, // 15 MAD per 100K chars
      voices: [{ id: "salma", name: "Salma" }],
    },
    {
      id: "eleven_v4",
      name: "ElevenLabs V4",
      lab: "elevenlabs",
      kind: "tts",
      provider: "elevenlabs",
      zdr: false,
      price: { basis: "chars", unit: 86 }, // 86 MAD per 100K chars
      voices: [
        { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah" },
        { id: "pNInz6obpgDQGcFmaJgB", name: "Adam" },
      ],
    },
  ],
};

function runCli(args, { env = {}, input = undefined, cwd = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...RUNTIME_ARGS, BIN, ...args], {
      env: {
        ...process.env,
        NO_COLOR: "1",
        ATLANTICA_API_KEY: "",
        ...env,
      },
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out = [];
    const err = [];
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => err.push(d));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      });
    });
    if (input !== undefined) {
      child.stdin.write(input);
    }
    child.stdin.end();
  });
}

describe("@atlantica/cli", () => {
  let server;
  let origin;
  let tmpDir;
  let lastSpeechBody = null;
  let lastPrepareBody = null;
  let lastBatchBody = null;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "atlantica-cli-test-"));
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks);

      if (url.pathname === "/health" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "ok",
            release: "Atlantica 1.5",
            models: {
              chat: "atlantica-1.5",
              asrd: "atlantica-asrd-1.0",
              asrt: "atlantica-asrt-1.0",
              ttsd: "atlantica-ttsd-1.0",
            },
            asr_configured: { asrd: true, asrt: true },
            tts_configured: { ttsd: true },
            router_configured: true,
            batch_configured: true,
            router_fee_pct: 0,
            zdr_enforced: true,
            router_retention: "standard",
            cold_start_mode: "wait",
          }),
        );
        return;
      }

      if (url.pathname === "/api/catalog" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(MOCK_CATALOG));
        return;
      }

      if (url.pathname === "/mcp" && req.method === "POST") {
        if (req.headers.authorization !== "Bearer atl_live_testkey_1234567890abcdef") {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_token", error_description: "Invalid key" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            result: {
              structuredContent: {
                name: "Salma Benali",
                email: "salma@atlantica.ma",
                credits: {
                  balanceMad: 185.5,
                  totalPurchasedMad: 200,
                  totalSpentMad: 14.5,
                  currency: "MAD",
                  gift: { balanceMad: 25, expiresAt: "2027-03-01T00:00:00.000Z" },
                },
              },
            },
          }),
        );
        return;
      }

      if (url.pathname === "/v1/warmup" && req.method === "POST") {
        if (!req.headers.authorization?.startsWith("Bearer ")) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "Unauthorized" } }));
          return;
        }
        const m = url.searchParams.get("model");
        const ready = m === "atlantica-1.5";
        res.writeHead(ready ? 200 : 202, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: ready ? "ready" : "warming_up" }));
        return;
      }

      if (url.pathname === "/v1/chat/completions" && req.method === "POST") {
        const body = JSON.parse(rawBody.toString("utf8"));
        if (body.stream) {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "X-Atlantica-Route": "openrouter",
            "X-Atlantica-Routed-Model": "deepseek/deepseek-v4.1-flash-1214",
            "X-Atlantica-Route-Mode": "auto-cheap",
            "X-Atlantica-ZDR": "standard",
          });
          res.write(
            `data: ${JSON.stringify({ model: body.model, choices: [{ delta: { content: "Salam " } }] })}\n\n`,
          );
          res.write(
            `data: ${JSON.stringify({ model: body.model, choices: [{ delta: { content: "khoya!" }, finish_reason: "stop" }] })}\n\n`,
          );
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json",
          "X-Atlantica-Route": "atlantica-native",
          "X-Atlantica-ZDR": "enforced",
          "X-Atlantica-RAG-Passages": "1",
          // Raw unescaped '%' must not crash decodeURIComponent
          "X-Atlantica-Citations": JSON.stringify([{ title: "Tax rate 20% VAT guide" }]),
        });
        res.end(
          JSON.stringify({
            model: body.model,
            choices: [
              {
                index: 0,
                message: { role: "assistant", content: "Lfasl 5 kaynass 3la l3arabiya w tamazight." },
                finish_reason: "stop",
              },
            ],
            usage: { prompt_tokens: 18, completion_tokens: 12, total_tokens: 30 },
            citations: [{ title: "Constitution du Maroc 2011 - Article 5" }],
          }),
        );
        return;
      }

      if (url.pathname === "/v1/audio/transcriptions" && req.method === "POST") {
        const textBody = rawBody.toString("utf8");
        const isAsrt = textBody.includes("atlantica-asrt-1.0");
        res.writeHead(200, {
          "Content-Type": "application/json",
          "X-Atlantica-Route": "atlantica-native",
          "X-Atlantica-ZDR": "enforced",
        });
        if (isAsrt) {
          res.end(
            JSON.stringify({
              text: "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ",
              duration: 4.2,
              scripts: { tifinagh: "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ", latin: "azul fellawen", arabic: "أزول فلاون" },
            }),
          );
        } else {
          res.end(JSON.stringify({ text: "السلام عليكم لاباس", duration: 3.1 }));
        }
        return;
      }

      if (url.pathname === "/v1/audio/speech/prepare" && req.method === "POST") {
        lastPrepareBody = JSON.parse(rawBody.toString("utf8"));
        res.writeHead(200, {
          "Content-Type": "application/json",
          "X-Atlantica-Script-Prepared": "llm",
          "X-Atlantica-Diacritics": lastPrepareBody.diacritics || "targeted",
        });
        res.end(
          JSON.stringify({
            object: "audio.speech.prepare",
            script: "السلام عليكم، مرحبا بيك ف مراكش.",
            original: lastPrepareBody.input,
            detected_script: "arabizi",
            converted_from_arabizi: true,
            diacritics: lastPrepareBody.diacritics || "targeted",
            used_llm: true,
            model: "atlantica-1.5",
          }),
        );
        return;
      }

      if (url.pathname === "/v1/audio/speech" && req.method === "POST") {
        lastSpeechBody = JSON.parse(rawBody.toString("utf8"));
        const headers = {
          "Content-Type": "audio/mpeg",
          "X-Atlantica-Route": "atlantica-native",
          "X-Atlantica-ZDR": "enforced",
        };
        if (lastSpeechBody.prepare_script) {
          headers["X-Atlantica-Script-Prepared"] = "llm";
          headers["X-Atlantica-Diacritics"] = lastSpeechBody.diacritics || "targeted";
          headers["X-Atlantica-Prepared-Script"] = encodeURIComponent("السلام عليكم، مرحبا بيك ف مراكش.");
        }
        res.writeHead(200, headers);
        res.end(Buffer.from("ID3MOCKMP3AUDIOBYTES"));
        return;
      }

      if (url.pathname === "/v1/batches" && req.method === "POST") {
        lastBatchBody = JSON.parse(rawBody.toString("utf8"));
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "batch_mock1", status: "validating", model: lastBatchBody.model }));
        return;
      }
      if (url.pathname === "/v1/batches" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "batch_mock1", model: "anthropic/claude-sonnet-5.5", status: "completed", request_count: 2 }] }));
        return;
      }
      if (url.pathname === "/v1/batches/batch_mock1" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "batch_mock1", model: "anthropic/claude-sonnet-5.5", status: "completed", request_counts: { total: 2, completed: 2, failed: 0 } }));
        return;
      }
      if (url.pathname === "/v1/batches/batch_mock1/results" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/x-ndjson" });
        res.end('{"custom_id":"r1","response":{"body":{"text":"ok1"}}}\n{"custom_id":"r2","response":{"body":{"text":"ok2"}}}\n');
        return;
      }
      if (url.pathname === "/v1/batches/batch_mock1/cancel" && req.method === "POST") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "batch_mock1", status: "cancelled" }));
        return;
      }
      if (url.pathname === "/v1/batches/batch_mock1" && req.method === "DELETE") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "batch_mock1", deleted: true }));
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "not_found" }));
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    origin = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("prints the package version and help cleanly", async () => {
    const ver = await runCli(["--version"]);
    assert.equal(ver.code, 0);
    assert.equal(ver.stdout.trim(), VERSION);

    const help = await runCli(["--help"]);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /atlantica <command>/);
    assert.match(help.stdout, /batch/);

    const bad = await runCli(["nonexistent-cmd", "--json"]);
    assert.equal(bad.code, 2);
    assert.match(JSON.parse(bad.stdout).error.message, /Unknown command/);
  });

  it("returns exit code 2 when required args are missing for estimate and transcribe", async () => {
    const est = await runCli(["estimate", "--json"]);
    assert.equal(est.code, 2);
    const tr = await runCli(["transcribe", "--json"]);
    assert.equal(tr.code, 2);
  });

  it("converts Tamazight scripts offline and preserves digits like 2023", async () => {
    const r1 = await runCli(["tifinagh", "azul fellawen 2023"]);
    assert.equal(r1.code, 0);
    assert.equal(r1.stdout.trim(), "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ 2023");

    const r2 = await runCli(["tifinagh", "--to", "all", "--json"], { input: "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ 2023\n" });
    assert.equal(r2.code, 0);
    const parsed = JSON.parse(r2.stdout);
    assert.equal(parsed.detectedScript, "tifinagh");
    assert.equal(parsed.scripts.tifinagh, "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ 2023");
    assert.ok(parsed.scripts.arabic.includes("2023"), "digits must not be corrupted into Arabizi letters");
  });

  it("checks API health including TTS, Batch, and retention without (+0%)", async () => {
    const r = await runCli(["health"], { env: { ATLANTICA_BASE_URL: `${origin}/v1` } });
    assert.equal(r.code, 0);
    assert.match(r.stdout, /TTS Ready:/);
    assert.match(r.stdout, /Batch API:\s+enabled/);
    assert.doesNotMatch(r.stdout, /\(\+0%\)/);
    assert.match(r.stdout, /Router Ret\.:\s+standard/);
  });

  it("lists and filters models and voices (keeping models -k chat working)", async () => {
    const r1 = await runCli(["models", "-k", "chat", "--zdr", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(r1.code, 0);
    const d1 = JSON.parse(r1.stdout);
    assert.equal(d1.count, 2);
    assert.deepEqual(
      d1.models.map((m) => m.id),
      ["atlantica-1.5", "atlantica-1.0"],
    );

    const rSttList = await runCli(["models", "-k", "stt", "--zdr", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rSttList.code, 0);
    const dSttList = JSON.parse(rSttList.stdout);
    assert.equal(dSttList.count, 2);
    assert.deepEqual(
      dSttList.models.map((m) => m.id),
      ["atlantica-asr-1.5", "atlantica-asr-1.0"],
    );

    const r2 = await runCli(["models", "--voices"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(r2.code, 0);
    assert.match(r2.stdout, /atlantica-tts-1\.0/);
    assert.match(r2.stdout, /15 MAD \/ 100K chars/);
    assert.match(r2.stdout, /Sarah, Adam/);
  });

  it("estimates MAD costs with 10s audio minimum and per-100K-char TTS pricing", async () => {
    const rChat = await runCli(["estimate", "atlantica-1.5", "--in", "100000", "--out", "50000", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rChat.code, 0);
    assert.equal(JSON.parse(rChat.stdout).estimatedMad, 0.8);

    const rChatLegacy = await runCli(["estimate", "atlantica-1.0", "--in", "100000", "--out", "50000", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rChatLegacy.code, 0);
    assert.equal(JSON.parse(rChatLegacy.stdout).estimatedMad, 0.8);

    const rStt = await runCli(["estimate", "atlantica-asr-1.5", "--seconds", "5", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rStt.code, 0);
    const sttData = JSON.parse(rStt.stdout);
    assert.equal(sttData.breakdown.billedSeconds, 10);

    const rSttLegacy = await runCli(["estimate", "atlantica-asr-1.0", "--seconds", "5", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rSttLegacy.code, 0);
    assert.equal(JSON.parse(rSttLegacy.stdout).breakdown.billedSeconds, 10);

    const rNativeTts = await runCli(["estimate", "atlantica-tts-1.0", "--chars", "1000", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rNativeTts.code, 0);
    assert.equal(JSON.parse(rNativeTts.stdout).estimatedMad, 0.15);

    const rElTts = await runCli(["estimate", "eleven_v4", "--chars", "1000", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rElTts.code, 0);
    assert.equal(JSON.parse(rElTts.stdout).estimatedMad, 0.86);
  });

  it("handles login, whoami (nested credits + post-subcommand --api-key), and logout", async () => {
    const cfgDir = path.join(tmpDir, "cfg");
    const env = {
      ATLANTICA_CONFIG_DIR: cfgDir,
      ATLANTICA_SITE_URL: origin,
      ATLANTICA_BASE_URL: `${origin}/v1`,
    };

    const login = await runCli(["login", "--api-key", "atl_live_testkey_1234567890abcdef", "--json"], { env });
    assert.equal(login.code, 0);
    const loginData = JSON.parse(login.stdout);
    assert.equal(loginData.saved, true);
    assert.equal(loginData.account.email, "salma@atlantica.ma");
    assert.equal(loginData.account.balanceMad, 185.5);
    assert.equal(loginData.account.gift.balanceMad, 25);

    const mode = fs.statSync(path.join(cfgDir, "config.json")).mode & 0o777;
    assert.equal(mode, 0o600);

    const who = await runCli(["whoami"], { env });
    assert.equal(who.code, 0);
    assert.match(who.stdout, /185\.50 MAD/);
    assert.match(who.stdout, /Gift:/);

    const whoFlag = await runCli(["whoami", "--api-key", "atl_live_testkey_1234567890abcdef", "--json"], {
      env: { ATLANTICA_CONFIG_DIR: path.join(tmpDir, "empty"), ATLANTICA_SITE_URL: origin, ATLANTICA_BASE_URL: `${origin}/v1` },
    });
    assert.equal(whoFlag.code, 0);
    assert.equal(JSON.parse(whoFlag.stdout).keySource, "flag");

    const logout = await runCli(["logout", "--json"], { env });
    assert.equal(logout.code, 0);
    assert.equal(JSON.parse(logout.stdout).removed, true);
  });

  it("supports chat with raw '%' citations, SSE streaming, and routed headers", async () => {
    const env = {
      ATLANTICA_BASE_URL: `${origin}/v1`,
      ATLANTICA_API_KEY: "atl_live_testkey_1234567890abcdef",
    };

    const r1 = await runCli(["chat", "Chno kaygol lfasl 5?", "--citations", "--json"], { env });
    assert.equal(r1.code, 0);
    const d1 = JSON.parse(r1.stdout);
    assert.equal(d1.model, "atlantica-1.5");
    assert.match(d1.reply, /Lfasl 5/);
    assert.equal(d1.citations.length, 1);
    assert.equal(d1.route, "atlantica-native");
    assert.equal(d1.zdr, "enforced");

    const r1Legacy = await runCli(["chat", "Chno kaygol lfasl 5?", "--model", "atlantica-1.0", "--json"], { env });
    assert.equal(r1Legacy.code, 0);
    assert.equal(JSON.parse(r1Legacy.stdout).model, "atlantica-1.0");

    const r2 = await runCli(["chat", "--model", "atlantica-auto", "--stream"], {
      env,
      input: "Salam",
    });
    assert.equal(r2.code, 0);
    assert.equal(r2.stdout.trim(), "Salam khoya!");
    assert.match(r2.stderr, /Routed to: deepseek\/deepseek-v4\.1-flash-1214 \(auto-cheap\)/);
  });

  it("transcribes local audio and synthesizes native TTS by default", async () => {
    const env = {
      ATLANTICA_BASE_URL: `${origin}/v1`,
      ATLANTICA_API_KEY: "atl_live_testkey_1234567890abcdef",
    };
    const wavPath = path.join(tmpDir, "clip.wav");
    fs.writeFileSync(wavPath, Buffer.from("RIFF0000WAVEfmt "));

    const rSttDefault = await runCli(["transcribe", wavPath, "--json"], { env });
    assert.equal(rSttDefault.code, 0);
    const sttDefault = JSON.parse(rSttDefault.stdout);
    assert.equal(sttDefault.model, "atlantica-asr-1.5");
    assert.equal(sttDefault.text, "السلام عليكم لاباس");

    const rSttLegacy = await runCli(["transcribe", wavPath, "--model", "atlantica-asr-1.0", "--json"], { env });
    assert.equal(rSttLegacy.code, 0);
    const sttLegacy = JSON.parse(rSttLegacy.stdout);
    assert.equal(sttLegacy.model, "atlantica-asr-1.0");
    assert.equal(sttLegacy.text, "السلام عليكم لاباس");

    const rStt = await runCli(
      ["transcribe", wavPath, "--model", "atlantica-asrt-1.0", "--format", "verbose_json", "--json"],
      { env },
    );
    assert.equal(rStt.code, 0);
    const stt = JSON.parse(rStt.stdout);
    assert.equal(stt.scripts.tifinagh, "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ");

    const outMp3 = path.join(tmpDir, "out.mp3");
    const rTts = await runCli(["speak", "مرحبا بيكم", "-o", outMp3, "--json"], { env });
    assert.equal(rTts.code, 0);
    const tts = JSON.parse(rTts.stdout);
    assert.equal(tts.model, "atlantica-tts-1.0");
    assert.equal(tts.voice, "karim");
    assert.equal(lastSpeechBody.model, "atlantica-tts-1.0");
    assert.equal(tts.bytes, 20);
    assert.equal(fs.readFileSync(outMp3, "utf8"), "ID3MOCKMP3AUDIOBYTES");
  });

  it("supports speak --optimize, --optimize-only, and --diacritics", async () => {
    const env = {
      ATLANTICA_BASE_URL: `${origin}/v1`,
      ATLANTICA_API_KEY: "atl_live_testkey_1234567890abcdef",
    };

    const rOptOnly = await runCli(
      ["speak", "Salam, marhba bik f Marrakech", "--optimize-only", "--diacritics", "light", "--json"],
      { env },
    );
    assert.equal(rOptOnly.code, 0);
    const prep = JSON.parse(rOptOnly.stdout);
    assert.equal(prep.script, "السلام عليكم، مرحبا بيك ف مراكش.");
    assert.equal(lastPrepareBody.diacritics, "light");

    const rOptText = await runCli(["speak", "Salam, marhba bik f Marrakech", "--optimize-only"], { env });
    assert.equal(rOptText.code, 0);
    assert.equal(rOptText.stdout.trim(), "السلام عليكم، مرحبا بيك ف مراكش.");

    const optMp3 = path.join(tmpDir, "opt.mp3");
    const rSpeakOpt = await runCli(
      ["speak", "Salam, marhba bik f Marrakech", "--optimize", "-o", optMp3, "--json"],
      { env },
    );
    assert.equal(rSpeakOpt.code, 0);
    const ttsOpt = JSON.parse(rSpeakOpt.stdout);
    assert.equal(lastSpeechBody.prepare_script, "llm");
    assert.equal(lastSpeechBody.diacritics, "targeted");
    assert.equal(ttsOpt.scriptPrepared, "llm");
    assert.equal(ttsOpt.preparedScript, "السلام عليكم، مرحبا بيك ف مراكش.");

    const rBad = await runCli(["speak", "Salam", "--diacritics", "heavy"], { env });
    assert.equal(rBad.code, 2);
  });

  it("supports batch submit, list, get, results, cancel, and delete", async () => {
    const env = {
      ATLANTICA_BASE_URL: `${origin}/v1`,
      ATLANTICA_API_KEY: "atl_live_testkey_1234567890abcdef",
    };
    const batchFile = path.join(tmpDir, "prompts.jsonl");
    fs.writeFileSync(
      batchFile,
      [
        JSON.stringify({ custom_id: "r1", body: { messages: [{ role: "user", content: "Hi" }] } }),
        JSON.stringify({ custom_id: "r2", body: { messages: [{ role: "user", content: "Salam" }] } }),
      ].join("\n"),
    );

    const sub = await runCli(["batch", "submit", batchFile, "--model", "anthropic/claude-sonnet-5.5", "--json"], { env });
    assert.equal(sub.code, 0);
    assert.equal(JSON.parse(sub.stdout).id, "batch_mock1");
    assert.deepEqual(Object.keys(lastBatchBody).slice(-1), ["requests"], "requests must be last key for streaming parser");

    const lst = await runCli(["batch", "list", "--json"], { env });
    assert.equal(lst.code, 0);
    assert.equal(JSON.parse(lst.stdout).data.length, 1);

    const get = await runCli(["batch", "get", "batch_mock1", "--json"], { env });
    assert.equal(get.code, 0);
    assert.equal(JSON.parse(get.stdout).status, "completed");

    const res = await runCli(["batch", "results", "batch_mock1", "--json"], { env });
    assert.equal(res.code, 0);
    assert.equal(JSON.parse(res.stdout).results.length, 2);

    const cancel = await runCli(["batch", "cancel", "batch_mock1", "--json"], { env });
    assert.equal(cancel.code, 0);
    assert.equal(JSON.parse(cancel.stdout).status, "cancelled");

    const del = await runCli(["batch", "delete", "batch_mock1", "--json"], { env });
    assert.equal(del.code, 0);
    assert.equal(JSON.parse(del.stdout).deleted, true);
  });

  it("pre-warms the canonical native models and scaffolds init files", async () => {
    const env = {
      ATLANTICA_BASE_URL: `${origin}/v1`,
      ATLANTICA_API_KEY: "atl_live_testkey_1234567890abcdef",
    };

    const rWarmDefault = await runCli(["warmup", "--json"], { env });
    assert.equal(rWarmDefault.code, 0);
    const warmDefault = JSON.parse(rWarmDefault.stdout);
    assert.equal(warmDefault.model, "atlantica-1.5");
    assert.equal(warmDefault.status, "ready");

    const rWarmLegacy = await runCli(["warmup", "atlantica-1.0", "--json"], { env });
    assert.equal(rWarmLegacy.code, 0);
    const warmLegacy = JSON.parse(rWarmLegacy.stdout);
    assert.equal(warmLegacy.model, "atlantica-1.0");
    assert.equal(warmLegacy.status, "warming_up");

    const rWarmAsr = await runCli(["warmup", "atlantica-asr-1.5", "--json"], { env });
    assert.equal(rWarmAsr.code, 0);
    const warmAsr = JSON.parse(rWarmAsr.stdout);
    assert.equal(warmAsr.model, "atlantica-asr-1.5");
    assert.equal(warmAsr.status, "warming_up");

    const rWarmAsrLegacy = await runCli(["warmup", "atlantica-asr-1.0", "--json"], { env });
    assert.equal(rWarmAsrLegacy.code, 0);
    const warmAsrLegacy = JSON.parse(rWarmAsrLegacy.stdout);
    assert.equal(warmAsrLegacy.model, "atlantica-asr-1.0");
    assert.equal(warmAsrLegacy.status, "warming_up");

    const rWarm = await runCli(["warmup", "--all", "--json"], { env });
    assert.equal(rWarm.code, 0);
    const warm = JSON.parse(rWarm.stdout);
    assert.deepEqual(
      warm.results.map((r) => r.model),
      ["atlantica-1.5", "atlantica-1.0", "atlantica-asr-1.5", "atlantica-asr-1.0", "atlantica-tts-1.0"],
    );
    assert.equal(warm.results[0].status, "ready");
    assert.equal(warm.results[1].status, "warming_up");

    const projDir = path.join(tmpDir, "starter");
    const rInit = await runCli(["init", "--lang", "ts", "--dir", projDir, "--json"]);
    assert.equal(rInit.code, 0);
    assert.equal(fs.existsSync(path.join(projDir, ".env.example")), true);
    const starterPath = path.join(projDir, "atlantica.ts");
    assert.equal(fs.existsSync(starterPath), true);
    assert.match(fs.readFileSync(starterPath, "utf8"), /model: "atlantica-1\.5"/);
  });
});
