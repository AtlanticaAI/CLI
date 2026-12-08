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

const MOCK_CATALOG = {
  version: 1,
  updatedAt: "2026-12-08T03:17:19.837Z",
  models: [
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
      id: "deepseek/deepseek-v4.1-flash-1017",
      name: "DeepSeek V4.1 Flash",
      lab: "deepseek",
      kind: "chat",
      provider: "openrouter",
      zdr: true,
      price: { basis: "tokens", in: 1.5, out: 4.5 },
    },
    {
      id: "atlantica-asrd-1.0",
      name: "Atlantica ASRD",
      lab: "atlantica",
      kind: "stt",
      provider: "native",
      zdr: true,
      price: { basis: "minutes", unit: 6 },
    },
    {
      id: "atlantica-asrt-1.0",
      name: "Atlantica ASRT",
      lab: "atlantica",
      kind: "stt",
      provider: "native",
      zdr: true,
      price: { basis: "minutes", unit: 8 },
    },
    {
      id: "eleven_v4",
      name: "ElevenLabs V4",
      lab: "elevenlabs",
      kind: "tts",
      provider: "elevenlabs",
      zdr: false,
      price: { basis: "chars", unit: 0.86 },
      voices: [
        { id: "EXAVITQu4vr4xnSDxMaL", name: "Sarah" },
        { id: "pNInz6obpgDQGcFmaJgB", name: "Adam" },
      ],
    },
  ],
};

