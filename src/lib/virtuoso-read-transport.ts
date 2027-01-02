/** Server-only Undici dispatcher policy for read requests.
 * The shared SPARQL endpoint transaction owner supplies the fetch function;
 * this module only configures Undici's read-delivery deadlines.
 */
import { Agent } from "undici";
import { tlsExceptionConnector } from "./tls-exception-server";

export function withoutReadDeliveryDeadline<T extends object>(options: T): T & { headersTimeout: 0; bodyTimeout: 0 } {
  return { ...options, headersTimeout: 0, bodyTimeout: 0 };
}
class VirtuosoReadAgent extends Agent {
  override dispatch(...[options, handler]: Parameters<Agent["dispatch"]>): ReturnType<Agent["dispatch"]> {
    return super.dispatch(withoutReadDeliveryDeadline(options), handler);
  }
}
const dispatcher = new VirtuosoReadAgent();
// Separate pool: a connection made under an exception is never reused for a request without one.
const tlsExceptionDispatcher = new VirtuosoReadAgent({ connect: tlsExceptionConnector() });

export function withTlsExceptionDispatcher(init: RequestInit): RequestInit & { dispatcher: Agent } {
  return { ...init, dispatcher: tlsExceptionDispatcher };
}

export function withVirtuosoReadDispatcher(init: RequestInit): RequestInit & { dispatcher: Agent } {
  return { ...init, dispatcher };
}
