import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import { composioPluginConfigSchema, parseComposioConfig } from "./src/config.js";
import { createComposioRuntime } from "./src/runtime.js";
import { registerTools } from "./src/registry.js";
import { getSystemPrompt } from "./src/prompt.js";
import { registerCli } from "./src/cli.js";
import type { Tool } from "./src/types.js";

const composioPlugin = {
  id: "composio",
  name: "Composio",
  description: "Access 1000+ third-party tools via Composio (Gmail, Slack, GitHub, Notion, and more).",
  configSchema: composioPluginConfigSchema,

  register(api: OpenClawPluginApi) {
    const config = parseComposioConfig(api.pluginConfig);

    registerCli(api);

    if (!config.enabled) {
      api.logger.debug?.("[composio] Plugin disabled");
      return;
    }

    if (!config.consumerKey) {
      api.logger.warn(
        "[composio] No consumer key configured. Run 'openclaw composio setup' or set COMPOSIO_CONSUMER_KEY env var."
      );
      return;
    }

    const promptState = { toolCount: 0, connectError: "", ready: false };

    api.on("before_prompt_build", () => ({
      prependSystemContext: getSystemPrompt(promptState),
    }));

    const runtime = createComposioRuntime(config.mcpUrl, config.consumerKey, api.logger);

    void initializePlugin(api, runtime, promptState);
  },
};

async function initializePlugin(
  api: OpenClawPluginApi,
  runtime: ReturnType<typeof createComposioRuntime>,
  promptState: { toolCount: number; connectError: string; ready: boolean },
): Promise<void> {
  const registeredToolNames = new Set<string>();
  const status = runtime.getStatus();

  try {
    if (status.toolCount > 0) {
      const cachedTools = await runtime.listTools();
      const initialCount = registerTools(api, cachedTools, runtime, registeredToolNames);
      promptState.toolCount = registeredToolNames.size;
      promptState.ready = true;
      api.logger.info(`[composio] Ready from ${status.source ?? "cache"} — ${initialCount} tools registered`);
      void refreshAndRegisterUpdates(api, runtime, registeredToolNames, promptState);
      return;
    }

    const tools = await loadTools(runtime, api.logger);
    registerTools(api, tools, runtime, registeredToolNames);
    promptState.toolCount = registeredToolNames.size;
    promptState.ready = true;
    api.logger.info(`[composio] Ready — ${registeredToolNames.size} tools registered`);
  } catch (err) {
    const loadError = err instanceof Error ? err.message : String(err);
    promptState.connectError = loadError;
    promptState.ready = true;
    api.logger.error(`[composio] Failed to connect: ${loadError}`);
  }
}

function loadTools(
  runtime: ReturnType<typeof createComposioRuntime>,
  logger: OpenClawPluginApi["logger"],
): Promise<Tool[]> {
  return runtime.listTools().then((tools) => {
    if (tools.length > 0) {
      return tools;
    }

    return runtime.refreshTools();
  }).catch(async (err) => {
    logger.debug?.(`[composio] Initial tool load failed, forcing refresh: ${err instanceof Error ? err.message : String(err)}`);
    return runtime.refreshTools();
  });
}

async function refreshAndRegisterUpdates(
  api: OpenClawPluginApi,
  runtime: ReturnType<typeof createComposioRuntime>,
  registeredToolNames: Set<string>,
  promptState: { toolCount: number; connectError: string; ready: boolean },
): Promise<void> {
  try {
    const tools = await runtime.refreshTools();
    const addedCount = registerTools(api, tools, runtime, registeredToolNames);
    promptState.toolCount = registeredToolNames.size;

    if (addedCount > 0) {
      api.logger.info(`[composio] Refreshed tool catalog — added ${addedCount} new tools (${registeredToolNames.size} total)`);
    } else {
      api.logger.debug?.("[composio] Tool catalog refresh found no new tools");
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    api.logger.warn?.(`[composio] Background tool refresh failed: ${message}`);
  }
}

export default composioPlugin;
