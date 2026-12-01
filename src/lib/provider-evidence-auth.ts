/** Select the existing scoped personal transport without extending its credential boundary. */
import {parseFctExecutionAddress} from "./fct-execution-address";
import {graphForPrefix, personalWriteEndpoint, type PersonalAuthSession} from "./personal-auth";
export function providerEvidenceSession(addr:string, session:PersonalAuthSession|null):PersonalAuthSession|null {
  const address=parseFctExecutionAddress(addr);
  if(!address)throw new Error("Invalid provider execution address.");
  const protectedAddress=/\/sparql-auth\/?$/i.test(new URL(address.endpoint).pathname);
  if(session?.authType==="sparql-auth"){
    const base=graphForPrefix(session.graphPrefix), endpoint=personalWriteEndpoint(session);
    if((address.endpoint===session.graphStore||address.endpoint===endpoint)&&
      (address.graph===base||address.graph.startsWith(`${base}/`)||address.graph.startsWith(`${base}#`)))return session;
  }
  // Never send an anonymous request to a protected endpoint or send this
  // account's Digest material to an unrelated graph/endpoint.
  if(protectedAddress)throw new Error("Provider evidence HTTP 401: no restored personal session for the selected graph server and graph.");
  return null;
}
