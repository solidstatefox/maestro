"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { tags } from "@lezer/highlight";
import { useMaestroColorMode, useMaestroVisualTheme } from "@/components/theme-provider";
import { getUrlBuilderRequest, subscribeUrlBuilderRequest } from "@/lib/client-urlbuilder-trace";
import { sparql } from "@codemirror/legacy-modes/mode/sparql";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { xml as xmlMode } from "@codemirror/legacy-modes/mode/xml";
import xmlFormat from "xml-formatter";
import hljs from "highlight.js/lib/core";
import xml from "highlight.js/lib/languages/xml";
import sql from "highlight.js/lib/languages/sql";
import json from "highlight.js/lib/languages/json";
// The CodeBlock is self-contained; other widgets must not have to register
// these languages before View opens its Turtle source.
if (!hljs.getLanguage("xml")) hljs.registerLanguage("xml", xml);
if (!hljs.getLanguage("sparql")) hljs.registerLanguage("sparql", sql);
if (!hljs.getLanguage("json")) hljs.registerLanguage("json", json);
// highlight.js does not ship a bundled Turtle grammar. Register only the
// constructs needed by this source viewer, without an extra dependency.
if (!hljs.getLanguage("turtle")) {
  hljs.registerLanguage("turtle", (hl) => ({
    name: "Turtle",
    aliases: ["ttl"],
    contains: [
      { scope: "string", begin: /"""/, end: /"""/, contains: [hl.BACKSLASH_ESCAPE] },
      { scope: "string", begin: /'''/, end: /'''/, contains: [hl.BACKSLASH_ESCAPE] },
      hl.QUOTE_STRING_MODE,
      hl.APOS_STRING_MODE,
      { scope: "link", begin: /</, end: />/ },
      hl.COMMENT("#", "$"),
      { scope: "keyword", match: /(?:@prefix|@base|PREFIX|BASE)\b/i },
      { scope: "keyword", match: /\ba\b/ },
      { scope: "symbol", match: /(?:[A-Za-z][\w.-]*)?:[A-Za-z0-9_~.%-]*/ },
      { scope: "meta", match: /@[A-Za-z]+(?:-[A-Za-z0-9]+)*/ },
      hl.C_NUMBER_MODE,
    ],
  }));
}
import { Download, WrapText, Play, Table, Copy, Check } from "lucide-react";
import { createCopyButton } from "@/components/ui/copy-button";
import { sparqlEditorUrl, sparqlResultsUrl, type SparqlHydraEndpoint } from "@/lib/fct-execution-address";
import type { HTMLAttributes } from "react";
const CopyCodeButton = createCopyButton(<Copy className="size-4" aria-hidden="true" />, <Check className="size-4" aria-hidden="true" />);
const CODE_TOOL_BUTTON_CLASS = "inline-flex size-7 items-center justify-center rounded border border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const regexEditorMode = StreamLanguage.define({
  token(stream) {
    if (stream.peek() === "\\") {
      stream.next();
      if (!stream.eol()) stream.next();
      return "string";
    }
    if (stream.match("(?:") || stream.match("(?=") || stream.match("(?!") ||
        stream.match("(?<=") || stream.match("(?<!")) return "keyword";
    if (stream.match(/\\d+/)) return "number";
    const ch = stream.next();
    if (ch === undefined) return null;
    if ("()[]{}".includes(ch)) return "punctuation";
    if ("|*+?".includes(ch)) return "operator";
    if ("^$".includes(ch)) return "atom";
    return null;
  },
});

type CodeBlockProps = Omit<HTMLAttributes<HTMLDivElement>, "children" | "onChange"> & {
  code: string;
  language?: "xml" | "sparql" | "regex" | string;
  filename?: string;
  /** Graph@endpoint of this particular displayed query; never inferred from Browse. */
  executionAddr?: string;
  sparqlHydraEndpoint?: SparqlHydraEndpoint;
  /** Opt into a CodeMirror 6 editor; read-only source viewers remain unchanged. */
  editable?: boolean;
  onChange?: (value: string) => void;
};

