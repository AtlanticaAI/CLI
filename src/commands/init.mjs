import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { CliError } from "../client.mjs";
import { printJson } from "../format.mjs";

const TEMPLATES = {
  ts: {
    file: "atlantica.ts",
    content: `import OpenAI from "openai";

export const atlantica = new OpenAI({
  baseURL: process.env.ATLANTICA_BASE_URL || "https://api.atlantica.ma/v1",
  apiKey: process.env.ATLANTICA_API_KEY,
});

// Example: Moroccan Darija chat with verified RAG citations
async function main() {
  const completion = await atlantica.chat.completions.create({
    model: "atlantica-1.0",
    messages: [{ role: "user", content: "Chno kaygol lfasl 5 men dostour 2011?" }],
    // @ts-expect-error Atlantica extension fields
    use_rag: true,
    return_citations: true,
  });

  console.log(completion.choices[0]?.message?.content);
}

if (import.meta.url === \`file://\${process.argv[1]}\`) {
  main();
}
`,
  },
  js: {
    file: "atlantica.mjs",
    content: `import OpenAI from "openai";

export const atlantica = new OpenAI({
  baseURL: process.env.ATLANTICA_BASE_URL || "https://api.atlantica.ma/v1",
  apiKey: process.env.ATLANTICA_API_KEY,
});

const completion = await atlantica.chat.completions.create({
  model: "atlantica-1.0",
  messages: [{ role: "user", content: "Chno kaygol lfasl 5 men dostour 2011?" }],
  use_rag: true,
  return_citations: true,
});

console.log(completion.choices[0]?.message?.content);
`,
  },
  python: {
    file: "atlantica_client.py",
    content: `import os
from openai import OpenAI

client = OpenAI(
    base_url=os.environ.get("ATLANTICA_BASE_URL", "https://api.atlantica.ma/v1"),
    api_key=os.environ["ATLANTICA_API_KEY"],
)

if __name__ == "__main__":
    completion = client.chat.completions.create(
        model="atlantica-1.0",
        messages=[{"role": "user", "content": "Chno kaygol lfasl 5 men dostour 2011?"}],
        extra_body={"use_rag": True, "return_citations": True},
    )
    print(completion.choices[0].message.content)
`,
  },
};

const ENV_EXAMPLE = `# Atlantica API key from https://atlantica.ma/console
ATLANTICA_API_KEY=atl_live_your_key_here
ATLANTICA_BASE_URL=https://api.atlantica.ma/v1
`;

export async function cmdInit(args, ctx) {
  const { values } = parseArgs({
    args,
    options: {
      lang: { type: "string", short: "l", default: "ts" },
      dir: { type: "string", short: "d", default: "." },
      force: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica init [options]",
        "",
        "Scaffold an OpenAI-SDK starter client and .env.example for the Atlantica API.",
        "",
        "Options:",
        "  -l, --lang <ts|js|python>   Starter language (default: ts)",
        "  -d, --dir <path>            Target directory (default: current directory)",
        "      --force                 Overwrite existing files",
        "      --json                  Output JSON summary",
      ].join("\n") + "\n",
    );
    return;
  }

  const lang = values.lang.toLowerCase();
  const tpl = Object.hasOwn(TEMPLATES, lang) ? TEMPLATES[lang] : null;
  if (!tpl) {
    throw new CliError(`Unsupported --lang '${values.lang}'. Expected ts, js, or python.`, { code: 2 });
  }

  const targetDir = path.resolve(values.dir);
  fs.mkdirSync(targetDir, { recursive: true });

  const created = [];
  const skipped = [];

  for (const entry of [
    { name: ".env.example", content: ENV_EXAMPLE },
    { name: tpl.file, content: tpl.content },
  ]) {
    const dest = path.join(targetDir, entry.name);
    if (fs.existsSync(dest) && !values.force) {
      skipped.push(dest);
    } else {
      fs.writeFileSync(dest, entry.content, "utf8");
      created.push(dest);
    }
  }

  const payload = {
    lang,
    dir: targetDir,
    created,
    skipped,
    baseUrl: "https://api.atlantica.ma/v1",
    mcpUrl: "https://atlantica.ma/mcp",
  };

  if (ctx.json) {
    printJson(payload);
    return;
  }

  const { green, yellow, bold, dim } = ctx.style;
  for (const file of created) {
    process.stdout.write(`${green("Created")} ${bold(path.relative(process.cwd(), file) || file)}\n`);
  }
  for (const file of skipped) {
    process.stdout.write(`${yellow("Skipped")} ${path.relative(process.cwd(), file) || file} ${dim("(already exists; pass --force to overwrite)")}\n`);
  }
  process.stdout.write("\nNext steps:\n");
  process.stdout.write("  1. Get an API key at https://atlantica.ma/console (or run `atlantica login`)\n");
  process.stdout.write(
    lang === "python"
      ? "  2. Install SDK: pip install openai\n"
      : "  2. Install SDK: npm install openai\n",
  );
  process.stdout.write("  3. Connect an AI coding agent via MCP: https://atlantica.ma/mcp\n");
}
