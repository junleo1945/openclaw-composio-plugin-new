export interface ComposioConfig {
  enabled: boolean;
  consumerKey: string;
  mcpUrl: string;
}

export type LoggerLike = {
  debug?: (message: string) => void;
  info?: (message: string) => void;
  warn?: (message: string) => void;
  error: (message: string) => void;
};

export type Tool = {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
};

export type McpClientLike = {
  listTools: () => Promise<{ tools?: Tool[] }>;
  callTool: (req: { name: string; arguments: Record<string, unknown> }) => Promise<unknown>;
};

export type ToolCatalog = {
  tools: Tool[];
  source: "memory" | "disk" | "remote" | "none";
  fetchedAt?: number;
  error?: string;
};

export type RuntimeStatus = {
  connected: boolean;
  toolCount: number;
  source?: "memory" | "disk" | "remote" | "none";
  fetchedAt?: number;
  lastError?: string;
};

export type ComposioRuntime = {
  ensureConnected(): Promise<void>;
  listTools(opts?: { forceRefresh?: boolean }): Promise<Tool[]>;
  refreshTools(): Promise<Tool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
  getStatus(): RuntimeStatus;
};
