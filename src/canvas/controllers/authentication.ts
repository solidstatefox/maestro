"use client";
import { useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { restoreDigestSession, disconnectDigestSession, ensureDigestSession, subscribeDigestSessionChanges, requestDigestPersistence, withSessionInitializationLock, readSessionHydration, commitSessionSnapshot, restoredDigestSession } from "@/lib/client-digest-session";
import { type PersonalInitialization, type PersonalInitializationController } from "@/lib/app-lifecycle/personal-initialization-machine";
import { refreshAuthBootstrap, hydrateAuthBootstrap, markAuthBootstrapVerified } from "@/lib/client-auth-bootstrap";
import { loadMaestroKinds, resetMaestroKinds, restoreSessionKinds, currentSessionKinds } from "@/lib/client-kinds";
import { listPersonalGraphServers, asEndpointOption, PERSONAL_SERVERS_CHANGED } from "@/lib/client-personal-graph-servers";
import { rememberPersonalGraphServers } from "@/lib/graph-server-startup";
import type { EndpointOption } from "@/canvas/top/appbar";
import type { FormEvent } from "react";
import { graphForPrefix, personalWriteEndpoint, type AuthType, type PersonalAuthSession } from "@/lib/personal-auth";
import { hydrateSparqlBuilderCatalogue, restoreSparqlBuilderCatalogue } from "@/lib/client-sparql-builder-catalogue";
import { provisionGraphSeedSinks } from "@/lib/ods-briefcase-client";
import { loginConnectionMessage } from "@/lib/login-connection-error";
import { hydratePersonalHttpOutcome } from "@/lib/personal-session-hint";
import { browserLog, logMaestroOperationalWarning } from "@/lib/maestro-client-logging";

async function digestRows(rows:readonly unknown[]):Promise<string>{
  if(!globalThis.crypto?.subtle)throw new Error("Web Crypto is required to verify cached policy projections.");
  const bytes=await globalThis.crypto.subtle.digest("SHA-256",new TextEncoder().encode(rows.map(row=>JSON.stringify(row)).sort().join("\\n")));
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
}

/** Existing login dialog and XState user-session interfaces. */
export function useAuthenticationState() {
  const [authSession, setAuthSession] = useState<PersonalAuthSession | null>(null);
  const [personalPoliciesReady, setPersonalPoliciesReady] = useState(false);
  const [personalPoliciesCached, setPersonalPoliciesCached] = useState(false);
  const [personalPoliciesSeedError, setPersonalPoliciesSeedError] = useState("");
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [authRestoreIssue, setAuthRestoreIssue] = useState(false);
  const [authRestoreComplete, setAuthRestoreComplete] = useState(false);
  const [loginTab, setLoginTab] = useState<AuthType>("sparql-auth");
  const [loginGraphStore, setLoginGraphStore] = useState("http://demo.openlinksw.com/sparql");
  const [loginGraphPrefix, setLoginGraphPrefix] = useState("http://demo.openlinksw.com/ods/home/acme");
  const [loginUsername, setLoginUsername] = useState("acme");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginShowPassword, setLoginShowPassword] = useState(false);
  const [loginOauthToken, setLoginOauthToken] = useState("");
  const [loginOauthProfileUrl, setLoginOauthProfileUrl] = useState("");
  const [loginOauthUserName, setLoginOauthUserName] = useState("");
  const [loginWebIdUri, setLoginWebIdUri] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isFetchingAvatar, setIsFetchingAvatar] = useState(false);
  const [fetchedAvatarUrl, setFetchedAvatarUrl] = useState<string | null>(null);

  return {
    authSession,
    setAuthSession,
    personalPoliciesReady,
    setPersonalPoliciesReady,
    personalPoliciesCached,
    setPersonalPoliciesCached,
    personalPoliciesSeedError,
    setPersonalPoliciesSeedError,
    loginDialogOpen,
    setLoginDialogOpen,
    authRestoreIssue,
    setAuthRestoreIssue,
    authRestoreComplete,
    setAuthRestoreComplete,
    loginTab,
    setLoginTab,
    loginGraphStore,
    setLoginGraphStore,
    loginGraphPrefix,
    setLoginGraphPrefix,
    loginUsername,
    setLoginUsername,
    loginPassword,
    setLoginPassword,
    loginShowPassword,
    setLoginShowPassword,
    loginOauthToken,
    setLoginOauthToken,
    loginOauthProfileUrl,
    setLoginOauthProfileUrl,
    loginOauthUserName,
    setLoginOauthUserName,
    loginWebIdUri,
    setLoginWebIdUri,
    loginError,
    setLoginError,
    isFetchingAvatar,
    setIsFetchingAvatar,
    fetchedAvatarUrl,
    setFetchedAvatarUrl,
  };
}


