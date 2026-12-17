"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Settings } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loadGraphServerUrlParameterTemplate, readGraphServerUrlParameterSettings, writeGraphServerUrlParameterSettings, type GraphServerUrlParameterSettings } from "@/lib/graph-server-url-parameters";

/** Appears in the graph-server button bar only when the selected Resource declares Hydra URL mappings. */
export function GraphServerUrlParametersButton({ endpoint, label }: { endpoint: string; label: string }) {
  const [settings, setSettings] = useState<GraphServerUrlParameterSettings | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    if (!endpoint) { setSettings(null); setOpen(false); return; }
    const controller = new AbortController();
    let active = true;
    setSettings(null);
    setOpen(false);
    setError("");
    // The IndexedDB directory is the visibility gate: never render a control
    // from metadata that has not been committed to the browser-owned record.
    void readGraphServerUrlParameterSettings(endpoint)
      .then(saved => { if (active && saved?.mappings.length) setSettings(saved); })
      .catch(() => { /* Unavailable IndexedDB means no button. */ });
    // Discover/refresh the Hydra mapping and commit it to the directory. The
    // second read reveals the button only after that IndexedDB write succeeds.
    void loadGraphServerUrlParameterTemplate(endpoint, controller.signal, { tab: "view", ribbon: "perspectives" })
      .then(async template => {
        if (!active || !template || !template.mappings.length) return;
        const saved = await readGraphServerUrlParameterSettings(endpoint);
        if (active && saved) setSettings(saved);
      })
      .catch(() => { /* No Hydra metadata or unavailable personal store means no new button. */ });
    return () => { active = false; controller.abort(); };
  }, [endpoint]);

  if (!settings || settings.mappings.length === 0) return null;
  return <>
    <Button type="button" variant="ghost" size="icon-sm" className="size-9 shrink-0"
      aria-label={`Configure URL parameters for ${label || endpoint}`}
      title={`Configure URL parameters for ${label || endpoint}`}
      onClick={() => { setDraft({ ...settings.values }); setError(""); setOpen(true); }}>
      <Settings aria-hidden="true" className="size-4" />
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Configure URL Parameters</DialogTitle>
          <DialogDescription>{label || endpoint}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {settings.mappings.map(mapping => (
            <div key={mapping.variable} className="space-y-1">
              <Label htmlFor={`graph-server-url-param-${mapping.variable}`}>{mapping.variable}{mapping.required ? " *" : ""}</Label>
              <Input id={`graph-server-url-param-${mapping.variable}`} value={draft[mapping.variable] ?? ""}
                placeholder={mapping.defaultValue || undefined}
                onChange={event => setDraft(current => ({ ...current, [mapping.variable]: event.currentTarget.value }))} />
            </div>
          ))}
        </div>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="button" onClick={() => {
            const missing = settings.mappings.find(mapping => mapping.required && !(draft[mapping.variable] ?? "").trim());
            if (missing) { setError(`Enter a value for ${missing.variable}.`); return; }
            const next = { ...settings, values: Object.fromEntries(settings.mappings.map(mapping => [
              mapping.variable, (draft[mapping.variable] ?? "").trim(),
            ])) };
            void writeGraphServerUrlParameterSettings(next).then(() => {
              setSettings(next); setError(""); setOpen(false);
            }).catch(reason => setError(reason instanceof Error ? reason.message : String(reason)));
          }}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}
