import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  CliError,
  DEFAULT_ELEVENLABS_VOICE,
  defaultVoice,
  prepareSpeechScript,
  requireApiKey,
  synthesizeSpeech,
  transcribeAudioFile,
  ttsProvider,
} from "../client.mjs";
import { printJson, readStdinText } from "../format.mjs";

const TAMAZIGHT_LANGUAGES = new Set([
  "zgh", "tzm", "shi", "rif", "kab", "ber", "tamazight", "amazigh", "tachelhit", "tashelhit", "tarifit", "riffian",
]);

/** The API picks the Tamazight model from its name, or from the language (then the dialect) hint */
function usesTamazightModel(model, language, dialect) {
  const id = model.trim().toLowerCase();
  if (/^(atlantica-)?asrt(-1\.0)?$/.test(id)) return true;
  if (!/^(atlantica[-/])?asr(-1\.[05])?$/.test(id)) return false;
  return TAMAZIGHT_LANGUAGES.has((language || dialect || "").trim().toLowerCase());
}

function rejectIgnoredTranscribeOptions(values) {
  const flag = values.script ? "--script" : values.dialect ? "--dialect" : null;
  if (flag && !usesTamazightModel(values.model, values.language, values.dialect)) {
    throw new CliError(
      `${flag} only applies to Tamazight. Add --language zgh (or shi, rif, tzm), or use --model atlantica-asrt-1.0.`,
      { code: 2 },
    );
  }
  if (values.diarize && /^(atlantica[-/])?asr[dt]?(-1\.[05])?$/i.test(values.model.trim())) {
    throw new CliError("--diarize is not supported by Atlantica ASR. Use --model scribe_v3.", { code: 2 });
  }
}

export async function cmdTranscribe(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      model: { type: "string", short: "m", default: "atlantica-asr-1.5" },
      language: { type: "string", short: "l" },
      script: { type: "string" },
      dialect: { type: "string" },
      diarize: { type: "boolean", default: false },
      format: { type: "string", short: "f", default: "json" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica transcribe <audio-file> [options]",
        "",
        "Transcribe a local audio file (up to 25 MB: wav, mp3, ogg, m4a, webm, flac).",
        "",
        "Options:",
        "  -m, --model <id>            STT model (default: atlantica-asr-1.5)",
        "                              Also: atlantica-asr-1.0, atlantica-asrd-1.0, atlantica-asrt-1.0, scribe_v3",
        "  -l, --language <code>       Optional language hint (e.g. ary, ar, fr, zgh)",
        "      --script <script>       Tamazight output script: latin, tifinagh, arabic",
        "                              (needs a Tamazight --language, or atlantica-asrt-1.0)",
        "      --dialect <code|auto>   Tamazight dialect hint: auto, shi, rif, tzm, zgh",
        "      --diarize               Label speakers (Scribe v3)",
        "  -f, --format <fmt>          json (default), verbose_json (3 scripts for Tamazight), text",
        "      --json                  Output structured JSON",
        "",
        "Examples:",
        "  atlantica transcribe voice-note.m4a",
        "  atlantica transcribe tamazight.wav --language zgh --format verbose_json",
      ].join("\n") + "\n",
    );
    return;
  }

  if (positionals.length === 0) {
    throw new CliError("Missing audio file path. Usage: atlantica transcribe <audio-file> [options]", { code: 2 });
  }

  if (values.script && !["latin", "tifinagh", "arabic"].includes(values.script)) {
    throw new CliError("Invalid --script (expected latin, tifinagh, or arabic).", { code: 2 });
  }
  if (values.dialect && !["auto", "shi", "rif", "tzm", "zgh"].includes(values.dialect)) {
    throw new CliError("Invalid --dialect (expected auto, shi, rif, tzm, or zgh).", { code: 2 });
  }
  if (!["json", "verbose_json", "text"].includes(values.format)) {
    throw new CliError("Invalid --format (expected json, verbose_json, or text).", { code: 2 });
  }

  rejectIgnoredTranscribeOptions(values);

  const filePath = positionals[0];
  const { data, meta } = await transcribeAudioFile(ctx.runtime, filePath, {
    model: values.model,
    language: values.language,
    script: values.script,
    dialect: values.dialect,
    diarize: values.diarize,
    responseFormat: values.format,
  });

  if (ctx.json) {
    printJson({
      model: values.model,
      file: path.basename(filePath),
      ...data,
      route: meta.route,
      zdr: meta.zdr,
    });
    return;
  }

  if (values.format === "verbose_json" && data.scripts && typeof data.scripts === "object") {
    const { bold } = ctx.style;
    if (data.scripts.tifinagh) process.stdout.write(`${bold("Tifinagh:")} ${data.scripts.tifinagh}\n`);
    if (data.scripts.latin) process.stdout.write(`${bold("Latin:")}    ${data.scripts.latin}\n`);
    if (data.scripts.arabic) process.stdout.write(`${bold("Arabic:")}   ${data.scripts.arabic}\n`);
    return;
  }

  const text = data.text ?? "";
  process.stdout.write(text + (text.endsWith("\n") ? "" : "\n"));
}

