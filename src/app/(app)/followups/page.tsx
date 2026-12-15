"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Handshake, AlertTriangle, Clock, CheckCircle2, Inbox } from "lucide-react";
import { Button, Spinner, EmptyState, Badge } from "@/components/ui";
import { CommitmentCard, CommitmentForm, type Commitment } from "@/components/task-ui";
import { useToast } from "@/components/shell";
import { cn } from "@/lib/utils";

type Filter = "all" | "mine" | "theirs" | "overdue" | "waiting" | "fulfilled";

export default function FollowupsPage() {
  const pushToast = useToast();
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<Filter>("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Commitment | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/commitments").catch(() => null);
    if (r?.ok) setCommitments((await r.json()).commitments ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (data: Partial<Commitment>) => {
    if (editing) {
      await fetch(`/api/commitments/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).catch(() => {});
      pushToast({ title: "Commitment updated", tone: "ok" });
    } else {
      const r = await fetch("/api/commitments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).catch(() => null);
      if (r?.ok) pushToast({ title: "Commitment tracked", detail: String(data.title ?? ""), tone: "ok" });
      else pushToast({ title: "Could not create commitment", tone: "danger" });
    }
    setEditing(null);
    load();
  };

  const setStatus = async (c: Commitment, status: string) => {
    await fetch(`/api/commitments/${c.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }).catch(() => {});
    pushToast({ title: status === "fulfilled" ? "Commitment fulfilled" : "Status updated", tone: "ok" });
    load();
  };

  const remove = async (c: Commitment) => {
    await fetch(`/api/commitments/${c.id}`, { method: "DELETE" }).catch(() => {});
    pushToast({ title: "Commitment removed", tone: "info" });
    load();
  };

  const filtered = useMemo(() => {
    return commitments.filter((c) => {
      if (filter === "mine") return c.direction === "mine" && c.status !== "fulfilled";
      if (filter === "theirs") return c.direction === "theirs" && c.status !== "fulfilled";
      if (filter === "overdue") return c.status === "overdue";
      if (filter === "waiting") return c.status === "waiting";
      if (filter === "fulfilled") return c.status === "fulfilled";
      return true;
    });
  }, [commitments, filter]);

  const counts = useMemo(() => ({
    mine: commitments.filter((c) => c.direction === "mine" && c.status !== "fulfilled").length,
    theirs: commitments.filter((c) => c.direction === "theirs" && c.status !== "fulfilled").length,
    overdue: commitments.filter((c) => c.status === "overdue").length,
    waiting: commitments.filter((c) => c.status === "waiting").length,
    fulfilled: commitments.filter((c) => c.status === "fulfilled").length,
  }), [commitments]);

  if (loading) return <Spinner label="Loading commitments…" />;

  const FILTERS: Array<{ key: Filter; label: string; count: number; icon?: React.ReactNode }> = [
    { key: "all", label: "All", count: commitments.length },
    { key: "mine", label: "I promised", count: counts.mine, icon: <Handshake size={12} /> },
    { key: "theirs", label: "They promised", count: counts.theirs },
    { key: "overdue", label: "Overdue", count: counts.overdue, icon: <AlertTriangle size={12} /> },
    { key: "waiting", label: "Waiting", count: counts.waiting, icon: <Clock size={12} /> },
    { key: "fulfilled", label: "Fulfilled", count: counts.fulfilled, icon: <CheckCircle2 size={12} /> },
  ];

  return (
    <div className="animate-rise space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Follow-ups</h1>
          <p className="mt-1 text-sm text-muted">
            Every promise, tracked until it closes. LOOP extracts commitments from your captures — you approve them before they count.
          </p>
        </div>
        <Button variant="primary" onClick={() => { setEditing(null); setFormOpen(true); }}>
          <Plus size={14} /> New commitment
        </Button>
      </div>

      {counts.overdue > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-red-400/25 bg-red-400/5 p-4">
          <AlertTriangle size={16} className="mt-0.5 shrink-0 text-red-300" />
          <p className="text-sm">
            <span className="font-medium">{counts.overdue} overdue commitment{counts.overdue > 1 ? "s" : ""}</span>
            <span className="text-muted"> — follow up today before they escalate. Consider a short chase message.</span>
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition",
              filter === f.key ? "border-accent/40 bg-accent-soft text-accent" : "border-line bg-surface text-muted hover:text-ink",
            )}
          >
            {f.icon} {f.label}
            <span className="font-mono text-[10px] opacity-70">{f.count}</span>
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<Inbox size={18} />}
          title="No commitments here"
          detail="Commitments are extracted automatically from emails, notes and meeting summaries in the Inbox — or add one manually."
          action={<Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={13} /> New commitment</Button>}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((c) => (
            <CommitmentCard
              key={c.id}
              commitment={c}
              onEdit={(cm) => { setEditing(cm); setFormOpen(true); }}
              onStatus={setStatus}
              onDelete={remove}
            />
          ))}
        </div>
      )}

      <CommitmentForm open={formOpen} onClose={() => { setFormOpen(false); setEditing(null); }} initial={editing} onSave={save} />
    </div>
  );
}
