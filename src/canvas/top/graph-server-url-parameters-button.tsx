"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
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
    void loadGraphServerUrlParameterTemplate(endpoint, controller.signal, { tab: "view", ribbon: "perspectives" })
      .then(async template => {
        if (!active || !template || !template.mappings.length) return;
        const saved = await readGraphServerUrlParameterSettings(endpoint);
        const values = Object.fromEntries(template.mappings.map(mapping => [
          mapping.variable, saved?.values?.[mapping.variable] ?? mapping.defaultValue,
        ]));
        const next: GraphServerUrlParameterSettings = { ...template, values };
        await writeGraphServerUrlParameterSettings(next);
        if (active) setSettings(next);
      })
      .catch(() => { /* No metadata or unavailable personal store means no button. */ });
    return () => { active = false; controller.abort(); };
  }, [endpoint]);

  if (!settings || settings.mappings.length === 0) return null;
  return <>
    <Button type="button" variant="outline" size="sm" className="h-9 whitespace-nowrap"
      onClick={() => { setDraft({ ...settings.values }); setError(""); setOpen(true); }}>
      Configure URL Parameters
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
