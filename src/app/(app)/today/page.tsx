"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Sparkles, Zap, AlertTriangle, Clock, ArrowRight,
  Handshake, ListTodo, RefreshCw, Lock,
} from "lucide-react";
import { greeting, formatDate, formatDuration, formatTime, PRIORITY_WEIGHT, isOverdue } from "@/lib/utils";
import { Button, Card, SectionTitle, Spinner, Badge } from "@/components/ui";
import { TaskCard, type Task } from "@/components/task-ui";
import { useToast } from "@/components/shell";

type Overview = {
  user: { name: string; email: string };
  stats: {
    open: number; overdue: number; dueToday: number; dueSoon: number;
    completed: number; openCommitments: number; availableFocus: number; plannedMinutes: number;
  };
  tasks: Task[];
  commitments: Array<{
    id: string; title: string; detail: string; responsiblePerson: string; direction: string;
    status: string; dueAt: string | null; followUpAt: string | null;
  }>;
  events: Array<{ id: string; title: string; startAt: string; endAt: string; kind: string }>;
  blocks: Array<{ id: string; taskId: string | null; title: string; startTime: string; endTime: string; kind: string; reason: string; locked: boolean }>;
  suggestions: Array<{ title: string; detail: string; action: string }>;
};

export default function TodayPage() {
  const pushToast = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [generating, setGenerating] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/overview").catch(() => null);
    if (r?.ok) setData(await r.json());
  }, []);

  useEffect(() => { load(); }, [load]);

  const generatePlan = async () => {
    setGenerating(true);
    const r = await fetch("/api/plan/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    }).catch(() => null);
    setGenerating(false);
    if (r?.ok) {
      const d = await r.json();
      pushToast({
        title: "Plan generated",
        detail: `${d.blocks.length} blocks scheduled${d.keptLocked ? ` · ${d.keptLocked} locked block${d.keptLocked > 1 ? "s" : ""} preserved` : ""}.`,
        tone: "ok",
      });
      load();
    } else {
      pushToast({ title: "Could not generate plan", tone: "danger" });
    }
  };

  const setStatus = async (task: Task, status: string) => {
    await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }).catch(() => {});
    load();
  };

  if (!data) return <Spinner label="Loading your day…" />;

  const { stats, tasks, commitments, events, blocks, suggestions } = data;
  const open = tasks.filter((t) => t.status !== "completed");
  const priorityTasks = [...open]
    .sort((a, b) => {
      const ao = isOverdue(a.dueAt, a.status) ? 1 : 0;
      const bo = isOverdue(b.dueAt, b.status) ? 1 : 0;
      if (ao !== bo) return bo - ao;
      return (PRIORITY_WEIGHT[b.priority] ?? 2) - (PRIORITY_WEIGHT[a.priority] ?? 2);
    })
    .slice(0, 4);
  const attentionCommitments = commitments
    .filter((c) => c.status !== "fulfilled")
    .sort((a, b) => {
      const rank = (s: string) => (s === "overdue" ? 0 : s === "waiting" ? 1 : 2);
      return rank(a.status) - rank(b.status);
    })
    .slice(0, 3);

  const summary = buildSummary(stats, blocks.length, events.length);

  return (
    <div className="animate-rise space-y-6">
      {/* greeting */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs text-faint">
            {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            {greeting()}, {data.user.name.split(" ")[0] || "there"}
          </h1>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={generatePlan} loading={generating}>
            <RefreshCw size={13} /> {blocks.length ? "Regenerate plan" : "Generate today's plan"}
          </Button>
          <Link href="/planner">
            <Button variant="ghost" size="sm">Open planner <ArrowRight size={13} /></Button>
          </Link>
        </div>
      </div>

      {/* AI summary */}
      <Card className="relative overflow-hidden p-4">
        <div className="pointer-events-none absolute inset-y-0 left-0 w-1 bg-accent" />
        <div className="flex items-start gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Sparkles size={16} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-faint">Daily brief</p>
            <p className="mt-1 text-sm leading-relaxed text-ink">{summary}</p>
          </div>
        </div>
      </Card>

      {/* stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="To complete today" value={stats.dueToday} sub={`${stats.open} open total`} icon={<ListTodo size={15} />} tone={stats.dueToday > 0 ? "accent" : "neutral"} />
        <Stat label="Overdue" value={stats.overdue} sub="needs attention" icon={<AlertTriangle size={15} />} tone={stats.overdue > 0 ? "danger" : "neutral"} />
        <Stat label="Focus hours available" value={formatDuration(stats.availableFocus)} sub={`${formatDuration(stats.plannedMinutes)} planned`} icon={<Clock size={15} />} tone="neutral" />
        <Stat label="Open commitments" value={stats.openCommitments} sub="promises to keep" icon={<Handshake size={15} />} tone={stats.openCommitments > 0 ? "accent" : "neutral"} />
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        {/* execution plan */}
        <div className="lg:col-span-3">
          <SectionTitle action={
            <Link href="/planner" className="text-xs text-accent hover:underline">View planner</Link>
          }>
            Your execution plan
          </SectionTitle>
          {blocks.length === 0 ? (
            <Card className="p-6 text-center">
              <p className="text-sm text-muted">No plan for today yet.</p>
              <p className="mt-1 text-xs text-faint">LOOP will order your tasks by deadline and priority, fit them around your calendar, and explain why.</p>
              <Button variant="primary" size="sm" className="mt-4" onClick={generatePlan} loading={generating}>
                <Zap size={13} /> Generate plan
              </Button>
            </Card>
          ) : (
            <Card className="p-2">
              <Timeline blocks={blocks} events={events} tasks={tasks} />
            </Card>
          )}
        </div>

        {/* right column */}
        <div className="space-y-6 lg:col-span-2">
          <div>
            <SectionTitle action={<Link href="/tasks" className="text-xs text-accent hover:underline">All tasks</Link>}>
              Priority tasks
            </SectionTitle>
            <div className="space-y-2">
              {priorityTasks.length === 0 && (
                <Card className="p-4 text-center text-sm text-muted">All clear — nothing open.</Card>
              )}
              {priorityTasks.map((t) => (
                <TaskCard key={t.id} task={t} compact onEdit={() => {}} onStatusChange={setStatus} />
              ))}
            </div>
          </div>

          <div>
            <SectionTitle action={<Link href="/followups" className="text-xs text-accent hover:underline">All follow-ups</Link>}>
              Follow-up reminders
            </SectionTitle>
            <div className="space-y-2">
              {attentionCommitments.length === 0 && (
                <Card className="p-4 text-center text-sm text-muted">No commitments need attention.</Card>
              )}
              {attentionCommitments.map((c) => (
                <div key={c.id} className="rounded-xl border border-line bg-surface p-3">
                  <p className="text-sm font-medium">{c.title}</p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <Badge tone={c.status === "overdue" ? "danger" : c.status === "waiting" ? "warn" : "neutral"}>{c.status}</Badge>
                    <span className="text-[11px] text-faint">
                      {c.direction === "mine" ? "You promised" : `${c.responsiblePerson || "They"} promised`}
                      {c.dueAt ? ` · ${formatDate(c.dueAt)}` : ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <SectionTitle>AI suggestions</SectionTitle>
            <div className="space-y-2">
              {suggestions.map((s, i) => (
                <button
                  key={i}
                  onClick={() => {
                    if (s.action === "generate_plan") generatePlan();
                    else if (s.action === "reschedule_overdue") rescheduleOverdue(pushToast, load);
                    else if (s.action === "open_followups") window.location.href = "/followups";
                    else if (s.action === "open_planner") window.location.href = "/planner";
                    else window.location.href = "/tasks";
                  }}
                  className="flex w-full items-start gap-2.5 rounded-xl border border-line bg-surface p-3 text-left transition-colors hover:border-line-strong"
                >
                  <Sparkles size={14} className="mt-0.5 shrink-0 text-accent" />
                  <div>
                    <p className="text-sm font-medium">{s.title}</p>
                    <p className="mt-0.5 text-xs text-muted">{s.detail}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

async function rescheduleOverdue(pushToast: (t: { title: string; detail?: string; tone: "ok" | "warn" | "danger" | "info" }) => void, reload: () => void) {
  const r = await fetch("/api/assistant/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "reschedule_overdue" }),
  }).catch(() => null);
  if (r?.ok) {
    const d = await r.json();
    pushToast({ title: "Rescheduled", detail: d.message, tone: "ok" });
    reload();
  } else {
    pushToast({ title: "Reschedule failed", tone: "danger" });
  }
}

function buildSummary(stats: Overview["stats"], blockCount: number, eventCount: number): string {
  const parts: string[] = [];
  if (stats.overdue > 0) parts.push(`You have ${stats.overdue} overdue task${stats.overdue > 1 ? "s" : ""} to clear first`);
  if (stats.dueToday > 0) parts.push(`${stats.dueToday} task${stats.dueToday > 1 ? "s" : ""} due today`);
  if (stats.openCommitments > 0) parts.push(`${stats.openCommitments} open commitment${stats.openCommitments > 1 ? "s" : ""} to track`);
  if (eventCount > 0) parts.push(`${eventCount} calendar event${eventCount > 1 ? "s" : ""} on the books`);
  if (blockCount > 0) parts.push(`${blockCount} blocks already planned`);
  if (parts.length === 0) return "Your day is clear. A good moment for deep work, planning ahead, or capturing anything that's been sitting in your head.";
  return `Today: ${parts.join(", ")}. ${stats.availableFocus >= 120 ? "You have solid focus time available — protect it." : "Time is tight today — prioritize ruthlessly."}`;
}

function Stat({ label, value, sub, icon, tone }: { label: string; value: string | number; sub: string; icon: React.ReactNode; tone: "accent" | "danger" | "neutral" }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">{label}</p>
        <span className={tone === "accent" ? "text-accent" : tone === "danger" ? "text-red-300" : "text-faint"}>{icon}</span>
      </div>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[11px] text-faint">{sub}</p>
    </Card>
  );
}

function Timeline({ blocks, events, tasks }: { blocks: Overview["blocks"]; events: Overview["events"]; tasks: Task[] }) {
  const items = [
    ...blocks.map((b) => ({ ...b, type: "block" as const, start: b.startTime })),
    ...events.map((e) => ({
      id: e.id, taskId: null, title: e.title, kind: "meeting", reason: "Calendar event",
      locked: false, type: "event" as const, start: e.startAt.slice(11, 16), endTime: e.endAt.slice(11, 16),
    })),
  ].sort((a, b) => a.start.localeCompare(b.start));

  return (
    <div className="relative">
      {items.map((item) => {
        const task = item.taskId ? tasks.find((t) => t.id === item.taskId) : null;
        const isBreak = item.kind === "break";
        const isMeeting = item.type === "event";
        return (
          <div key={item.id} className="group relative flex gap-3 px-3 py-2.5">
            <div className="flex w-16 shrink-0 flex-col items-end pt-0.5">
              <span className="font-mono text-[11px] text-muted">{formatTime(item.start)}</span>
              <span className="font-mono text-[10px] text-faint">{formatTime(item.endTime)}</span>
            </div>
            <div className="relative flex flex-col items-center">
              <span className={cnDot(isBreak, isMeeting, item.kind)} />
              <span className="mt-1 w-px flex-1 bg-line" />
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <div className="flex items-center gap-2">
                <p className={cnTitle(isBreak, isMeeting)}>{item.title}</p>
                {item.locked && <Lock size={11} className="text-faint" />}
                {task && <Badge tone="neutral">{task.priority}</Badge>}
              </div>
              {item.reason && !isBreak && <p className="mt-0.5 text-[11px] leading-relaxed text-faint">{item.reason}</p>}
              {isBreak && <p className="mt-0.5 text-[11px] text-faint">{item.reason}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function cnDot(isBreak: boolean, isMeeting: boolean, kind: string) {
  if (isBreak) return "mt-1 h-2 w-2 rounded-full border border-line-strong bg-transparent";
  if (isMeeting) return "mt-1 h-2 w-2 rounded-full bg-amber-300";
  if (kind === "focus") return "mt-1 h-2 w-2 rounded-full bg-accent";
  return "mt-1 h-2 w-2 rounded-full bg-sky-400";
}

function cnTitle(isBreak: boolean, isMeeting: boolean) {
  if (isBreak) return "text-xs text-faint";
  if (isMeeting) return "text-sm font-medium text-ink";
  return "text-sm font-medium text-ink";
}
