import * as tls from "node:tls";
import { checkGraphServerDestination } from "@/lib/graph-server-target";

export type GraphServerTlsStatus = {
  status: "valid" | "invalid" | "unreachable";
  code: string;
};

/** Performs a TLS-only certificate check; no HTTP request or application data is sent. */
export async function checkGraphServerTlsStatus(endpoint: string): Promise<GraphServerTlsStatus> {
  const url = new URL(endpoint);
  if (url.protocol !== "https:") throw new Error("Invalid graph server.");
  await checkGraphServerDestination(url.toString());
  const host = url.hostname.replace(/^\[|\]$/g, "");
  return new Promise(resolve => {
    const socket = tls.connect({
      host,
      port: Number(url.port || 443),
      servername: /^[\d.]+$|:/.test(host) ? undefined : host,
      rejectUnauthorized: false,
      timeout: 8000,
    });
    let settled = false;
    const done = (result: GraphServerTlsStatus) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.once("secureConnect", () => {
      const mismatch = tls.checkServerIdentity(host, socket.getPeerCertificate()) as NodeJS.ErrnoException | undefined;
      const code = mismatch?.code ?? (socket.authorized ? "" : String(socket.authorizationError));
      done(code ? {status:"invalid",code} : {status:"valid",code:""});
    });
    socket.once("timeout", () => done({status:"unreachable",code:"TIMEOUT"}));
    socket.once("error", error => done({status:"unreachable",code:(error as NodeJS.ErrnoException).code ?? ""}));
  });
}
