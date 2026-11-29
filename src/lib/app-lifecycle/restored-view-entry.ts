import type { MaestroQueryTab } from "./query-view-ownership";
import type { ShareableUiState } from "../../canvas/utils/query-controller";

/** An admission check for an arriving share URL or its startup retry. Never use this for
 * normal tab navigation or as a second, competing provider-discovery actor. */
export type RestoredViewEntryInput = Readonly<{
  tab: MaestroQueryTab;
  authRestored: boolean;
  accessRestoring: boolean;
  personalSessionPresent: boolean;
  personalInitializing: boolean;
  personalReady: boolean;
  personalPolicyStage: "unavailable" | "seeding" | "verifying" | "ready" | "failed";
  queryReady: boolean;
  queryFailed: boolean;
  cancelled: boolean;
  selectedAnalysisUri: string;
  analysisBuiltIn: boolean;
  analysisEligible: boolean;
}>;
export type RestoredViewWaitMode = "wait" | "connect" | "blocked";
export type RestoredViewEntryDecision = Readonly<
  { status: "admit"; reason: "" } | { status: "browse"; mode: RestoredViewWaitMode; reason: string }
>;

export function decideRestoredViewStartup(input: RestoredViewEntryInput): RestoredViewEntryDecision {
  if (input.tab === "browse") return { status: "admit", reason: "" };
  const personal = input.tab === "view" || (input.tab === "analyze" &&
    Boolean(input.selectedAnalysisUri) && !input.analysisBuiltIn);
  if (input.cancelled)
    return { status: "browse", mode: "blocked", reason: "Execution is cancelled." };
  if (personal && (!input.authRestored || input.accessRestoring || (!input.personalSessionPresent && input.personalInitializing)))
    return { status: "browse", mode: "wait", reason: "Personal login restoration or connection is pending." };
  if (personal && !input.personalSessionPresent)
    return { status: "browse", mode: "connect", reason: "This saved destination requires a personal login, but no authenticated session was restored." };
  if (personal && !input.personalReady) {
    if (input.personalInitializing)
      return { status: "browse", mode: "wait", reason: "Personal policies and provider readiness are still initializing." };
    return { status: "browse", mode: "blocked", reason: input.personalPolicyStage === "failed"
      ? "Personal initialization failed." : "Personal initialization is not running." };
  }
  if (input.queryFailed)
    return { status: "browse", mode: "blocked", reason: "The graph server or query failed to initialize." };
  if (!input.queryReady)
    return { status: "browse", mode: "wait", reason: "The graph server and query are not ready." };
  return { status: "admit", reason: "" };
}

export function decideRestoredViewEntry(input: RestoredViewEntryInput): RestoredViewEntryDecision {
  const startup = decideRestoredViewStartup(input);
  if (startup.status !== "admit") return startup;
  if (input.tab === "analyze" && input.selectedAnalysisUri &&
      !input.analysisBuiltIn && !input.analysisEligible)
    return { status: "browse", mode: "wait", reason: "The selected Analysis does not yet have applicable, approved provider evidence for this query." };
  return { status: "admit", reason: "" };
}

/** Preserve all FCT and ordinary Browse UI parameters while clearing the
 * inactive ribbon state. The wait actor separately retains the saved intent. */
export function browseFallbackUiState(restored: ShareableUiState | null): ShareableUiState {
  return { ...restored, workspaceTab: "browse", viewPanel: "trail", viewProvider: null,
    selectedViewUri: "", selectedAnalysisUri: "", analyzeHistogram: false,
    centralTab: "results", querySourceFormat: "xml" };
}