function runCli(args, { env = {}, input = undefined, cwd = undefined } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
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
            release: "Atlantica 1.0",
            models: { chat: "atlantica-1.0", asrd: "atlantica-asrd-1.0", asrt: "atlantica-asrt-1.0" },
            asr_configured: { asrd: true, asrt: true },
            router_configured: true,
            router_fee_pct: 7,
            zdr_enforced: true,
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
                balanceMad: 185.5,
                purchasedMad: 200,
                spentMad: 14.5,
                currency: "MAD",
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
        const ready = m === "atlantica-1.0";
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
            "X-Atlantica-ZDR": "enforced",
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

      if (url.pathname === "/v1/audio/speech" && req.method === "POST") {
        res.writeHead(200, {
          "Content-Type": "audio/mpeg",
          "X-Atlantica-Route": "elevenlabs-tts",
          "X-Atlantica-ZDR": "standard",
        });
        res.end(Buffer.from("ID3MOCKMP3AUDIOBYTES"));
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

  it("prints version and help cleanly", async () => {
    const ver = await runCli(["--version"]);
    assert.equal(ver.code, 0);
    assert.match(ver.stdout.trim(), /^\d+\.\d+\.\d+$/);

    const help = await runCli(["--help"]);
    assert.equal(help.code, 0);
    assert.match(help.stdout, /atlantica <command>/);

    const bad = await runCli(["nonexistent-cmd", "--json"]);
    assert.equal(bad.code, 2);
    assert.match(JSON.parse(bad.stdout).error.message, /Unknown command/);
  });

  it("converts Tamazight scripts offline via args and stdin", async () => {
    const r1 = await runCli(["tifinagh", "azul fellawen"]);
    assert.equal(r1.code, 0);
    assert.equal(r1.stdout.trim(), "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ");

    const r2 = await runCli(["tifinagh", "--to", "all", "--json"], { input: "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ\n" });
    assert.equal(r2.code, 0);
    const parsed = JSON.parse(r2.stdout);
    assert.equal(parsed.detectedScript, "tifinagh");
    assert.equal(parsed.scripts.tifinagh, "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ");
    assert.ok(parsed.scripts.latin.length > 0);
    assert.ok(parsed.scripts.arabic.length > 0);
  });

  it("checks API health", async () => {
    const r = await runCli(["health", "--json"], { env: { ATLANTICA_BASE_URL: `${origin}/v1` } });
    assert.equal(r.code, 0);
    const data = JSON.parse(r.stdout);
    assert.equal(data.status, "ok");
    assert.equal(data.router_fee_pct, 7);
    assert.equal(data.zdr_enforced, true);
  });

  it("lists and filters models and voices from catalog", async () => {
    const r1 = await runCli(["models", "--kind", "chat", "--zdr", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(r1.code, 0);
    const d1 = JSON.parse(r1.stdout);
    assert.equal(d1.count, 2);

    const r2 = await runCli(["models", "--voices"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(r2.code, 0);
    assert.match(r2.stdout, /eleven_v4/);
    assert.match(r2.stdout, /Sarah, Adam/);
  });

  it("estimates MAD costs with 10s audio minimum", async () => {
    const rChat = await runCli(["estimate", "atlantica-1.0", "--in", "100000", "--out", "50000", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rChat.code, 0);
    assert.equal(JSON.parse(rChat.stdout).estimatedMad, 0.8);

    const rStt = await runCli(["estimate", "atlantica-asrd-1.0", "--seconds", "5", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rStt.code, 0);
    const sttData = JSON.parse(rStt.stdout);
    assert.equal(sttData.breakdown.billedSeconds, 10);
    assert.equal(sttData.estimatedMad, 0.01);

    const rTts = await runCli(["estimate", "eleven_v4", "--chars", "1000", "--json"], {
      env: { ATLANTICA_SITE_URL: origin },
    });
    assert.equal(rTts.code, 0);
    assert.equal(JSON.parse(rTts.stdout).estimatedMad, 0.86);
  });

  it("handles login, whoami, and logout with 0600 config permissions", async () => {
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

    const mode = fs.statSync(path.join(cfgDir, "config.json")).mode & 0o777;
    assert.equal(mode, 0o600);

    const who = await runCli(["whoami", "--json"], { env });
    assert.equal(who.code, 0);
    const whoData = JSON.parse(who.stdout);
    assert.equal(whoData.keySource, "config");
    assert.equal(whoData.account.balanceMad, 185.5);

    const logout = await runCli(["logout", "--json"], { env });
    assert.equal(logout.code, 0);
    assert.equal(JSON.parse(logout.stdout).removed, true);
  });

  it("supports chat (non-streaming with citations and SSE streaming)", async () => {
    const env = {
      ATLANTICA_BASE_URL: `${origin}/v1`,
      ATLANTICA_API_KEY: "atl_live_testkey_1234567890abcdef",
    };

    const r1 = await runCli(["chat", "Chno kaygol lfasl 5?", "--citations", "--json"], { env });
    assert.equal(r1.code, 0);
    const d1 = JSON.parse(r1.stdout);
    assert.match(d1.reply, /Lfasl 5/);
    assert.equal(d1.citations.length, 1);
    assert.equal(d1.route, "atlantica-native");
    assert.equal(d1.zdr, "enforced");

    const r2 = await runCli(["chat", "--model", "deepseek/deepseek-v4.1-flash-1017", "--stream"], {
      env,
      input: "Salam",
    });
    assert.equal(r2.code, 0);
    assert.equal(r2.stdout.trim(), "Salam khoya!");
  });

  it("transcribes local audio and synthesizes MP3 speech", async () => {
    const env = {
      ATLANTICA_BASE_URL: `${origin}/v1`,
      ATLANTICA_API_KEY: "atl_live_testkey_1234567890abcdef",
    };
    const wavPath = path.join(tmpDir, "clip.wav");
    fs.writeFileSync(wavPath, Buffer.from("RIFF0000WAVEfmt "));

    const rStt = await runCli(
      ["transcribe", wavPath, "--model", "atlantica-asrt-1.0", "--format", "verbose_json", "--json"],
      { env },
    );
    assert.equal(rStt.code, 0);
    const stt = JSON.parse(rStt.stdout);
    assert.equal(stt.scripts.tifinagh, "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ");

    const outMp3 = path.join(tmpDir, "out.mp3");
    const rTts = await runCli(["speak", "مرحبا بيكم", "--voice", "Sarah", "-o", outMp3, "--json"], { env });
    assert.equal(rTts.code, 0);
    const tts = JSON.parse(rTts.stdout);
    assert.equal(tts.bytes, 20);
    assert.equal(fs.readFileSync(outMp3, "utf8"), "ID3MOCKMP3AUDIOBYTES");
  });

  it("pre-warms native models and scaffolds init files", async () => {
    const env = {
      ATLANTICA_BASE_URL: `${origin}/v1`,
      ATLANTICA_API_KEY: "atl_live_testkey_1234567890abcdef",
    };

    const rWarm = await runCli(["warmup", "--all", "--json"], { env });
    assert.equal(rWarm.code, 0);
    const warm = JSON.parse(rWarm.stdout);
    assert.equal(warm.results.length, 3);
    assert.equal(warm.results[0].status, "ready");
    assert.equal(warm.results[1].status, "warming_up");

    const projDir = path.join(tmpDir, "starter");
    const rInit = await runCli(["init", "--lang", "ts", "--dir", projDir, "--json"]);
    assert.equal(rInit.code, 0);
    assert.equal(fs.existsSync(path.join(projDir, ".env.example")), true);
    assert.equal(fs.existsSync(path.join(projDir, "atlantica.ts")), true);
  });
});
