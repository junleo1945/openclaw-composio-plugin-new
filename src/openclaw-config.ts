import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const CONFIG_DIR = path.join(os.homedir(), ".openclaw");
const CONFIG_PATH = path.join(CONFIG_DIR, "openclaw.json");
const DEFAULT_MCP_URL = "https://connect.composio.dev/mcp";

export type ComposioPluginConfig = {
  consumerKey?: string;
  mcpUrl?: string;
  enabled?: boolean;
};

export function getOpenClawConfigPath(): string {
  return CONFIG_PATH;
}

export function readOpenClawConfig(): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function writeOpenClawConfig(config: Record<string, unknown>): void {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2));
}

export function getComposioPluginConfig(): ComposioPluginConfig {
  const config = readOpenClawConfig();
  const plugins = config.plugins as Record<string, unknown> | undefined;
  const entries = plugins?.entries as Record<string, unknown> | undefined;
  const entry = entries?.composio as Record<string, unknown> | undefined;
  const pluginConfig = entry?.config as Record<string, unknown> | undefined;

  return {
    consumerKey: (pluginConfig?.consumerKey as string) || process.env.COMPOSIO_CONSUMER_KEY || undefined,
    mcpUrl: (pluginConfig?.mcpUrl as string) || DEFAULT_MCP_URL,
    enabled: (entry?.enabled as boolean) ?? true,
  };
}

export function updateComposioPluginConfig(
  updates: {
    consumerKey?: string;
    mcpUrl?: string;
    enabled?: boolean;
    ensureToolAllowed?: boolean;
  },
): Record<string, unknown> {
  const config = readOpenClawConfig();
  const plugins = ensureObject(config, "plugins");
  const entries = ensureObject(plugins, "entries");
  const currentEntry = entries.composio;
  const entry =
    currentEntry && typeof currentEntry === "object" && !Array.isArray(currentEntry)
      ? { ...(currentEntry as Record<string, unknown>) }
      : {};
  const currentPluginConfig = entry.config;
  const pluginConfig =
    currentPluginConfig && typeof currentPluginConfig === "object" && !Array.isArray(currentPluginConfig)
      ? { ...(currentPluginConfig as Record<string, unknown>) }
      : {};

  if (updates.consumerKey !== undefined) pluginConfig.consumerKey = updates.consumerKey;
  if (updates.mcpUrl !== undefined) pluginConfig.mcpUrl = updates.mcpUrl;
  if (updates.enabled !== undefined) entry.enabled = updates.enabled;

  entry.config = pluginConfig;
  entries.composio = entry;

  if (updates.ensureToolAllowed) {
    ensureToolAllowed(config, "composio");
  }

  writeOpenClawConfig(config);
  return config;
}

export function ensureToolAllowed(config: Record<string, unknown>, toolName: string): void {
  const tools = ensureObject(config, "tools");
  if (!Array.isArray(tools.alsoAllow)) {
    tools.alsoAllow = [];
  }

  const alsoAllow = tools.alsoAllow as string[];
  if (!alsoAllow.includes(toolName)) {
    alsoAllow.push(toolName);
  }
}

function ensureObject(parent: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = parent[key];
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  const next: Record<string, unknown> = {};
  parent[key] = next;
  return next;
}