/** Read-only, line-numbered source viewer with syntax highlighting and copy/download actions. */
export function CodeBlock({
  className = "",
  code,
  language = "xml",
  filename = "query.txt",
  executionAddr,
  sparqlHydraEndpoint,
  editable = false,
  onChange,
  ...props
}: CodeBlockProps) {
  const { resolvedColorMode } = useMaestroColorMode();
  const { visualTheme } = useMaestroVisualTheme();
  const nexusTheme = visualTheme === "nexus";
  const lightTheme = resolvedColorMode === "light";
  const [wrap, setWrap] = useState(false);
  const [shiftExecute, setShiftExecute] = useState(false);
  const [executeHovered, setExecuteHovered] = useState(false);
  const [urlBuilderRequest, setUrlBuilderRequest] = useState<{ url?: string; source: "network" | "cache" } | null>(null);
  useEffect(() => {
    setUrlBuilderRequest(getUrlBuilderRequest());
    return subscribeUrlBuilderRequest(setUrlBuilderRequest);
  }, []);
  useEffect(() => {
    if (!executeHovered) return;
    const syncShift = (event: KeyboardEvent) => setShiftExecute(event.shiftKey);
    const clearShift = () => setShiftExecute(false);
    window.addEventListener("keydown", syncShift);
    window.addEventListener("keyup", syncShift);
    window.addEventListener("blur", clearShift);
    return () => {
      window.removeEventListener("keydown", syncShift);
      window.removeEventListener("keyup", syncShift);
      window.removeEventListener("blur", clearShift);
    };
  }, [executeHovered]);
  const editorUrl = useMemo(() => language.trim().toLowerCase() === "sparql"
    ? sparqlEditorUrl(executionAddr, code, sparqlHydraEndpoint)
    : null, [executionAddr, language, code, sparqlHydraEndpoint]);
  const resultsUrl = useMemo(() => language.trim().toLowerCase() === "sparql"
    ? sparqlResultsUrl(executionAddr, code, sparqlHydraEndpoint, urlBuilderRequest?.source === "network" ? urlBuilderRequest.url : undefined)
    : null, [executionAddr, language, code, sparqlHydraEndpoint, urlBuilderRequest]);
  const editorHost = useRef<HTMLDivElement | null>(null);
  const editorView = useRef<EditorView | null>(null);
  const wrapCompartment = useMemo(() => new Compartment(), []);
  const codeHighlightStyle = useMemo(() => HighlightStyle.define([
    { tag: tags.tagName, color: lightTheme ? "#0369a1" : "#7dd3fc" },
    { tag: tags.attributeName, color: lightTheme ? "#9a3412" : "#fdba74" },
    { tag: tags.keyword, color: lightTheme ? "#7c3aed" : "#c4b5fd" },
    { tag: tags.number, color: lightTheme ? "#b45309" : "#fdba74" },
    { tag: tags.string, color: lightTheme ? "#047857" : "#6ee7b7" },
    { tag: tags.comment, color: lightTheme ? "#64748b" : "#94a3b8", fontStyle: "italic" },
    { tag: tags.operator, color: lightTheme ? "#0369a1" : "#7dd3fc" },
    { tag: tags.variableName, color: lightTheme ? "#1d4ed8" : "#93c5fd" },
    { tag: tags.typeName, color: lightTheme ? "#0f766e" : "#5eead4" },
    { tag: tags.propertyName, color: lightTheme ? "#9a3412" : "#fdba74" },
    { tag: tags.atom, color: lightTheme ? "#a21caf" : "#e879f9" },
    { tag: tags.meta, color: lightTheme ? "#475569" : "#cbd5e1" },
    { tag: tags.punctuation, color: lightTheme ? "#475569" : "#cbd5e1" },
  ]), [lightTheme]);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => {
    if (!editable || !editorHost.current) return;
    const mode = language.trim().toLowerCase();
    const languageExtension = mode === "xml" ? StreamLanguage.define(xmlMode)
      : mode === "sparql" ? StreamLanguage.define(sparql)
      : mode === "latex" ? StreamLanguage.define(stex)
      : mode === "regex" ? regexEditorMode : [];
    const state = EditorState.create({
      doc: code,
      extensions: [
        lineNumbers(), highlightActiveLine(), highlightActiveLineGutter(),
        history(), keymap.of([...defaultKeymap, ...historyKeymap]),
        syntaxHighlighting(codeHighlightStyle), languageExtension,
        wrapCompartment.of(wrap ? EditorView.lineWrapping : []),
        EditorView.updateListener.of(update => {
          if (update.docChanged) onChangeRef.current?.(update.state.doc.toString());
        }),
        EditorView.theme({
          "&": { height: "100%", backgroundColor: nexusTheme ? "var(--card)" : lightTheme ? "#ffffff" : "#0d1117", color: nexusTheme ? "var(--card-foreground)" : lightTheme ? "#1f2937" : "#e6edf3" },
          ".cm-scroller": { overflow: "auto", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", lineHeight: "1.5rem" },
          ".cm-gutters": { backgroundColor: nexusTheme ? "var(--card)" : lightTheme ? "#f8fafc" : "#0d1117", color: nexusTheme ? "var(--muted-foreground)" : lightTheme ? "#64748b" : "#94a3b8", border: "none", borderRight: nexusTheme ? "1px solid var(--border)" : lightTheme ? "1px solid #e2e8f0" : "1px solid rgba(255,255,255,.1)" },
          ".cm-lineNumbers .cm-gutterElement": { boxSizing: "border-box", width: "3.5rem", minWidth: "3.5rem", padding: "0 0.75rem 0 0", textAlign: "right", lineHeight: "1.5rem" },
          ".cm-content": { padding: "0", caretColor: nexusTheme ? "var(--foreground)" : lightTheme ? "#1f2937" : "#e6edf3", cursor: "text" },
          ".cm-line": { padding: "0 0 0 1rem" },
          ".cm-activeLineGutter, .cm-activeLine": { backgroundColor: nexusTheme ? "var(--accent)" : lightTheme ? "rgba(15,23,42,.045)" : "rgba(255,255,255,.04)" },

          "&.cm-focused": { outline: "none" },
          ".cm-selectionBackground, &.cm-focused .cm-selectionBackground": { backgroundColor: nexusTheme ? "color-mix(in srgb, var(--primary) 28%, transparent)" : lightTheme ? "rgba(37,99,235,.2)" : "rgba(56,139,253,.35)" },
        }),
      ],
    });
    const view = new EditorView({ state, parent: editorHost.current });
    editorView.current = view;
    return () => { view.destroy(); editorView.current = null; };
  }, [editable, language, wrapCompartment, codeHighlightStyle, lightTheme, nexusTheme]);
  useEffect(() => {
    const view = editorView.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== code) view.dispatch({ changes: { from: 0, to: current.length, insert: code } });
  }, [code, editable]);
  useEffect(() => {
    editorView.current?.dispatch({ effects: wrapCompartment.reconfigure(wrap ? EditorView.lineWrapping : []) });
  }, [wrap, wrapCompartment]);
  // Use the same xml-formatter settings as the center pane for every XML CodeBlock.
  // Non-XML (including SPARQL) and incomplete/error text are left untouched.
  const displayedCode = useMemo(() => {
    if (language.trim().toLowerCase() !== "xml") return code;
    try { return xmlFormat(code, { indentation: "  " }); }
    catch { return code; }
  }, [code, language]);
  const lines = useMemo(() => {
    const sourceLines = displayedCode.replace(/\r\n?/g, "\n").split("\n");
    const languageName = language.trim().toLowerCase();
    const supported = Boolean(hljs.getLanguage(languageName));
    const escapeText = (text:string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    return sourceLines.map((line) => {
      if (!line) return "&nbsp;";
      if (!supported) return escapeText(line);
      try {
        return hljs.highlight(line, { language: languageName, ignoreIllegals: true }).value;
      } catch { return escapeText(line); }
    });
  }, [displayedCode, language]);

  function downloadCode() {
    const blob = new Blob([displayedCode], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className={`flex min-h-0 flex-col overflow-hidden rounded-md border text-xs ${nexusTheme ? "border-border bg-card text-card-foreground" : lightTheme ? "border-slate-200 bg-white text-slate-800" : "border-slate-700 bg-[#0d1117] text-[#e6edf3]"} ${lightTheme ? "[&_.hljs-tag]:text-sky-700 [&_.hljs-name]:text-sky-800 [&_.hljs-attr]:text-amber-800 [&_.hljs-string]:text-emerald-700 [&_.hljs-keyword]:text-violet-700 [&_.hljs-built_in]:text-cyan-700 [&_.hljs-comment]:text-slate-500 [&_.hljs-number]:text-orange-700" : "[&_.hljs-tag]:text-sky-300 [&_.hljs-name]:text-sky-200 [&_.hljs-attr]:text-amber-200 [&_.hljs-string]:text-emerald-300 [&_.hljs-keyword]:text-violet-300 [&_.hljs-built_in]:text-cyan-300 [&_.hljs-comment]:text-slate-400 [&_.hljs-number]:text-orange-300"} ${className}`}
      {...props}
    >
      <div className={`flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-3 py-2 ${nexusTheme ? "border-border" : lightTheme ? "border-slate-200" : "border-white/10"}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className={`truncate font-mono text-[11px] ${nexusTheme ? "text-muted-foreground" : lightTheme ? "text-slate-600" : "text-slate-300"}`}>{filename}</span>

        </div>
        <div className="flex shrink-0 items-center gap-2">
          {editorUrl && <a href={shiftExecute && resultsUrl ? resultsUrl : editorUrl} target="_blank" rel="noopener noreferrer"
            onPointerEnter={event => { setExecuteHovered(true); setShiftExecute(event.shiftKey); }}
            onPointerMove={event => setShiftExecute(event.shiftKey)}
            onPointerLeave={() => { setExecuteHovered(false); setShiftExecute(false); }}
            onMouseLeave={() => { setExecuteHovered(false); setShiftExecute(false); }}
            onClick={event => {
              if (event.shiftKey && resultsUrl) {
                event.preventDefault();
                // Use a real, noopener _blank link so Shift+Execute opens a
                // separate tab without requesting popup-window features.
                const resultsLink = document.createElement("a");
                resultsLink.href = resultsUrl;
                resultsLink.target = "_blank";
                resultsLink.rel = "noopener noreferrer";
                document.body.appendChild(resultsLink);
                resultsLink.click();
                resultsLink.remove();
              }
            }}
            className="inline-flex h-7 items-center gap-1 rounded border border-input bg-background px-2 text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={shiftExecute ? "Execute SPARQL and open the results table in a new tab" : "Open SPARQL in the vendor query editor; hold Shift to execute directly to results"}
            title={shiftExecute ? "Execute and open results in a new tab" : "Open in the vendor SPARQL editor; hold Shift to execute directly to results"}>
            {shiftExecute ? <Table className="size-3.5" aria-hidden="true" /> : <Play className="size-3.5" aria-hidden="true" />}Execute
          </a>}

          <button
            type="button"
            onClick={() => setWrap((current) => !current)}
            className={`inline-flex size-7 items-center justify-center rounded border border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${wrap ? "bg-accent text-accent-foreground" : ""}`}
            aria-label={wrap ? "Disable line wrapping" : "Enable line wrapping"}
            aria-pressed={wrap}
            title={wrap ? "Disable line wrapping" : "Enable line wrapping"}
          >
            <WrapText className="size-4" aria-hidden="true" />
          </button>
          <CopyCodeButton text={displayedCode} className={CODE_TOOL_BUTTON_CLASS} />
          <button
            type="button"
            onClick={downloadCode}
            className="inline-flex size-7 items-center justify-center rounded border border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="Download code"
            title="Download code"
          >
            <Download className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      {editable ? <div ref={editorHost} className="min-h-0 flex-1 cursor-text overflow-hidden" /> : <div className={`min-h-0 flex-1 overflow-auto py-2 font-mono leading-6 ${wrap ? "overflow-x-hidden" : ""}`}>
        <pre className={wrap ? "w-full min-w-0" : "min-w-max"}><code>
          {lines.map((line, index) => (
            <span key={index} className="grid grid-cols-[3.5rem_minmax(0,1fr)] pr-4 hover:bg-white/[0.035]">
              <span aria-hidden="true" className={`select-none border-r pr-3 text-right ${nexusTheme ? "border-border text-muted-foreground" : lightTheme ? "border-slate-200 text-slate-500" : "border-white/10 text-slate-500"}`}>{index + 1}</span>
              <span className={`pl-4 ${wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre"}`} dangerouslySetInnerHTML={{ __html: line }} />
            </span>
          ))}
        </code></pre>
      </div>}
    </div>
  );
}

