"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Plus, Play, Trash2, Zap, GitBranch, ListChecks, CheckCircle2, XCircle,
  MinusCircle, ChevronRight, Workflow as WorkflowIcon, Clock, CalendarDays,
  Hand, FileUp, Bell, ClipboardList, CalendarCheck, RefreshCw, FileText,
} from "lucide-react";
import { cn, formatDateTime } from "@/lib/utils";
import { Button, Card, Spinner, Modal, Input, Textarea, Select, Field, Toggle, Badge, EmptyState } from "@/components/ui";
import { useToast } from "@/components/shell";

type Workflow = {
  id: string; name: string; description: string;
  trigger: Record<string, unknown>;
  conditions: Array<Record<string, unknown>>;
  actions: Array<Record<string, unknown>>;
  enabled: boolean; lastRunAt: string | null; isDemo: boolean; createdAt: string;
};

type Execution = {
  id: string; workflowId: string; status: string; summary: string; error: string;
  startedAt: string; finishedAt: string | null;
};

const TRIGGER_OPTIONS = [
  { value: "manual", label: "Manual — run on demand", icon: <Hand size={13} /> },
  { value: "schedule_daily", label: "Every day at 08:00", icon: <Clock size={13} /> },
  { value: "schedule_weekly", label: "Every Monday at 08:00", icon: <CalendarDays size={13} /> },
  { value: "event_document", label: "When a document is uploaded", icon: <FileUp size={13} /> },
];

const CONDITION_OPTIONS = [
  { value: "has_overdue", label: "Has overdue tasks" },
  { value: "has_open_commitments", label: "Has open commitments" },
  { value: "has_new_documents", label: "Has new documents (24h)" },
  { value: "deadline_within", label: "Has a deadline within N days" },
];

const ACTION_OPTIONS = [
  { value: "notify", label: "Send notification" },
  { value: "create_task", label: "Create a task" },
  { value: "generate_briefing", label: "Generate briefing document" },
  { value: "generate_plan", label: "Generate today's plan" },
  { value: "reschedule_overdue", label: "Reschedule overdue tasks" },
  { value: "create_commitment", label: "Create a commitment" },
  { value: "extract_deadlines", label: "Extract deadlines from recent documents" },
];

function triggerToValue(t: Record<string, unknown>): string {
  if (t.type === "schedule" && t.frequency === "weekly") return "schedule_weekly";
  if (t.type === "schedule") return "schedule_daily";
  if (t.type === "event") return "event_document";
  return "manual";
}

function valueToTrigger(v: string): Record<string, unknown> {
  if (v === "schedule_daily") return { type: "schedule", frequency: "daily", time: "08:00" };
  if (v === "schedule_weekly") return { type: "schedule", frequency: "weekly", day: "monday", time: "08:00" };
  if (v === "event_document") return { type: "event", event: "document_uploaded" };
  return { type: "manual" };
}

export default function AutomationsPage() {
  const pushToast = useToast();
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [loading, setLoading] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Workflow | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/workflows").catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      setWorkflows(d.workflows ?? []);
      setExecutions(d.executions ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const run = async (wf: Workflow) => {
    setRunning(wf.id);
    const r = await fetch(`/api/workflows/${wf.id}/run`, { method: "POST" }).catch(() => null);
    setRunning(null);
    if (r?.ok) {
      const d = await r.json();
      pushToast({
        title: d.result.status === "success" ? "Workflow ran" : d.result.status === "skipped" ? "Workflow skipped" : "Workflow failed",
        detail: d.result.summary,
        tone: d.result.status === "success" ? "ok" : d.result.status === "skipped" ? "warn" : "danger",
      });
      load();
    } else {
      pushToast({ title: "Run failed", tone: "danger" });
    }
  };

  const toggleEnabled = async (wf: Workflow) => {
    await fetch(`/api/workflows/${wf.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !wf.enabled }),
    }).catch(() => {});
    load();
  };

  const remove = async (wf: Workflow) => {
    await fetch(`/api/workflows/${wf.id}`, { method: "DELETE" }).catch(() => {});
    pushToast({ title: "Workflow deleted", tone: "info" });
    load();
  };

  if (loading) return <Spinner label="Loading automations…" />;

  return (
    <div className="animate-rise space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Automation Studio</h1>
          <p className="mt-1 text-sm text-muted">Trigger → Conditions → Actions. Workflows run for real — every execution is logged below.</p>
        </div>
        <Button variant="primary" onClick={() => { setEditing(null); setEditorOpen(true); }}>
          <Plus size={14} /> New workflow
        </Button>
      </div>

      {workflows.length === 0 ? (
        <EmptyState
          icon={<WorkflowIcon size={18} />}
          title="No workflows yet"
          detail="Automate the repetitive parts: morning briefings, deadline watchdogs, document intake. Each workflow runs against your real data."
          action={<Button variant="primary" size="sm" onClick={() => { setEditing(null); setEditorOpen(true); }}><Plus size={13} /> Create workflow</Button>}
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {workflows.map((wf) => (
            <WorkflowCard
              key={wf.id}
              wf={wf}
              running={running === wf.id}
              onRun={() => run(wf)}
              onToggle={() => toggleEnabled(wf)}
              onEdit={() => { setEditing(wf); setEditorOpen(true); }}
              onDelete={() => remove(wf)}
            />
          ))}
        </div>
      )}

      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-faint">Execution history</h2>
        {executions.length === 0 ? (
          <Card className="p-5 text-center text-sm text-muted">No executions yet. Run a workflow to see it here.</Card>
        ) : (
          <Card className="divide-y divide-line">
            {executions.slice(0, 15).map((ex) => {
              const wf = workflows.find((w) => w.id === ex.workflowId);
              return (
                <div key={ex.id} className="flex items-start gap-3 px-4 py-3">
                  {ex.status === "success" && <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-400" />}
                  {ex.status === "failed" && <XCircle size={15} className="mt-0.5 shrink-0 text-red-400" />}
                  {ex.status === "skipped" && <MinusCircle size={15} className="mt-0.5 shrink-0 text-amber-300" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{wf?.name ?? "Workflow"}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted">{ex.summary || ex.error}</p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-faint">{formatDateTime(ex.startedAt)}</span>
                </div>
              );
            })}
          </Card>
        )}
      </div>

      <WorkflowEditor
        open={editorOpen}
        onClose={() => { setEditorOpen(false); setEditing(null); }}
        initial={editing}
        onSave={async (data) => {
          if (editing) {
            await fetch(`/api/workflows/${editing.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(data),
            }).catch(() => {});
            pushToast({ title: "Workflow updated", tone: "ok" });
          } else {
            const r = await fetch("/api/workflows", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(data),
            }).catch(() => null);
            if (r?.ok) pushToast({ title: "Workflow created", detail: data.name, tone: "ok" });
            else pushToast({ title: "Could not create workflow", tone: "danger" });
          }
          setEditing(null);
          load();
        }}
      />
    </div>
  );
}

