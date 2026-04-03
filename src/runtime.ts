import type { LoggerLike, RuntimeStatus, Tool, ComposioRuntime } from "./types.js";
import { getSharedMcpClient } from "./client.js";
import { getCachedCatalog, refreshCatalog } from "./tools.js";

export function createComposioRuntime(
  mcpUrl: string,
  consumerKey: string,
  logger: LoggerLike,
): ComposioRuntime {
  async function ensureConnected(): Promise<void> {
    const client = await getSharedMcpClient(mcpUrl, consumerKey, logger);
    if (!client) {
      throw new Error("Composio MCP client failed to connect.");
    }
  }

  async function listTools(opts?: { forceRefresh?: boolean }): Promise<Tool[]> {
    const catalog = opts?.forceRefresh
      ? await refreshCatalog(mcpUrl, consumerKey, logger)
      : await getCachedCatalog(mcpUrl, consumerKey, logger);

    if (catalog.error) {
      throw new Error(catalog.error);
    }

    return catalog.tools;
  }

  async function refreshTools(): Promise<Tool[]> {
    const catalog = await refreshCatalog(mcpUrl, consumerKey, logger);
    if (catalog.error) {
      throw new Error(catalog.error);
    }
    return catalog.tools;
  }

  async function callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    const client = await getSharedMcpClient(mcpUrl, consumerKey, logger);
    if (!client) {
      throw new Error("Composio MCP client failed to connect.");
    }

    return client.callTool({ name, arguments: args });
  }

  function getStatus(): RuntimeStatus {
    const catalog = getCachedCatalog(mcpUrl, consumerKey, logger, { allowRefresh: false });
    return {
      connected: false,
      toolCount: catalog.tools.length,
      source: catalog.source,
      fetchedAt: catalog.fetchedAt,
      lastError: catalog.error,
    };
  }

  return {
    ensureConnected,
    listTools,
    refreshTools,
    callTool,
    getStatus,
  };
}
