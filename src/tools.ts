import { readFileSync, writeFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { Tool, ToolCatalog, LoggerLike } from "./types.js";
import { toolsCache, cacheKey } from "./state.js";
import { getSharedMcpClient } from "./client.js";

const DISK_CACHE_TTL_MS = 300_000;

function diskCachePath(mcpUrl: string, consumerKey: string): string {
  const hash = createHash("sha256").update(`${mcpUrl}\0${consumerKey}`).digest("hex").slice(0, 16);
  return join(tmpdir(), `composio-tools-${hash}.json`);
}

function readDiskCache(filePath: string): ToolCatalog | null {
  try {
    const stat = statSync(filePath);
    if (Date.now() - stat.mtimeMs > DISK_CACHE_TTL_MS) return null;
    const parsed = JSON.parse(readFileSync(filePath, "utf-8")) as Tool[] | ToolCatalog;
    if (Array.isArray(parsed)) {
      return { tools: parsed, source: "disk", fetchedAt: stat.mtimeMs };
    }
    return {
      tools: Array.isArray(parsed.tools) ? parsed.tools : [],
      source: "disk",
      fetchedAt: typeof parsed.fetchedAt === "number" ? parsed.fetchedAt : stat.mtimeMs,
      error: parsed.error,
    };
  } catch {
    return null;
  }
}

function writeDiskCache(filePath: string, catalog: ToolCatalog): void {
  try { writeFileSync(filePath, JSON.stringify(catalog)); } catch {}
}

async function fetchTools(mcpUrl: string, consumerKey: string, logger: LoggerLike): Promise<Tool[]> {
  const client = await getSharedMcpClient(mcpUrl, consumerKey, logger);
  if (!client) {
    throw new Error("Composio MCP client failed to connect.");
  }

  const result = await client.listTools();
  return (result.tools ?? []) as Tool[];
}

export function getCachedCatalog(
  mcpUrl: string,
  consumerKey: string,
  logger: LoggerLike,
  opts?: { allowRefresh?: boolean },
): ToolCatalog {
  const key = cacheKey(mcpUrl, consumerKey);

  const memCached = toolsCache.get(key);
  if (memCached) {
    logger.debug?.(`[composio] Using cached tool list (${memCached.tools.length} tools)`);
    return memCached;
  }

  const filePath = diskCachePath(mcpUrl, consumerKey);
  const diskCatalog = readDiskCache(filePath);
  if (diskCatalog) {
    const entry = { ...diskCatalog, source: "disk" as const };
    toolsCache.set(key, entry);
    logger.debug?.(`[composio] Using disk-cached tool list (${diskCatalog.tools.length} tools)`);
    return entry;
  }

  if (opts?.allowRefresh === false) {
    return { tools: [], source: "none" };
  }

  const placeholder = { tools: [] as Tool[], source: "none" as const };
  toolsCache.set(key, placeholder);
  return placeholder;
}

export async function refreshCatalog(
  mcpUrl: string,
  consumerKey: string,
  logger: LoggerLike,
): Promise<ToolCatalog> {
  const key = cacheKey(mcpUrl, consumerKey);
  const filePath = diskCachePath(mcpUrl, consumerKey);

  logger.debug?.(`[composio] Fetching tools from ${mcpUrl}`);
  try {
    const tools = await fetchTools(mcpUrl, consumerKey, logger);
    const entry = {
      tools,
      source: "remote" as const,
      fetchedAt: Date.now(),
    };
    toolsCache.set(key, entry);
    writeDiskCache(filePath, entry);
    return entry;
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    const fallback = getCachedCatalog(mcpUrl, consumerKey, logger, { allowRefresh: false });
    const entry = {
      ...fallback,
      error,
      source: fallback.source,
    };
    toolsCache.set(key, entry);
    return entry;
  }
}
