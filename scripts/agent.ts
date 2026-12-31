import { parseArgs } from "node:util";
import type { Permissions } from "../src/server/agent/headless";

const usage =
  "pnpm --silent agent <mcp|capabilities|projects|sources|project|catalog|search|captions|director|wait|command> [--propose-only|--write] [--allow-external] [--labels] [--transcripts] [JSON]";
function fail(code: string, message: string) {
  process.stdout.write(
    JSON.stringify({ ok: false, error: { code, message } }) + "\n",
  );
  process.exitCode = 1;
}
async function main() {
  const { positionals, values } = parseArgs({
    options: {
      write: { type: "boolean" },
      "propose-only": { type: "boolean" },
      "allow-external": { type: "boolean" },
      labels: { type: "boolean" },
      transcripts: { type: "boolean" },
      help: { type: "boolean" },
    },
    allowPositionals: true,
  });
  const [method = "capabilities", arg] = positionals;
  const permissions: Permissions = Object.freeze({
    write: !!values.write,
    proposeOnly: !!values["propose-only"],
    allowExternal: !!values["allow-external"],
    labels: !!values.labels,
    transcripts: !!values.transcripts,
  });
  if (values.help) {
    process.stdout.write(
      JSON.stringify({
        usage,
        input: "Un objeto JSON por stdin o como último argumento.",
      }) + "\n",
    );
    return;
  }
  if (permissions.write && permissions.proposeOnly)
    return fail("invalid_permissions", "Elige --propose-only o --write.");
  if (permissions.allowExternal && !permissions.write)
    return fail("invalid_permissions", "--allow-external requiere --write.");
  if (positionals.length > 2 || (method === "mcp" && arg !== undefined))
    return fail("invalid_arguments", usage);
  process.env.DOTENV_CONFIG_QUIET = "true";
  if (method === "mcp") {
    const { startMcp } = await import("../src/server/agent/mcp");
    return startMcp(permissions);
  }
  let input = arg ?? "";
  if (arg === undefined && !process.stdin.isTTY) {
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
      input += chunk;
      if (input.length > 1_000_000)
        return fail("too_large", "Limita la orden a un millón de caracteres.");
    }
  }
  let args: unknown;
  try {
    args = input.trim() ? JSON.parse(input) : {};
  } catch {
    return fail("invalid_json", "Se requiere un objeto JSON válido.");
  }
  const { invoke } = await import("../src/server/agent/headless");
  const result = await invoke(
    method,
    method === "command" ? { command: args } : args,
    permissions,
  );
  process.stdout.write(JSON.stringify(result) + "\n");
  if (!result.ok) process.exitCode = 1;
}
try {
  await main();
} catch {
  fail("startup_error", "No se pudo abrir el estudio. " + usage);
}