type AuthenticationActionDependencies = AuthenticationLifecycleDependencies & Pick<ReturnType<typeof useAuthenticationState>,
  "loginTab" | "loginGraphStore" | "loginGraphPrefix" | "loginUsername" | "loginPassword"
> & {onConnectHttpStatus:(status:number)=>void;onConnectChallengeSent:()=>void;personalInitialization:PersonalInitializationController};
export function createAuthenticationActions(deps: AuthenticationActionDependencies) {
  return {
    handleFetchProfile: async (): Promise<void> => {},
    handleTestConnection: async (): Promise<void> => {},
    handleLoginSubmit: async (event: FormEvent<HTMLFormElement>): Promise<void> => {
      event.preventDefault();
      requestDigestPersistence();
      deps.setLoginError("");
      await deps.personalInitialization.run(`connect|${deps.loginGraphStore}|${deps.loginGraphPrefix}|${deps.loginUsername}`, async attempt => {
        try {
          if(deps.loginTab!=="sparql-auth")throw new Error("Only SPARQL Digest is supported.");
          const restored=await withSessionInitializationLock(attempt.signal,async()=>{
            await ensureDigestSession({username:deps.loginUsername,graphStore:deps.loginGraphStore,
              graphPrefix:deps.loginGraphPrefix,password:deps.loginPassword},attempt.signal,status=>{
                if(!attempt.signal.aborted)deps.onConnectHttpStatus(status);
              },()=>{
                if(!attempt.signal.aborted)deps.onConnectChallengeSent();
              });
            if(attempt.signal.aborted)return false;
            deps.setLoginPassword("");
            return initializeUserSession(deps,attempt,true);
          });
          if(attempt.signal.aborted)return false;
          if(!restored && !restoredDigestSession())throw new Error("The saved personal user session could not be restored.");
          return restored;
        }catch(error){
          if(!attempt.signal.aborted){
            deps.setAuthRestoreComplete(true);
            const message=await loginConnectionMessage(error,attempt.signal);
            if(!attempt.signal.aborted)deps.setLoginError(message);
            // Preserve a terminal actor failure rather than returning to idle.
            if(!attempt.signal.aborted)throw new Error(message);
          }
          return false;
        }
      }, "connect");
    },
    handleRetryPersonalInitialization: async (): Promise<void> => {
      // A retry never disconnects the healthy Digest carrier, invalidates
      // nonce state, or clears the authoritative authenticated session.
      const session=restoredDigestSession();
      const key=session ? `${session.graphStore}|${session.graphPrefix}|${session.username??""}` : "restore";
      await deps.personalInitialization.run(`retry|${key}`,async attempt=>{
        deps.setPersonalPoliciesReady(false);
        deps.setPersonalPoliciesSeedError("");
        return restoreUserSession(deps,attempt,true);
      });
    },
  };
}

type AuthenticationLifecycleDependencies = Pick<ReturnType<typeof useAuthenticationState>,
  "authSession" | "setAuthSession" | "setAuthRestoreIssue" | "setLoginGraphStore" | "setLoginGraphPrefix" |
  "setLoginTab" | "setLoginUsername" | "setLoginPassword" | "setLoginOauthToken" | "setLoginOauthProfileUrl" |
  "setLoginOauthUserName" | "setLoginWebIdUri" | "setFetchedAvatarUrl" | "setAuthRestoreComplete" |
  "setPersonalPoliciesReady" | "setPersonalPoliciesCached" | "setPersonalPoliciesSeedError" | "setLoginDialogOpen" | "setLoginError"