/** Live Graph Server URL Builder trace, hosted as a peer in the query-source tab group. */
export function UrlBuilderPanel() {
  const { resolvedColorMode } = useMaestroColorMode();
  const { visualTheme } = useMaestroVisualTheme();
  const nexusTheme = visualTheme === "nexus";
  const lightTheme = resolvedColorMode === "light";
  const [request, setRequest] = useState<{ url?: string; source: "network" | "cache" } | null>(null);
  useEffect(() => {
    setRequest(getUrlBuilderRequest());
    return subscribeUrlBuilderRequest(setRequest);
  }, []);
  const details = useMemo(() => {
    if (!request) return "No live URL Builder request has been captured for this query yet.";
    if (request.source === "cache") return "Maestro query cache hit. No request was sent to the Graph Server.";
    if (!request.url) return "The Graph Server request did not include a URL diagnostic.";
    const url = new URL(request.url);
    return JSON.stringify({ request: "POST", url: url.toString(), parameters: Array.from(url.searchParams.entries()).map(([name, value]) => ({ name, value })) }, null, 2);
  }, [request]);
  return <div className={`flex min-h-0 flex-1 flex-col overflow-auto rounded-md border p-3 ${nexusTheme ? "border-border bg-card text-card-foreground" : lightTheme ? "border-slate-200 bg-white text-slate-800" : "border-slate-700 bg-[#0d1117] text-[#e6edf3]"}`}>
    <div className="mb-2 flex items-center justify-end gap-2">
      <CopyCodeButton text={details} className={CODE_TOOL_BUTTON_CLASS} />
      <span className="text-[11px] text-muted-foreground">{request?.source === "network" ? "Graph Server request" : request?.source === "cache" ? "Cache hit" : "Awaiting request"}</span>
    </div>
    <pre className="min-w-0 whitespace-pre-wrap break-all font-mono text-xs leading-5">{details}</pre>
  </div>;
}
