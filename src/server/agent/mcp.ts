import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
  SubscribeRequestSchema,
  UnsubscribeRequestSchema,
  McpError,
  ErrorCode,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import {
  descriptions,
  inputs,
  instructions,
  invoke,
  jsonSchema,
  commandInput,
  availableMethods,
  type Permissions,
} from "./headless";

const uri = "heirloom://projects";
function checkUri(candidate: string) {
  if (candidate !== uri)
    throw new McpError(ErrorCode.InvalidParams, "Recurso no disponible.");
}

export async function startMcp(permissions: Permissions) {
  // The protocol-level SDK accepts the same Effect JSON Schemas as the CLI.
  const server = new Server(
    { name: "heirloom-studio", version: "1.0.0" },
    {
      capabilities: { tools: {}, resources: { subscribe: true } },
      instructions: instructions(permissions),
    },
  );
  const tools: Tool[] = availableMethods(permissions).map((name) => ({
    name: "heirloom_" + name,
    description: descriptions[name],
    inputSchema: {
      ...jsonSchema(
        name === "command" ? commandInput(permissions) : inputs[name],
      ),
      type: "object",
    },
    annotations: {
      readOnlyHint: name !== "command",
      destructiveHint: name === "command" && !permissions.proposeOnly,
      idempotentHint: true,
      openWorldHint: name === "command" && permissions.allowExternal,
    },
  }));
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
  server.setRequestHandler(
    CallToolRequestSchema,
    async ({ params }, { signal }) => {
      const name = params.name.startsWith("heirloom_")
        ? params.name.slice("heirloom_".length)
        : "";
      const result = await invoke(
        name,
        params.arguments ?? {},
        permissions,
        signal,
      );
      return {
        isError: !result.ok,
        content: [{ type: "text", text: JSON.stringify(result) }],
        structuredContent: result,
      };
    },
  );
  const resource = {
    uri,
    name: "Proyectos y trabajos",
    mimeType: "application/json",
  };
  const snapshot = async () =>
    JSON.stringify(await invoke("projects", {}, permissions));
  server.setRequestHandler(ListResourcesRequestSchema, () => ({
    resources: [resource],
  }));
  server.setRequestHandler(ReadResourceRequestSchema, async ({ params }) => {
    checkUri(params.uri);
    return {
      contents: [{ uri, mimeType: resource.mimeType, text: await snapshot() }],
    };
  });
  let timer: NodeJS.Timeout | undefined;
  function unsubscribe() {
    clearInterval(timer);
    timer = undefined;
  }
  server.setRequestHandler(SubscribeRequestSchema, async ({ params }) => {
    checkUri(params.uri);
    if (!timer) {
      let previous = await snapshot();
      timer = setInterval(async () => {
        const next = await snapshot();
        if (next === previous) return;
        previous = next;
        await server.sendResourceUpdated({ uri }).catch(unsubscribe);
      }, 1000).unref();
    }
    return {};
  });
  server.setRequestHandler(UnsubscribeRequestSchema, ({ params }) => {
    checkUri(params.uri);
    unsubscribe();
    return {};
  });
  server.onclose = unsubscribe;
  await server.connect(new StdioServerTransport());
  process.stdin.once("end", () => void server.close());
}
