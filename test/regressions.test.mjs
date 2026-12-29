import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { CLI_VERSION, createChatCompletion } from "../src/client.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BIN = path.join(ROOT, "bin/atlantica.mjs");
const RUNTIME_ARGS = process.versions.deno ? ["run", "-A"] : [];
const KEY = "atl_live_testkey_1234567890abcdef";

describe("@atlantica/cli regressions", () => {
  let server;
  let origin;
  let tmp;
  let requests;
  /** Set by each test: (req, res, body) => void */
  let respond;

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "atlantica-cli-reg-"));
    server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const body = Buffer.concat(chunks).toString("utf8");
      requests.push({ method: req.method, url: new URL(req.url, "http://x"), body });
      respond(req, res, body);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
  });
  beforeEach(() => {
    requests = [];
    respond = (_req, res) => res.writeHead(500).end();
  });
  after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  function run(args, { env = {}, input, cwd = tmp } = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [...RUNTIME_ARGS, BIN, ...args], {
        cwd,
        env: {
          ...process.env,
          NO_COLOR: "1",
          ATLANTICA_API_KEY: KEY,
          ATLANTICA_BASE_URL: `${origin}/v1`,
          ATLANTICA_SITE_URL: origin,
          ATLANTICA_CONFIG_DIR: path.join(tmp, "no-config"),
          ...env,
        },
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      child.stdin.end(input);
    });
  }

  const json = (res, status, data, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(JSON.stringify(data));
  };
  const sse = (res) => res.writeHead(200, { "Content-Type": "text/event-stream" });
  const delta = (content, finish_reason = null) =>
    `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}`;

  it("keeps the version the same in every file", () => {
    for (const file of ["package.json", "jsr.json"]) {
      assert.equal(JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")).version, CLI_VERSION);
    }
  });

  describe("streams", () => {
    it("fails on an error event, even when followed by [DONE]", async () => {
      respond = (_req, res) => {
        sse(res);
        res.end(`${delta("partial")}\n\ndata: {"error":{"message":"model crashed"}}\n\ndata: [DONE]\n\n`);
      };
      const r = await run(["chat", "hi", "--stream"]);
      assert.equal(r.code, 1);
      assert.equal(r.stdout, "partial\n");
      assert.match(r.stderr, /model crashed/);
    });

    it("fails when the connection is cut or the stream just stops", async () => {
      respond = (_req, res) => {
        sse(res);
        res.write(`${delta("partial")}\n\n`, () => setTimeout(() => res.destroy(), 50));
      };
      const cut = await run(["chat", "hi", "--stream"]);
      assert.equal(cut.code, 1);
      assert.match(cut.stderr, /before the answer finished/);

      respond = (_req, res) => {
        sse(res);
        res.end(`${delta("partial")}\n\n`);
      };
      const stopped = await run(["chat", "hi", "--stream"]);
      assert.equal(stopped.code, 1);
      assert.match(stopped.stderr, /before the answer finished/);
    });

    it("reads a last event without a trailing newline", async () => {
      respond = (_req, res) => {
        sse(res);
        res.end(`${delta("Salam ")}\n\n${delta("khoya", "stop")}`);
      };
      const r = await run(["chat", "hi", "--stream"]);
      assert.equal(r.code, 0);
      assert.equal(r.stdout, "Salam khoya\n");
    });

    it("accepts [DONE] without a finish_reason", async () => {
      respond = (_req, res) => {
        sse(res);
        res.end(`${delta("ok")}\n\ndata: [DONE]\n\n`);
      };
      assert.equal((await run(["chat", "hi", "--stream"])).code, 0);
    });

    it("times out on silence, not on the length of the answer", async () => {
      const runtime = { apiKey: KEY, baseUrl: `${origin}/v1` };
      const payload = { model: "m", messages: [], stream: true };
      respond = async (_req, res) => {
        sse(res);
        for (let i = 0; i < 6; i++) {
          res.write(`${delta(String(i))}\n\n`);
          await new Promise((r) => setTimeout(r, 150));
        }
        res.end(`${delta("", "stop")}\n\n`);
      };
      const { data } = await createChatCompletion(runtime, payload, { idleTimeoutMs: 600 });
      assert.equal(data.choices[0].message.content, "012345");

      respond = (_req, res) => {
        sse(res);
        res.write(`${delta("a")}\n\n`);
      };
      await assert.rejects(createChatCompletion(runtime, payload, { idleTimeoutMs: 200 }), /No data from the API/);
    });
  });

  describe("retries", () => {
    const unavailable = (_req, res) => json(res, 503, { error: { message: "warming up" } }, { "Retry-After": "0" });

    it("does not repeat a request that can be billed on 503", async () => {
      respond = unavailable;
      const audio = path.join(tmp, "a.wav");
      fs.writeFileSync(audio, "RIFF");
      for (const args of [
        ["chat", "hi"],
        ["chat", "hi", "--stream"],
        ["speak", "hi", "-o", "x.mp3"],
        ["transcribe", audio],
      ]) {
        requests = [];
        const r = await run(args);
        assert.equal(r.code, 1);
        assert.match(r.stderr, /503/);
        assert.equal(requests.length, 1, args.join(" "));
      }
    });

    it("still retries reads on 503, and billed requests on 429", async () => {
      respond = (req, res) => (requests.length < 3 ? unavailable(req, res) : json(res, 200, { models: [] }));
      assert.equal((await run(["models"])).code, 0);
      assert.equal(requests.length, 3);

      requests = [];
      respond = (_req, res) =>
        requests.length < 2
          ? json(res, 429, { error: { message: "slow down" } }, { "Retry-After": "0" })
          : json(res, 200, { choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
      const r = await run(["chat", "hi"]);
      assert.equal(r.stdout, "ok\n");
      assert.equal(requests.length, 2);
    });

    it("retries a billed request when the connection was refused", { skip: Boolean(process.versions.deno) }, async () => {
      const probe = http.createServer((_req, res) =>
        json(res, 200, { choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }),
      );
      await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
      const { port } = probe.address();
      await new Promise((resolve) => probe.close(resolve));
      const pending = createChatCompletion({ apiKey: KEY, baseUrl: `http://127.0.0.1:${port}/v1` }, { model: "m" });
      setTimeout(() => probe.listen(port, "127.0.0.1"), 100);
      const { data } = await pending;
      assert.equal(data.choices[0].message.content, "ok");
      probe.closeAllConnections?.();
      await new Promise((resolve) => probe.close(resolve));
    });
  });

  describe("speak", () => {
    const audio = (_req, res) => res.writeHead(200, { "Content-Type": "audio/mpeg" }).end("AUDIO");

    it("defaults to the karim voice and passes other voices through", async () => {
      respond = audio;
      const voiceFor = async (...args) => {
        requests = [];
        assert.equal((await run(["speak", "salam", "-o", "v.mp3", ...args])).code, 0);
        return JSON.parse(requests[0].body).voice;
      };
      assert.equal(await voiceFor(), "karim");
      assert.equal(await voiceFor("--voice", "khadija"), "khadija");
      assert.equal(await voiceFor("-V", "rachid"), "rachid");
      assert.equal(JSON.parse(requests[0].body).model, "atlantica-tts-1.0");
    });

    it("refuses removed and ignored options, before any request", async () => {
      respond = audio;
      for (const args of [
        ["--speed", "1.2"],
        ["--instructions", "calm"],
        ["--instructions", "calm", "--optimize"],
        ["-o", "-", "--json"],
      ]) {
        const r = await run(["speak", "salam", ...args]);
        assert.equal(r.code, 2, args.join(" "));
      }
      assert.equal(requests.length, 0);

      respond = (_req, res) => json(res, 200, { script: "salam" });
      assert.equal((await run(["speak", "salam", "--optimize-only", "--instructions", "calm"])).code, 0);
      assert.equal(JSON.parse(requests[0].body).style, "calm");
    });

    it("names the default file after the format and does not overwrite it", async () => {
      respond = audio;
      const cwd = fs.mkdtempSync(path.join(tmp, "out-"));
      assert.equal((await run(["speak", "salam", "--response-format", "wav"], { cwd })).code, 0);
      assert.deepEqual(fs.readdirSync(cwd), ["speech.wav"]);

      requests = [];
      const again = await run(["speak", "salam", "--response-format", "wav"], { cwd });
      assert.equal(again.code, 2);
      assert.match(again.stderr, /already exists/);
      assert.equal(requests.length, 0);
      assert.equal((await run(["speak", "salam", "--response-format", "wav", "--force"], { cwd })).code, 0);
    });
  });

  describe("transcribe", () => {
    let file;
    before(() => {
      file = path.join(tmp, "clip.wav");
      fs.writeFileSync(file, "RIFF");
    });

    it("prints text for -f text, whether the model answers in JSON or plain text", async () => {
      respond = (_req, res) => json(res, 200, { text: "salam", words: [] });
      assert.equal((await run(["transcribe", file, "-f", "text"])).stdout, "salam\n");
      respond = (_req, res) => res.writeHead(200, { "Content-Type": "text/plain" }).end("labas\n");
      assert.equal((await run(["transcribe", file, "-f", "text"])).stdout, "labas\n");
    });

    it("refuses Tamazight options on other models", async () => {
      respond = (_req, res) => json(res, 200, { text: "azul" });
      for (const args of [
        ["--script", "latin"],
        ["--dialect", "auto"],
        ["--script", "latin", "--language", "ary", "--dialect", "shi"],
        ["--script", "latin", "-m", "atlantica-asrd-1.0", "--language", "zgh"],
        ["--diarize"],
      ]) {
        assert.equal((await run(["transcribe", file, ...args])).code, 2, args.join(" "));
      }
      assert.equal(requests.length, 0);
      for (const args of [
        ["--script", "latin", "--language", "zgh"],
        ["--dialect", "shi"],
        ["--script", "latin", "--language", "zgh", "-m", "atlantica-asr-1.0"],
        ["--dialect", "shi", "-m", "atlantica-asr-1.0"],
        ["--script", "arabic", "-m", "atlantica-asrt-1.0"],
      ]) {
        assert.equal((await run(["transcribe", file, ...args])).code, 0, args.join(" "));
      }
    });
  });

  describe("command line", () => {
    it("never prints a key that contains a line break", async () => {
      const bad = "atl_live_secret\npart_two";
      for (const args of [["chat", "hi"], ["login", "--api-key", bad], ["whoami"], ["login", "--no-verify", "--api-key", bad]]) {
        const r = await run([...args, "--json"], { env: { ATLANTICA_API_KEY: bad } });
        assert.equal(r.code, 2);
        assert.doesNotMatch(r.stdout + r.stderr, /secret|part_two/);
      }
      assert.equal(requests.length, 0);
    });

    it("rejects names inherited from Object", async () => {
      assert.equal((await run(["constructor"])).code, 2);
      assert.equal((await run(["init", "--lang", "constructor"])).code, 2);
    });

    it("warns about http:// for other machines only", async () => {
      respond = (_req, res) => json(res, 200, { models: [] });
      assert.doesNotMatch((await run(["models"])).stderr, /not HTTPS/);
      const r = await run(["speak", "salam", "--diacritics", "heavy"], { env: { ATLANTICA_BASE_URL: "http://api.example.com/v1" } });
      assert.match(r.stderr, /http:\/\/api\.example\.com is not HTTPS/);
    });

    it("exits quietly when the reader closes the pipe", { skip: process.platform === "win32" }, async () => {
      const models = Array.from({ length: 20_000 }, (_, i) => ({ id: `model-${i}`, kind: "chat", lab: "x" }));
      respond = (_req, res) => json(res, 200, { models });
      const r = await new Promise((resolve) => {
        const child = spawn(process.execPath, [...RUNTIME_ARGS, BIN, "models"], {
          env: { ...process.env, ATLANTICA_SITE_URL: origin, ATLANTICA_BASE_URL: `${origin}/v1`, ATLANTICA_API_KEY: "" },
        });
        let stderr = "";
        child.stderr.on("data", (d) => (stderr += d));
        child.stdout.once("data", () => child.stdout.destroy());
        child.on("close", (code) => resolve({ code, stderr }));
      });
      assert.deepEqual(r, { code: 0, stderr: "" });
    });

    it("fails fast with exit code 2 on open non-TTY stdin with no prompt", async () => {
      const started = Date.now();
      const r = await new Promise((resolve) => {
        const child = spawn(process.execPath, [...RUNTIME_ARGS, BIN, "tifinagh"], {
          stdio: ["pipe", "pipe", "pipe"],
          env: { ...process.env, ATLANTICA_API_KEY: "" },
        });
        // Keep stdin open on purpose to simulate a script/agent runner
        let stderr = "";
        child.stderr.on("data", (d) => (stderr += d));
        child.on("close", (code) => resolve({ code, stderr, elapsed: Date.now() - started }));
      });
      assert.equal(r.code, 2);
      assert.ok(r.elapsed < 3000, `expected fast exit, took ${r.elapsed}ms`);
    });

    it("stops parsing global flags after -- terminator", async () => {
      const r = await run(["tifinagh", "--to", "latin", "--", "--json"]);
      assert.equal(r.code, 0);
      assert.equal(r.stdout.trim(), "--json");
    });

    it("returns exit code 2 and unified JSON error shape for unknown flags", async () => {
      const r = await run(["models", "--definitely-not-a-flag", "--json"]);
      assert.equal(r.code, 2);
      const parsed = JSON.parse(r.stdout);
      assert.equal(parsed.error.code, 2);
      assert.equal(parsed.error.status, null);
      assert.ok(typeof parsed.error.message === "string" && parsed.error.message.length > 0);
    });

    it("rejects --stream combined with --json on chat with exit code 2", async () => {
      const r = await run(["chat", "hello", "--stream", "--json"], { env: { ATLANTICA_API_KEY: "atl_live_test" } });
      assert.equal(r.code, 2);
      const parsed = JSON.parse(r.stdout);
      assert.equal(parsed.error.code, 2);
      assert.match(parsed.error.message, /Cannot combine --stream with --json/);
    });

    it("rejects mismatched unit flags on estimate with exit code 2", async () => {
      respond = (_req, res) =>
        json(res, 200, {
          models: [{ id: "atlantica-1.0", kind: "chat", lab: "atlantica", provider: "atlantica", price: { basis: "tokens", in: 2, out: 6 } }],
        });
      const r = await run(["estimate", "atlantica-1.0", "--seconds", "60", "--json"]);
      assert.equal(r.code, 2);
      const parsed = JSON.parse(r.stdout);
      assert.equal(parsed.error.code, 2);
      assert.match(parsed.error.message, /priced by tokens/);
    });

    it("allows login to read ATLANTICA_API_KEY non-interactively with --no-verify", async () => {
      const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "atl-cli-login-"));
      try {
        const r = await run(["login", "--no-verify", "--json"], {
          env: {
            ATLANTICA_API_KEY: "atl_live_env_secret_123456",
            XDG_CONFIG_HOME: tmpHome,
            HOME: tmpHome,
          },
        });
        assert.equal(r.code, 0, r.stderr || r.stdout);
        const parsed = JSON.parse(r.stdout);
        assert.equal(parsed.saved, true);
      } finally {
        fs.rmSync(tmpHome, { recursive: true, force: true });
      }
    });
  });
});