/** Options a model would silently ignore are refused before the paid request */
function rejectIgnoredSpeechOptions(values) {
  const provider = ttsProvider(values.model);
  if (provider === "router") return;
  const name = provider === "native" ? "Atlantica TTS" : "ElevenLabs voices";
  const flag = values.speed !== undefined ? "--speed" : values.instructions !== undefined ? "--instructions" : null;
  if (flag) {
    throw new CliError(`${flag} is not supported by ${name} (${values.model}).`, { code: 2 });
  }
  const format = values["response-format"];
  if (provider === "elevenlabs" && format && format !== "mp3") {
    throw new CliError(
      `--response-format ${format} is not supported by ${name}, which return MP3. Use atlantica-tts-1.0 for wav or pcm.`,
      { code: 2 },
    );
  }
}

export async function cmdSpeak(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      model: { type: "string", short: "m", default: "atlantica-tts-1.0" },
      voice: { type: "string", short: "V" },
      output: { type: "string", short: "o" },
      force: { type: "boolean", default: false },
      optimize: { type: "boolean", short: "O", default: false },
      "optimize-only": { type: "boolean", default: false },
      diacritics: { type: "string" },
      "response-format": { type: "string" },
      speed: { type: "string" },
      instructions: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica speak [text] [options]",
        "",
        "Synthesize speech from Darija, Arabic, or French text (positional or stdin).",
        "Defaults to native Atlantica TTS (atlantica-tts-1.0, 15 MAD / 100K chars, ZDR).",
        "",
        "Options:",
        "  -m, --model <id>            TTS model (default: atlantica-tts-1.0; also eleven_v4, eleven_v4_turbo)",
        "  -V, --voice <name|id>       Voice name or ID (default: karim for native TTS,",
        `                              ${DEFAULT_ELEVENLABS_VOICE} (Sarah) for ElevenLabs)`,
        "  -o, --output <path|->       Output audio path (default: speech.<format>; use '-' for stdout)",
        "      --force                 Overwrite the default output file if it exists",
        "  -O, --optimize              Review script with Atlantica LLM before synthesis (converts Arabizi,",
        "                              expands numbers/times, applies TTS guidelines)",
        "      --optimize-only         Optimize script and print it without generating audio",
        "      --diacritics <mode>     Tachkil mode for optimization: targeted (default), light, none",
        "      --response-format <fmt> Output format: mp3 (default), wav, pcm (ElevenLabs: mp3 only)",
        "      --speed <n>             Playback speed (Router models only)",
        "      --instructions <text>   Delivery instructions (Router models only)",
        "      --json                  Write file and output metadata as JSON",
        "",
        "Examples:",
        '  atlantica speak "مرحبا بيكم في أتلانتيكا" -o welcome.mp3',
        '  atlantica speak "Salam, taman 250 dh m3a 15:00" --optimize -o promo.mp3',
        '  atlantica speak "Salam, marhba bik f Marrakech" --optimize-only',
        '  echo "Salam, labas?" | atlantica speak --model eleven_v4 --voice Adam -o greeting.mp3',
      ].join("\n") + "\n",
    );
    return;
  }

  let input = positionals.join(" ").trim();
  if (!input) {
    input = (await readStdinText()).trim();
  }
  if (!input) {
    throw new CliError("Provide text to synthesize or pipe text via stdin.", { code: 2 });
  }

  if (values.diacritics && !["targeted", "light", "none"].includes(values.diacritics)) {
    throw new CliError("Invalid --diacritics (expected targeted, light, or none).", { code: 2 });
  }

  if (values["optimize-only"]) {
    requireApiKey(ctx.runtime);
    const { data } = await prepareSpeechScript(ctx.runtime, {
      input,
      diacritics: values.diacritics || "targeted",
      style: values.instructions,
    });
    if (ctx.json) {
      printJson(data);
      return;
    }
    const script = String(data.script ?? "");
    process.stdout.write(script + (script.endsWith("\n") ? "" : "\n"));
    return;
  }

  let speed;
  if (values.speed !== undefined) {
    speed = Number(values.speed);
    if (!Number.isFinite(speed) || speed <= 0) {
      throw new CliError("Invalid --speed value.", { code: 2 });
    }
  }

  const responseFormat = values["response-format"];
  if (responseFormat && !["mp3", "wav", "pcm"].includes(responseFormat)) {
    throw new CliError("Invalid --response-format (expected mp3, wav, or pcm).", { code: 2 });
  }

  rejectIgnoredSpeechOptions(values);

  // Everything that can fail locally is checked before the request, which is billed
  const output = values.output ?? `speech.${responseFormat || "mp3"}`;
  if (output === "-" && ctx.json) {
    throw new CliError("Cannot combine --output - with --json.", { code: 2 });
  }
  requireApiKey(ctx.runtime);
  if (values.output === undefined && !values.force && fs.existsSync(output)) {
    throw new CliError(`${output} already exists. Choose a path with -o, or pass --force to overwrite it.`, { code: 2 });
  }

  const voice = values.voice || defaultVoice(values.model);
  const prepareScript = values.optimize ? "llm" : values.diacritics ? "auto" : undefined;

  const { audio, contentType, meta } = await synthesizeSpeech(ctx.runtime, {
    input,
    model: values.model,
    voice,
    speed,
    instructions: values.instructions,
    responseFormat,
    prepareScript,
    diacritics: values.diacritics || (values.optimize ? "targeted" : undefined),
  });

  if (output === "-") {
    process.stdout.write(audio);
    return;
  }

  const outPath = path.resolve(output);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, audio);

  const summary = {
    output: outPath,
    bytes: audio.length,
    contentType,
    model: values.model,
    voice: voice ?? null,
    characters: (meta.preparedScript || input).length,
    route: meta.route,
    zdr: meta.zdr,
    ...(meta.scriptPrepared ? { scriptPrepared: meta.scriptPrepared } : {}),
    ...(meta.diacritics ? { diacritics: meta.diacritics } : {}),
    ...(meta.preparedScript ? { preparedScript: meta.preparedScript } : {}),
  };

  if (ctx.json) {
    printJson(summary);
    return;
  }

  const { green, bold, dim } = ctx.style;
  if (meta.preparedScript) {
    process.stderr.write(`${dim(`Optimized script (${meta.diacritics || "targeted"}): ${meta.preparedScript}`)}\n`);
  }
  process.stdout.write(
    `${green("Saved")} ${bold(output)} ${dim(`(${audio.length} bytes, ${values.model}, voice=${voice ?? "default"})`)}\n`,
  );
}
