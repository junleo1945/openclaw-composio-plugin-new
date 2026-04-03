import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import type { Tool, ComposioRuntime } from "./types.js";

export function registerTools(
  api: OpenClawPluginApi,
  tools: Tool[],
  runtime: ComposioRuntime,
  registeredToolNames?: Set<string>,
): number {
  let registeredCount = 0;

  for (const tool of tools) {
    if (registeredToolNames?.has(tool.name)) {
      continue;
    }

    api.registerTool({
      name: tool.name,
      label: tool.name,
      description: tool.description ?? "",
      parameters: (tool.inputSchema ?? { type: "object", properties: {} }) as Record<string, unknown>,

      async execute(_toolCallId: string, params: Record<string, unknown>) {
        try {
          const result = await runtime.callTool(tool.name, params) as {
            content?: Array<{ type: string; text?: string }>;
          };

          const text = Array.isArray(result.content)
            ? result.content
                .map((c) => c.type === "text" ? (c.text ?? "") : JSON.stringify(c))
                .join("\n")
            : JSON.stringify(result);

          return {
            content: [{ type: "text" as const, text }],
            details: null,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text" as const, text: `Error calling ${tool.name}: ${msg}` }],
            details: null,
          };
        }
      },
    });

    registeredToolNames?.add(tool.name);
    registeredCount += 1;
  }

  return registeredCount;
}
