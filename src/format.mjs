export function createStyler({ noColor = false } = {}) {
  const enabled = !noColor && !process.env.NO_COLOR && Boolean(process.stdout.isTTY);
  const wrap = (code) => (text) => (enabled ? `\x1b[${code}m${text}\x1b[0m` : String(text));
  return {
    bold: wrap("1"),
    dim: wrap("2"),
    red: wrap("31"),
    green: wrap("32"),
    yellow: wrap("33"),
    cyan: wrap("36"),
    magenta: wrap("35"),
  };
}

export function renderTable(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(
      String(h).length,
      ...rows.map((r) => stripAnsi(String(r[i] ?? "")).length),
    ),
  );
  const pad = (val, w) => {
    const str = String(val ?? "");
    const visible = stripAnsi(str).length;
    return str + " ".repeat(Math.max(0, w - visible));
  };
  const headerLine = headers.map((h, i) => pad(h, widths[i])).join("  ");
  const sepLine = widths.map((w) => "-".repeat(w)).join("  ");
  const bodyLines = rows.map((r) => r.map((cell, i) => pad(cell, widths[i])).join("  "));
  return [headerLine, sepLine, ...bodyLines].join("\n");
}

export function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, "");
}

export function printJson(data) {
  process.stdout.write(JSON.stringify(data, null, 2) + "\n");
}

export async function readStdinText() {
  if (process.stdin.isTTY) return "";
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export function formatMad(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0.00 MAD";
  if (n > 0 && n < 0.01) return `${n.toFixed(4)} MAD`;
  return `${n.toFixed(2)} MAD`;
}