> & {setPersonalSparqlEndpoint:Dispatch<SetStateAction<string>>;setManagedEndpoints:Dispatch<SetStateAction<EndpointOption[]>>};

/** One restoration path for URL load and Connect. Existing XState observes the session. */
export async function restoreUserSession(deps:AuthenticationLifecycleDependencies,attempt:PersonalInitialization,forceSeedRefresh=false):Promise<boolean> {
  try{return await withSessionInitializationLock(attempt.signal,()=>initializeUserSession(deps,attempt,false,forceSeedRefresh));}catch(error){
    if(!attempt.signal.aborted){deps.setAuthRestoreComplete(true);deps.setPersonalPoliciesSeedError(error instanceof Error?error.message:"Personal store initialization failed.");}
    throw error;
  }
}
async function initializeUserSession(deps:AuthenticationLifecycleDependencies,attempt:PersonalInitialization,closeLoginDialog=false,forceSeedRefresh=false):Promise<boolean> {
  const session=await restoreDigestSession(attempt.signal);
  if(attempt.signal.aborted)return false;
  if(!session){deps.setPersonalPoliciesCached?.(false);deps.setAuthRestoreComplete(true);return false;}
  resetMaestroKinds();
  deps.setPersonalPoliciesReady(false);
  deps.setPersonalPoliciesCached?.(false);
  deps.setPersonalPoliciesSeedError("");
  deps.setAuthSession(session);
  deps.setLoginGraphStore(session.graphStore);
  deps.setLoginGraphPrefix(session.graphPrefix);
  deps.setLoginUsername(session.username??"");
  deps.setPersonalSparqlEndpoint(session.graphStore);
  deps.setAuthRestoreComplete(true);
  const requestId=globalThis.crypto?.randomUUID?.()??("session-"+Date.now());
  const lifecycleStarted=Date.now();
  try{
    browserLog.info("session.restore.started",{requestId});
    const saved=await readSessionHydration(session);
    if(attempt.signal.aborted)return false;
    if(saved.httpOutcome)hydratePersonalHttpOutcome(session,saved.httpOutcome);
    // Apply the last accepted snapshot immediately. It is scoped to this
    // restored Digest identity and remains provisional until the seed and
    // independently sourced lists have been checked against the server.
    let cachedAvailable=false;
    let cacheHydrationFailed=false;
    if(saved.snapshot?.listDigests){
      const cachedDigests={
        bindings:await digestRows(saved.snapshot.bindings),
        kinds:await digestRows(saved.snapshot.kinds),
        servers:await digestRows(saved.snapshot.servers),
      };
      cacheHydrationFailed=cachedDigests.bindings!==saved.snapshot.listDigests.bindings ||
        cachedDigests.kinds!==saved.snapshot.listDigests.kinds || cachedDigests.servers!==saved.snapshot.listDigests.servers;
      if(cacheHydrationFailed)browserLog.warn("session.cache-integrity.failed",{requestId,errorName:"SnapshotDigestMismatch"});
    }
    if(saved.snapshot&&!cacheHydrationFailed){
      try{
        hydrateAuthBootstrap(session,saved.snapshot.bindings,saved.snapshot.buttons,false);
        const base=graphForPrefix(session.graphPrefix);
        restoreSessionKinds(`${base}@${personalWriteEndpoint(session)}`,base,saved.snapshot.kinds,false);
        const projected=saved.snapshot.servers.map(asEndpointOption);
        deps.setManagedEndpoints(projected);
        rememberPersonalGraphServers(session.graphStore,session.username??"",projected);
        cachedAvailable=true;
      }catch(error){
        cacheHydrationFailed=true;
        resetMaestroKinds();
        browserLog.warn("session.cache-hydration.failed",{requestId,errorName:error instanceof Error?error.name:"UnknownError"});
      }
    }
    try{
      if(typeof restoreSparqlBuilderCatalogue==="function"){
        const cachedCatalogue=await restoreSparqlBuilderCatalogue(attempt.signal);
        if(cachedCatalogue)cachedAvailable=true;
      }
    }catch(error){
      if(attempt.signal.aborted)return false;
      // A cache miss may fall through to the authoritative source. The
      // refresh below remains responsible for reporting a genuine failure.
      if(!(error instanceof Error))throw error;
    }
    deps.setPersonalPoliciesCached?.(cachedAvailable);
    if(closeLoginDialog)deps.setLoginDialogOpen(false);
    browserLog.info("session.restore.local-ready",{requestId,elapsedMs:Date.now()-lifecycleStarted,cachedAvailable});
    browserLog.info("session.reconcile.started",{requestId,elapsedMs:Date.now()-lifecycleStarted});
    // Reconcile independent authenticated projections and RDF Sink provisioning
    // concurrently. Catalogue hydration depends on the builder RDF being present,
    // so it runs only after this parallel group has completed.
    const [seedState,completeBindings,refreshedKinds,entries]=await Promise.all([
      provisionGraphSeedSinks(session,attempt.signal,{force:forceSeedRefresh,previousGraphRevisions:saved.snapshot?.seedGraphRevisions??{}}).catch(error=>{
        // RDF Sink provisioning is entirely optional for loading. Any failure,
        // including a provisioning request interrupted by cancellation, must
        // not make the independent session reconciliation wait fail.
        logMaestroOperationalWarning("session.graph-seed.provisioning.failed",{
          requestId,errorName:error instanceof Error?error.name:"UnknownError",
        });
        return {
          changedGraphs:[],
          manifestEtag:saved.snapshot?.seedManifestEtag??"",
          graphRevisions:saved.snapshot?.seedGraphRevisions??{},
        };
      }),
      refreshAuthBootstrap(session,attempt.signal,{apply:false}).catch(error=>{throw new Error("Bootstrap: "+(error instanceof Error?error.message:String(error)));}),
      loadMaestroKinds(attempt.signal,"personal-initialization",{apply:false}).catch(error=>{throw new Error("Kinds: "+(error instanceof Error?error.message:String(error)));}),
      listPersonalGraphServers(attempt.signal,"personal-initialization").catch(error=>{throw new Error("Personal graph directory: "+(error instanceof Error?error.message:String(error)));}),
    ]);
    if(seedState.changedGraphs.length)browserLog.info("session.graph-seed.synchronized",{requestId,changedGraphs:seedState.changedGraphs});
    if(attempt.signal.aborted)return false;
    await hydrateSparqlBuilderCatalogue(attempt.signal)
      .catch(error=>{throw new Error("SPARQL builder catalogue: "+(error instanceof Error?error.message:String(error)));});
    if(attempt.signal.aborted)return false;
    const kinds=Array.isArray(refreshedKinds)?refreshedKinds:currentSessionKinds();
    const priorDigests=cacheHydrationFailed?undefined:saved.snapshot?.listDigests;
    const currentListDigests={
      bindings:await digestRows(completeBindings),
      kinds:await digestRows(kinds),
      servers:await digestRows(entries),
    };
    // Compare independently; absent legacy digests are a forced snapshot upgrade.
    const bindingsChanged=!priorDigests || priorDigests.bindings!==currentListDigests.bindings;
    const kindsChanged=!priorDigests || priorDigests.kinds!==currentListDigests.kinds;
    const serversChanged=!priorDigests || priorDigests.servers!==currentListDigests.servers;
    const changedLists=bindingsChanged||kindsChanged||serversChanged;
    const priorGraphRevisions=saved.snapshot?.seedGraphRevisions??{};
    const graphRevisionsChanged=Object.keys(seedState.graphRevisions).some(key=>priorGraphRevisions[key]!==seedState.graphRevisions[key])||
      Object.keys(priorGraphRevisions).some(key=>!(key in seedState.graphRevisions));
    const seedStateChanged=saved.snapshot?.seedManifestEtag!==seedState.manifestEtag||graphRevisionsChanged;
    // Even fresh policy projections remain provisional until all sources
    // reconcile and the verified snapshot has been persisted.
    hydrateAuthBootstrap(session,completeBindings,cacheHydrationFailed?undefined:saved.snapshot?.buttons,false);
    if(serversChanged){
      const projected=entries.map(asEndpointOption);
      deps.setManagedEndpoints(projected);
      rememberPersonalGraphServers(session.graphStore,session.username??"",projected);
    }
    if(changedLists||seedStateChanged){
      await commitSessionSnapshot(session,{
        bindings:completeBindings,kinds,servers:entries,completedAt:Date.now(),
        seedManifestEtag:seedState.manifestEtag,seedGraphRevisions:seedState.graphRevisions,
      },attempt.signal,{replaceSeedGraphRevisions:true});
    }
    if(attempt.signal.aborted)return false;
    restoreSessionKinds(`${graphForPrefix(session.graphPrefix)}@${personalWriteEndpoint(session)}`,graphForPrefix(session.graphPrefix),kinds,true);
    markAuthBootstrapVerified(session);
    deps.setPersonalPoliciesReady(true);
    browserLog.info("session.reconcile.ready",{requestId,elapsedMs:Date.now()-lifecycleStarted,changedLists,seedStateChanged});
  }catch(error){
    if(attempt.signal.aborted)return false;
    browserLog.error("session.reconcile.failed",{requestId,elapsedMs:Date.now()-lifecycleStarted,errorName:error instanceof Error?error.name:"UnknownError"});
    deps.setPersonalPoliciesSeedError(error instanceof Error?error.message:"Personal store initialization failed.");
    deps.setPersonalPoliciesReady(false);
    throw error;
  }
  return !attempt.signal.aborted;
}
export function useAuthenticationSessionLifecycle(deps:AuthenticationLifecycleDependencies,controller:PersonalInitializationController):void {
  useEffect(()=>{
    let mounted=true;
    controller.start();
    const synchronize=(kind:"changed"|"snapshot")=>{
      if(!mounted)return;
      const current=restoredDigestSession();
      if(kind==="snapshot" && current){
        void readSessionHydration(current).then(saved=>{
          if(!mounted || restoredDigestSession()!==current || !saved.snapshot)return;
          const base=graphForPrefix(current.graphPrefix);
          hydrateAuthBootstrap(current,saved.snapshot.bindings,saved.snapshot.buttons);
          restoreSessionKinds(`${base}@${personalWriteEndpoint(current)}`,base,saved.snapshot.kinds);
          const projected=saved.snapshot.servers.map(asEndpointOption);
          deps.setManagedEndpoints(projected);
          rememberPersonalGraphServers(current.graphStore,current.username??"",projected);
          window.dispatchEvent(new Event(PERSONAL_SERVERS_CHANGED));
        }).catch(()=>{/* A concurrent Disconnect owns the session reset. */});
        return;
      }
      // A changed notification comes from another tab, not Retry. Only a
      // genuine session change may withdraw the old Digest carrier here.
      const scope=current ? `${current.graphStore}|${current.graphPrefix}|${current.username??""}` : "restore";
      void controller.run(`changed|${scope}`,async attempt=>{
        disconnectDigestSession();resetMaestroKinds();
        if(attempt.signal.aborted)return false;
        deps.setAuthSession(null);
        deps.setPersonalPoliciesReady(false);deps.setPersonalPoliciesCached?.(false);deps.setPersonalPoliciesSeedError("");
        deps.setManagedEndpoints([]);deps.setPersonalSparqlEndpoint("");
        const restored=await restoreUserSession(deps,attempt);
        if(restored && !attempt.signal.aborted)deps.setLoginDialogOpen(false);
        return restored;
      });
    };
    const unsubscribe=subscribeDigestSessionChanges(synchronize);
    void controller.run("restore",attempt=>restoreUserSession(deps,attempt));
    return()=>{
      mounted=false;unsubscribe();controller.stop();
      // Strict Mode remount is not logout. The Digest carrier must survive.
    };
  },[controller]);
}
