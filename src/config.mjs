import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_API_BASE_URL = "https://api.atlantica.ma/v1";
export const DEFAULT_SITE_URL = "https://atlantica.ma";

export function configDir(env = process.env) {
  if (env.ATLANTICA_CONFIG_DIR) return env.ATLANTICA_CONFIG_DIR;
  const xdg = env.XDG_CONFIG_HOME;
  if (xdg) return path.join(xdg, "atlantica");
  return path.join(os.homedir(), ".config", "atlantica");
}

export function configPath(env = process.env) {
  return path.join(configDir(env), "config.json");
}

export function readConfig(env = process.env) {
  const file = configPath(env);
  try {
    const raw = fs.readFileSync(file, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function writeConfig(next, env = process.env) {
  const dir = configDir(env);
  const file = configPath(env);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const merged = { ...readConfig(env), ...next };
  for (const key of Object.keys(merged)) {
    if (merged[key] === undefined || merged[key] === null || merged[key] === "") {
      delete merged[key];
    }
  }
  fs.writeFileSync(file, JSON.stringify(merged, null, 2) + "\n", { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Ignore chmod failures on non-POSIX filesystems
  }
  return file;
}

export function clearConfigKey(env = process.env) {
  const file = configPath(env);
  const current = readConfig(env);
  if (!("apiKey" in current)) return false;
  delete current.apiKey;
  if (Object.keys(current).length === 0) {
    try {
      fs.unlinkSync(file);
    } catch {
      // Ignore missing file
    }
  } else {
    fs.writeFileSync(file, JSON.stringify(current, null, 2) + "\n", { mode: 0o600 });
  }
  return true;
}

export function resolveRuntime(opts = {}, env = process.env) {
  const saved = readConfig(env);
  let apiKey = "";
  let apiKeySource = "none";

  if (opts.apiKey) {
    apiKey = String(opts.apiKey).trim();
    apiKeySource = "flag";
  } else if (env.ATLANTICA_API_KEY) {
    apiKey = String(env.ATLANTICA_API_KEY).trim();
    apiKeySource = "env";
  } else if (saved.apiKey) {
    apiKey = String(saved.apiKey).trim();
    apiKeySource = "config";
  }

  const baseUrl = normalizeBaseUrl(
    opts.baseUrl || env.ATLANTICA_BASE_URL || saved.baseUrl || DEFAULT_API_BASE_URL,
  );
  const siteUrl = normalizeOrigin(
    opts.siteUrl || env.ATLANTICA_SITE_URL || saved.siteUrl || DEFAULT_SITE_URL,
  );

  return {
    apiKey,
    apiKeySource,
    baseUrl,
    apiOrigin: baseUrl.replace(/\/v1$/i, ""),
    siteUrl,
    configFile: configPath(env),
  };
}

export function normalizeBaseUrl(url) {
  const clean = String(url || DEFAULT_API_BASE_URL).trim().replace(/\/+$/, "");
  return clean.endsWith("/v1") ? clean : `${clean}/v1`;
}

export function normalizeOrigin(url) {
  return String(url || DEFAULT_SITE_URL).trim().replace(/\/+$/, "");
}

/** True for plain http:// to another machine */
export function isInsecureUrl(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "http:" && !/^(localhost|.*\.localhost|127(\.\d+){3}|\[::1\])$/.test(hostname);
  } catch {
    return false;
  }
}

export function maskApiKey(key) {
  if (!key) return "(none)";
  const s = String(key);
  if (s.length <= 16) return `${s.slice(0, 4)}...`;
  return `${s.slice(0, 12)}...${s.slice(-4)}`;
}
