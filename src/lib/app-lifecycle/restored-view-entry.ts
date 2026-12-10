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
    selectedViewUri: "", selectedViewLabel: "", selectedAnalysisUri: "", selectedAnalysisLabel: "", analyzeHistogram: false,
    centralTab: "results", querySourceFormat: "xml" };
}

/** URL labels are untrusted presentation text, never provider identities. */
export function savedRibbonLabel(value: unknown, uri: string | undefined): string {
  if (!uri || typeof value !== "string") return "";
  const label = value.trim();
  return label.length <= 2048 && label !== uri ? label : "";
}

/** Presentation only: prefer the label captured with the saved URI. Never
 * expose a raw provider IRI or launch discovery to obtain a dialog label. */
export function restoredViewDestinationPath(target: ShareableUiState | null, labelForUri: (uri: string) => string | undefined): string {
  if (!target) return "";
  const providerLabels: Record<string, string> = {
    policies: "Policies", formats: "Formats", "facet-widgets": "Facets", transcoders: "Transcoders",
    curators: "Curators", kinds: "Kinds", perspectives: "Perspectives", "analysis-providers": "Analysis", "fsm-providers": "FSM Providers",
  };
  const label = (uri: string | undefined, saved: unknown, fallback: string) => typeof uri === "string" && uri
    ? savedRibbonLabel(saved, uri) || savedRibbonLabel(labelForUri(uri), uri) || fallback : "";
  if (target.workspaceTab === "view") {
    if (target.viewPanel === "providers") {
      const provider = typeof target.viewProvider === "string" && Object.hasOwn(providerLabels, target.viewProvider) ? providerLabels[target.viewProvider] : "";
      return ["View", "Providers", provider].filter(Boolean).join(" > ");
    }
    const perspective = label(target.selectedViewUri, target.selectedViewLabel, "Perspective");
    // Trail is the visible breadcrumb ribbon, but a selected Perspective is
    // still the destination (and its button lives under Perspectives).
    return ["View", perspective || target.viewPanel !== "trail" ? "Perspectives" : "Trail", perspective].filter(Boolean).join(" > ");
  }
  if (target.workspaceTab === "analyze") {
    return ["Analyze", "Analytics", target.analyzeHistogram ? "Histogram" : label(target.selectedAnalysisUri, target.selectedAnalysisLabel, "Analysis")].filter(Boolean).join(" > ");
  }
  return "Browse";
}
