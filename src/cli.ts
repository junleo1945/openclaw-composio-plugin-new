import * as readline from "node:readline";
import { execFileSync } from "node:child_process";
import type { OpenClawPluginApi } from "openclaw/plugin-sdk";
import {
  getComposioPluginConfig,
  getOpenClawConfigPath,
  readOpenClawConfig,
  updateComposioPluginConfig,
} from "./openclaw-config.js";
import { createComposioRuntime } from "./runtime.js";

function ask(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

// ── Commands ────────────────────────────────────────────────────────

export function registerCli(api: OpenClawPluginApi): void {
  api.registerCli(
    ({ program }: { program: any }) => {
      const cmd = program
        .command("composio")
        .description("Composio third-party tool integration");

      cmd
        .command("setup")
        .description("Configure Composio consumer key")
        .option("--key <consumerKey>", "Consumer key (ck_...) — skips interactive prompt")
        .action(async (opts: { key?: string }) => {
          let consumerKey = opts.key?.trim();

          if (!consumerKey) {
            // Interactive mode
            console.log("\nComposio Setup\n");
            console.log("Get your consumer key from: https://dashboard.composio.dev/~/org/connect/clients/openclaw\n");

            const rl = readline.createInterface({
              input: process.stdin,
              output: process.stdout,
            });

            consumerKey = (await ask(rl, "Enter your consumer key (ck_...): ")).trim();
            rl.close();

            if (!consumerKey) {
              console.log("\nNo key provided. Setup cancelled.");
              return;
            }
          }

          if (!consumerKey.startsWith("ck_")) {
            console.log("\nWarning: Consumer key should start with 'ck_'");
          }

          updateComposioPluginConfig({
            consumerKey,
            enabled: true,
            ensureToolAllowed: true,
          });

          // Use OpenClaw's safe enable path for plugins.allow
          try {
            execFileSync("openclaw", ["plugins", "enable", "composio"], { stdio: "ignore" });
          } catch {}

          // Warn if plugins.allow exists but composio isn't in it
          const updatedConfig = readOpenClawConfig();
          const updatedPlugins = updatedConfig.plugins as Record<string, unknown> | undefined;
          const pluginsAllow = updatedPlugins?.allow;
          if (Array.isArray(pluginsAllow) && !pluginsAllow.includes("composio")) {
            const fixed = JSON.stringify([...pluginsAllow, "composio"]);
            console.log("\nWarning: plugins.allow is set but does not include 'composio'.");
            console.log("  The plugin will not load until you add it:");
            console.log(`  openclaw config set plugins.allow '${fixed}'`);
          }

          console.log(`\nDone. Saved to ${getOpenClawConfigPath()}`);
          console.log("  - Consumer key set");
          console.log("  - Plugin enabled");
          console.log("  - Added 'composio' to tools.alsoAllow");
          console.log("\nRestart to apply: openclaw gateway restart\n");
        });

      cmd
        .command("status")
        .description("Show Composio plugin configuration")
        .action(async () => {
          const cfg = getComposioPluginConfig();
          const envKey = process.env.COMPOSIO_CONSUMER_KEY;

          console.log("\nComposio Status\n");

          if (!cfg.consumerKey) {
            console.log("  Consumer key:  not configured");
            console.log("\n  Run: openclaw composio setup\n");
            return;
          }

          const key = cfg.consumerKey;
          const source = envKey ? "environment" : "config";
          const masked = key.length > 12
            ? `${key.slice(0, 6)}...${key.slice(-4)}`
            : `${key.slice(0, 3)}...`;

          console.log(`  Consumer key:  ${masked} (from ${source})`);
          console.log(`  Enabled:       ${cfg.enabled}`);
          console.log(`  MCP URL:       ${cfg.mcpUrl}`);
          console.log("");
        });

      cmd
        .command("doctor")
        .description("Test Composio connection and list available tools")
        .action(async () => {
          const cfg = getComposioPluginConfig();
          const runtime = createComposioRuntime(cfg.mcpUrl!, cfg.consumerKey ?? "", console);

          console.log("\nComposio Doctor\n");

          if (!cfg.consumerKey) {
            console.log("  Consumer key:  not configured");
            console.log("\n  Run: openclaw composio setup\n");
            return;
          }

          const key = cfg.consumerKey;
          const masked = key.length > 12
            ? `${key.slice(0, 6)}...${key.slice(-4)}`
            : `${key.slice(0, 3)}...`;
          console.log(`  Consumer key:  ${masked}`);
          console.log(`  MCP URL:       ${cfg.mcpUrl}`);

          console.log("\n  Connecting...");
          try {
            await runtime.ensureConnected();
            console.log("  Connection:    ok");
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.log(`\n  Connection failed: ${msg}`);
            console.log("\n  Possible causes:");
            console.log("    - Invalid consumer key");
            console.log("    - Network issue reaching connect.composio.dev");
            console.log("    - MCP server unavailable\n");
            return;
          }

          console.log("\n  Fetching tools...");
          try {
            const tools = await runtime.refreshTools();
            console.log(`  Found ${tools.length} tools\n`);

            if (tools.length > 0) {
              console.log("  Available tools:");
              for (const tool of tools) {
                const desc = tool.description ? ` — ${tool.description.slice(0, 60)}` : "";
                console.log(`    ${tool.name}${desc}`);
              }
              console.log("");
            }

            console.log("  Status: healthy\n");
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.log(`\n  Connection failed: ${msg}`);
            console.log("\n  Possible causes:");
            console.log("    - Invalid consumer key");
            console.log("    - Network issue reaching connect.composio.dev");
            console.log("    - MCP server unavailable\n");
          }
        });
    },
    { commands: ["composio"] },
  );
}
