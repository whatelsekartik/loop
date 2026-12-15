"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Mail, Sparkles, Database, Trash2, RefreshCw, CheckCircle2, Circle } from "lucide-react";
import { Button, Card, Input, Field, Spinner, Badge, SectionTitle, Toggle } from "@/components/ui";
import { useToast } from "@/components/shell";

type SettingsData = {
  profile: {
    workStart: string; workEnd: string; focusMinutes: number; breakMinutes: number;
    theme: string; onboarded: boolean; timezone: string;
  };
  integrations: Array<{ id: string; provider: string; status: string }>;
  user: { name: string; email: string };
};

const INTEGRATION_META: Record<string, { name: string; desc: string; icon: React.ReactNode }> = {
  google_calendar: { name: "Google Calendar", desc: "Sync events into your planner.", icon: <CalendarDays size={16} /> },
  gmail: { name: "Gmail", desc: "Capture emails directly into the Inbox.", icon: <Mail size={16} /> },
  llm: { name: "LLM provider", desc: "Model-based extraction (OpenAI / Anthropic / local).", icon: <Sparkles size={16} /> },
};

export default function SettingsPage() {
  const pushToast = useToast();
  const [data, setData] = useState<SettingsData | null>(null);
  const [form, setForm] = useState<Partial<SettingsData["profile"]>>({});
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const load = async () => {
    const r = await fetch("/api/settings").catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      setData(d);
      setForm(d.profile);
      setName(d.user.name);
    }
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    setSaving(true);
    const r = await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, name }),
    }).catch(() => null);
    setSaving(false);
    if (r?.ok) {
      pushToast({ title: "Settings saved", tone: "ok" });
      if (form.theme) document.documentElement.dataset.theme = form.theme;
      load();
    } else {
      pushToast({ title: "Could not save", tone: "danger" });
    }
  };

  const setIntegration = async (provider: string, status: string) => {
    await fetch("/api/integrations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, status }),
    }).catch(() => {});
    pushToast({
      title: status === "connected" ? "Integration connected" : "Integration disconnected",
      detail: status === "connected" ? "LOOP will use this integration where configured." : "LOOP will not use this integration.",
      tone: "info",
    });
    load();
  };

  const seed = async () => {
    setSeeding(true);
    const r = await fetch("/api/seed", { method: "POST" }).catch(() => null);
    setSeeding(false);
    if (r?.ok) pushToast({ title: "Demo data loaded", detail: "Sample tasks, documents, commitments and workflows added (marked as demo).", tone: "ok" });
  };

  const clear = async () => {
    await fetch("/api/seed/clear", { method: "POST" }).catch(() => {});
    pushToast({ title: "Demo data cleared", tone: "info" });
  };

  if (!data) return <Spinner label="Loading settings…" />;

  return (
    <div className="animate-rise max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted">Profile, working hours, integrations and AI configuration.</p>
      </div>

      <Card className="p-5">
        <SectionTitle>Profile</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Display name">
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Email">
            <Input value={data.user.email} disabled />
          </Field>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle>Working hours & planning</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Work starts"><Input type="time" value={form.workStart ?? "09:00"} onChange={(e) => setForm({ ...form, workStart: e.target.value })} /></Field>
          <Field label="Work ends"><Input type="time" value={form.workEnd ?? "18:00"} onChange={(e) => setForm({ ...form, workEnd: e.target.value })} /></Field>
          <Field label="Focus block length (minutes)" hint="Breaks are inserted after this much focused work.">
            <Input type="number" min={30} step={15} value={form.focusMinutes ?? 90} onChange={(e) => setForm({ ...form, focusMinutes: Number(e.target.value) })} />
          </Field>
          <Field label="Break length (minutes)">
            <Input type="number" min={5} step={5} value={form.breakMinutes ?? 15} onChange={(e) => setForm({ ...form, breakMinutes: Number(e.target.value) })} />
          </Field>
          <Field label="Theme">
            <div className="flex h-9 items-center gap-2">
              <Toggle
                checked={form.theme === "light"}
                onChange={(v) => setForm({ ...form, theme: v ? "light" : "dark" })}
                label={form.theme === "light" ? "Light" : "Dark"}
              />
            </div>
          </Field>
        </div>
        <div className="mt-4 flex justify-end">
          <Button variant="primary" onClick={save} loading={saving}>Save settings</Button>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle>Integrations</SectionTitle>
        <div className="space-y-3">
          {Object.entries(INTEGRATION_META).map(([key, meta]) => {
            const integ = data.integrations.find((i) => i.provider === key);
            const connected = integ?.status === "connected";
            return (
              <div key={key} className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-2 text-muted">{meta.icon}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {meta.name}
                    {connected ? <Badge tone="ok"><CheckCircle2 size={10} /> connected</Badge> : <Badge tone="neutral"><Circle size={10} /> not configured</Badge>}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">{meta.desc}</p>
                </div>
                <Button size="sm" variant={connected ? "secondary" : "primary"} onClick={() => setIntegration(key, connected ? "not_configured" : "connected")}>
                  {connected ? "Disconnect" : "Connect"}
                </Button>
              </div>
            );
          })}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-faint">
          Integrations are honest: connecting marks them as configured in your account. LOOP never claims to have synced, sent or modified anything externally unless an integration is actually wired up.
        </p>
      </Card>

      <Card className="p-5">
        <SectionTitle>AI configuration</SectionTitle>
        <div className="flex items-start gap-3 rounded-xl border border-line bg-surface p-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent-soft text-accent"><Sparkles size={16} /></span>
          <div>
            <p className="text-sm font-medium">Local intelligence engine <Badge tone="accent" className="ml-1">active</Badge></p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              LOOP currently runs its on-device extraction and planning engine — deterministic, private, and honest about uncertainty.
              To use a hosted LLM, set <code className="rounded bg-surface-2 px-1 font-mono text-[11px]">LLM_API_KEY</code> and
              <code className="rounded bg-surface-2 px-1 font-mono text-[11px]"> LLM_PROVIDER</code> in your environment; the extraction layer is provider-agnostic.
            </p>
          </div>
        </div>
      </Card>

      <Card className="p-5">
        <SectionTitle>Data</SectionTitle>
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-2 text-muted"><Database size={16} /></span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Demo data</p>
            <p className="mt-0.5 text-xs text-muted">Sample tasks, documents, commitments and workflows — always marked “demo” and kept separate from your real data.</p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={seed} loading={seeding}><RefreshCw size={12} /> Load demo data</Button>
            <Button size="sm" variant="danger" onClick={clear}><Trash2 size={12} /> Clear demo</Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