function WorkflowCard({ wf, running, onRun, onToggle, onEdit, onDelete }: {
  wf: Workflow; running: boolean;
  onRun: () => void; onToggle: () => void; onEdit: () => void; onDelete: () => void;
}) {
  return (
    <Card className={cn("p-4", !wf.enabled && "opacity-60")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-semibold">{wf.name}</p>
            {wf.isDemo && <Badge tone="neutral">demo</Badge>}
            <Badge tone={wf.enabled ? "ok" : "neutral"}>{wf.enabled ? "enabled" : "paused"}</Badge>
          </div>
          {wf.description && <p className="mt-1 text-xs leading-relaxed text-muted">{wf.description}</p>}
        </div>
        <Toggle checked={wf.enabled} onChange={onToggle} />
      </div>

      {/* visual pipeline */}
      <div className="mt-4 flex items-stretch gap-1.5 overflow-x-auto pb-1">
        <Node icon={<Zap size={13} />} label="Trigger" value={triggerLabel(wf.trigger)} />
        <Connector />
        <Node icon={<GitBranch size={13} />} label="Conditions" value={wf.conditions.length ? wf.conditions.map((c) => conditionLabel(c)).join(", ") : "Always"} />
        <Connector />
        <Node icon={<ListChecks size={13} />} label="Actions" value={wf.actions.length ? wf.actions.map((a) => actionLabel(a)).join(", ") : "None"} />
      </div>

      <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
        <span className="text-[11px] text-faint">
          {wf.lastRunAt ? `Last run ${formatDateTime(wf.lastRunAt)}` : "Never run"}
        </span>
        <div className="ml-auto flex gap-1.5">
          <Button size="sm" variant="ghost" onClick={onDelete}><Trash2 size={12} /></Button>
          <Button size="sm" variant="secondary" onClick={onEdit}>Edit</Button>
          <Button size="sm" variant="primary" onClick={onRun} loading={running}>
            <Play size={12} /> Run now
          </Button>
        </div>
      </div>
    </Card>
  );
}

function Node({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="min-w-32 flex-1 rounded-lg border border-line bg-surface-2/60 px-3 py-2">
      <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-faint">{icon} {label}</p>
      <p className="mt-1 text-xs leading-snug text-ink">{value}</p>
    </div>
  );
}

function Connector() {
  return (
    <div className="flex items-center text-faint">
      <ChevronRight size={14} />
    </div>
  );
}

function triggerLabel(t: Record<string, unknown>): string {
  if (t.type === "schedule" && t.frequency === "weekly") return "Every Monday";
  if (t.type === "schedule") return "Every day";
  if (t.type === "event") return "Document uploaded";
  return "Manual";
}

function conditionLabel(c: Record<string, unknown>): string {
  if (c.kind === "deadline_within") return `Deadline within ${c.days ?? 2}d`;
  return CONDITION_OPTIONS.find((o) => o.value === c.kind)?.label ?? String(c.kind);
}

function actionLabel(a: Record<string, unknown>): string {
  return ACTION_OPTIONS.find((o) => o.value === a.kind)?.label ?? String(a.kind);
}

/* ---------------- editor ---------------- */

function WorkflowEditor({ open, onClose, initial, onSave }: {
  open: boolean;
  onClose: () => void;
  initial: Workflow | null;
  onSave: (data: { name: string; description: string; trigger: Record<string, unknown>; conditions: Array<Record<string, unknown>>; actions: Array<Record<string, unknown>>; enabled: boolean }) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [trigger, setTrigger] = useState("manual");
  const [conditions, setConditions] = useState<Array<Record<string, unknown>>>([]);
  const [actions, setActions] = useState<Array<Record<string, unknown>>>([]);
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setName(initial?.name ?? "");
      setDescription(initial?.description ?? "");
      setTrigger(initial ? triggerToValue(initial.trigger) : "manual");
      setConditions(initial?.conditions ?? []);
      setActions(initial?.actions ?? []);
      setEnabled(initial?.enabled ?? true);
    }
  }, [open, initial]);

  const save = async () => {
    if (!name.trim()) return;
    setSaving(true);
    await onSave({
      name: name.trim(),
      description,
      trigger: valueToTrigger(trigger),
      conditions,
      actions,
      enabled,
    });
    setSaving(false);
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={initial ? "Edit workflow" : "New workflow"} wide>
      <div className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Morning briefing" autoFocus /></Field>
          <Field label="Enabled"><div className="flex h-9 items-center"><Toggle checked={enabled} onChange={setEnabled} label={enabled ? "On" : "Paused"} /></div></Field>
        </div>
        <Field label="Description"><Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What does this workflow do?" /></Field>

        {/* pipeline preview */}
        <div className="flex items-stretch gap-1.5">
          <Node icon={<Zap size={13} />} label="Trigger" value={TRIGGER_OPTIONS.find((o) => o.value === trigger)?.label ?? "Manual"} />
          <Connector />
          <Node icon={<GitBranch size={13} />} label="Conditions" value={conditions.length ? conditions.map((c) => conditionLabel(c)).join(", ") : "Always run"} />
          <Connector />
          <Node icon={<ListChecks size={13} />} label="Actions" value={actions.length ? actions.map((a) => actionLabel(a)).join(", ") : "None configured"} />
        </div>

        <Field label="Trigger">
          <Select value={trigger} onChange={(e) => setTrigger(e.target.value)}>
            {TRIGGER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">Conditions (all must pass)</p>
          <div className="space-y-1.5">
            {conditions.map((c, i) => (
              <div key={i} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                <span className="flex-1">{conditionLabel(c)}</span>
                <button onClick={() => setConditions(conditions.filter((_, j) => j !== i))} className="text-faint hover:text-red-300" aria-label="Remove condition"><Trash2 size={13} /></button>
              </div>
            ))}
            <div className="flex gap-2">
              <Select
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  const v = e.target.value;
                  setConditions([...conditions, v === "deadline_within" ? { kind: v, days: 2 } : { kind: v }]);
                  e.target.value = "";
                }}
              >
                <option value="">Add condition…</option>
                {CONDITION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </Select>
            </div>
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">Actions</p>
          <div className="space-y-1.5">
            {actions.map((a, i) => (
              <div key={i} className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2">
                <span className="flex-1 text-sm">{actionLabel(a)}</span>
                {(a.kind === "notify" || a.kind === "create_task" || a.kind === "generate_briefing" || a.kind === "create_commitment") && (
                  <Input
                    value={String(a.title ?? "")}
                    onChange={(e) => {
                      const next = [...actions];
                      next[i] = { ...a, title: e.target.value };
                      setActions(next);
                    }}
                    placeholder={a.kind === "notify" ? "Notification title" : a.kind === "create_task" ? "Task title" : a.kind === "generate_briefing" ? "Document title" : "Commitment title"}
                    className="h-7 w-44 text-xs"
                  />
                )}
                <button onClick={() => setActions(actions.filter((_, j) => j !== i))} className="text-faint hover:text-red-300" aria-label="Remove action"><Trash2 size={13} /></button>
              </div>
            ))}
            <Select
              value=""
              onChange={(e) => {
                if (!e.target.value) return;
                const v = e.target.value;
                const defaults: Record<string, Record<string, unknown>> = {
                  notify: { kind: v, title: "Automation notification" },
                  create_task: { kind: v, title: "Follow-up task", priority: "medium" },
                  generate_briefing: { kind: v, title: "Daily briefing" },
                  create_commitment: { kind: v, title: "Follow-up commitment" },
                };
                setActions([...actions, defaults[v] ?? { kind: v }]);
                e.target.value = "";
              }}
            >
              <option value="">Add action…</option>
              {ACTION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </div>
        </div>

        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-faint">
          <Bell size={11} className="mt-0.5 shrink-0" />
          Scheduled workflows are checked when you open LOOP. Manual runs execute immediately against your real data — no fake executions.
        </p>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={saving} disabled={!name.trim() || actions.length === 0}>
          {initial ? "Save workflow" : "Create workflow"}
        </Button>
      </div>
    </Modal>
  );
}
