import * as tls from "node:tls";
import { checkGraphServerDestination } from "@/lib/graph-server-target";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reports how a graph server's certificate fares under normal verification. Sends no HTTP request. */
export async function GET(request: Request) {
  const reply = (status: "valid" | "invalid" | "unreachable", code = "") =>
    Response.json({ status, code }, { headers: { "Cache-Control": "no-store" } });
  let url: URL;
  try {
    url = new URL(new URL(request.url).searchParams.get("endpoint") ?? "");
    if (url.protocol !== "https:") return reply("unreachable");
    await checkGraphServerDestination(url.toString());
  } catch { return new Response("Invalid graph server.", { status: 400 }); }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return new Promise<Response>(resolve => {
    const socket = tls.connect({ host, port: Number(url.port || 443), servername: /^[\d.]+$|:/.test(host) ? undefined : host,
      rejectUnauthorized: false, timeout: 8000 });
    const done = (response: Response) => { socket.destroy(); resolve(response); };
    socket.once("secureConnect", () => {
      const mismatch = tls.checkServerIdentity(host, socket.getPeerCertificate()) as NodeJS.ErrnoException | undefined;
      // A wrong host name cannot be excepted, so report it first.
      const code = mismatch?.code ?? (socket.authorized ? "" : String(socket.authorizationError));
      done(code ? reply("invalid", code) : reply("valid"));
    });
    socket.once("timeout", () => done(reply("unreachable", "TIMEOUT")));
    socket.once("error", error => done(reply("unreachable", (error as NodeJS.ErrnoException).code ?? "")));
  });
}
