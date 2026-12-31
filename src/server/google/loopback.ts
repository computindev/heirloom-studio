import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";

// Installed clients use an ephemeral IPv4 loopback port. Google returns to
// its root. Only an opaque ticket goes back to the Studio browser origin,
// where the HttpOnly cookie and state are verified before redeeming the code.
export async function openLoopback(state: string, studio: string) {
  const ticket = randomBytes(32).toString("base64url");
  let code: string | null | undefined;
  let uri = "";
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    const query = new URLSearchParams(req.url?.slice(2));
    if (
      req.method !== "GET" ||
      !req.url?.startsWith("/?") ||
      "http://" + req.headers.host + "/" !== uri ||
      query.get("state") !== state ||
      code !== undefined ||
      (!query.get("code") && !query.has("error"))
    ) {
      res.writeHead(400).end();
      return;
    }
    code = query.has("error") ? null : query.get("code");
    const to = new URL(studio);
    to.searchParams.set("state", state);
    to.searchParams.set("ticket", ticket);
    res.writeHead(303, { Location: to.href, Connection: "close" }).end();
    server.close();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  server.unref();
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw Error();
  }
  uri = "http://127.0.0.1:" + addr.port + "/";
  return {
    uri,
    result: (provided: string | null) =>
      provided === ticket ? code : undefined,
    close: () => {
      code = undefined;
      server.close();
      server.closeAllConnections();
    },
  };
}
