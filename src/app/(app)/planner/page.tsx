"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronLeft, ChevronRight, Zap, RefreshCw, Lock, Unlock, Trash2, Plus,
  CalendarDays, Clock, Sparkles,
} from "lucide-react";
import { cn, toISODate, addDays, startOfDay, timeToMinutes, formatTime, formatDuration } from "@/lib/utils";
import { Button, Card, Spinner, Modal, Input, Field, Badge } from "@/components/ui";
import type { Task } from "@/components/task-ui";
import { useToast } from "@/components/shell";

type Block = {
  id: string; taskId: string | null; date: string; startTime: string; endTime: string;
  kind: string; reason: string; locked: boolean;
};

type CalEvent = { id: string; title: string; startAt: string; endAt: string; kind: string };

export default function PlannerPage() {
  const pushToast = useToast();
  const [view, setView] = useState<"day" | "week" | "month">("day");
  const [cursor, setCursor] = useState(() => startOfDay(new Date()));
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [events, setEvents] = useState<CalEvent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [eventModal, setEventModal] = useState(false);
  const [eventForm, setEventForm] = useState({ title: "", start: "", end: "" });
  const [dropSlot, setDropSlot] = useState<string | null>(null);

  const dateISO = toISODate(cursor);

  const load = useCallback(async () => {
    const [planRes, tasksRes, eventsRes] = await Promise.all([
      fetch(`/api/plan?date=${dateISO}`).catch(() => null),
      fetch("/api/tasks").catch(() => null),
      fetch("/api/events").catch(() => null),
    ]);
    if (planRes?.ok) {
      const d = await planRes.json();
      setBlocks(d.blocks ?? []);
      setEvents(d.events ?? []);
    }
    if (tasksRes?.ok) setTasks((await tasksRes.json()).tasks ?? []);
    if (eventsRes?.ok) setEvents((await eventsRes.json()).events ?? []);
    setLoading(false);
  }, [dateISO]);

  useEffect(() => { load(); }, [load]);

  const generate = async () => {
    setGenerating(true);
    const r = await fetch("/api/plan/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: dateISO }),
    }).catch(() => null);
    setGenerating(false);
    if (r?.ok) {
      const d = await r.json();
      pushToast({
        title: "Plan generated",
        detail: `${d.blocks.length} blocks${d.keptLocked ? ` · ${d.keptLocked} locked preserved` : ""}${d.hadExisting ? " · existing unlocked blocks replaced" : ""}`,
        tone: "ok",
      });
      load();
    } else {
      pushToast({ title: "Plan generation failed", tone: "danger" });
    }
  };

  const toggleLock = async (b: Block) => {
    await fetch(`/api/plan/${b.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locked: !b.locked }),
    }).catch(() => {});
    load();
  };

  const deleteBlock = async (b: Block) => {
    await fetch(`/api/plan/${b.id}`, { method: "DELETE" }).catch(() => {});
    load();
  };

  const moveBlock = async (blockId: string, startTime: string) => {
    await fetch("/api/plan/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blockId, startTime, date: dateISO }),
    }).catch(() => {});
    load();
  };

  const scheduleTask = async (taskId: string, startTime: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const dur = Math.max(15, task.estimatedMinutes || 30);
    const endMin = timeToMinutes(startTime) + dur;
    const end = `${String(Math.floor(endMin / 60)).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`;
    await createBlock(taskId, startTime, end);
    pushToast({ title: "Scheduled", detail: `${task.title} at ${formatTime(startTime)}`, tone: "ok" });
  };

  const createBlock = async (taskId: string, startTime: string, endTime: string) => {
    // Use the plan/move endpoint with a temp approach: generate a plan first, then add via events-like insert.
    // We implement block creation through the generic plan PATCH by creating a block record via API.
    const r = await fetch("/api/plan/block", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, date: dateISO, startTime, endTime, kind: "focus", reason: "Manually scheduled." }),
    }).catch(() => null);
    if (!r?.ok) {
      // fallback: if endpoint missing, regenerate plan (task will be picked up by priority)
      await generate();
    } else {
      load();
    }
  };

  const addEvent = async () => {
    if (!eventForm.title || !eventForm.start || !eventForm.end) return;
    await fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: eventForm.title,
        startAt: new Date(eventForm.start).toISOString(),
        endAt: new Date(eventForm.end).toISOString(),
        kind: "meeting",
      }),
    }).catch(() => {});
    setEventModal(false);
    setEventForm({ title: "", start: "", end: "" });
    pushToast({ title: "Event added", tone: "ok" });
    load();
  };

  const nav = (dir: number) => {
    setCursor((c) => {
      const next = addDays(c, view === "day" ? dir : view === "week" ? dir * 7 : dir * 30);
      return startOfDay(next);
    });
  };

  const title = useMemo(() => {
    if (view === "day") return cursor.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    if (view === "week") {
      const end = addDays(cursor, 6);
      return `${cursor.toLocaleDateString(undefined, { month: "short", day: "numeric" })} – ${end.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
    }
    return cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  }, [cursor, view]);

  const unscheduled = tasks.filter((t) => t.status !== "completed" && !blocks.some((b) => b.taskId === t.id));

  if (loading) return <Spinner label="Loading planner…" />;

  return (
    <div className="animate-rise space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Planner</h1>
          <p className="mt-1 text-sm text-muted">Time-block your day. Locked blocks are never overwritten by regeneration.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5">
            {(["day", "week", "month"] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={cn("rounded-md px-2.5 py-1.5 text-xs capitalize", view === v ? "bg-surface-2 text-ink" : "text-faint")}>
                {v}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => nav(-1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted hover:text-ink" aria-label="Previous"><ChevronLeft size={15} /></button>
            <button onClick={() => setCursor(startOfDay(new Date()))} className="h-8 rounded-lg border border-line bg-surface px-3 text-xs text-muted hover:text-ink">Today</button>
            <button onClick={() => nav(1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-muted hover:text-ink" aria-label="Next"><ChevronRight size={15} /></button>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setEventModal(true)}><Plus size={13} /> Event</Button>
          <Button variant="primary" size="sm" onClick={generate} loading={generating}>
            {blocks.length ? <RefreshCw size={13} /> : <Zap size={13} />} {blocks.length ? "Regenerate" : "Generate plan"}
          </Button>
        </div>
      </div>

      <p className="text-sm font-medium text-muted">{title}</p>

      {view === "day" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="p-2 lg:col-span-2">
            <DayTimeline
              blocks={blocks}
              events={events.filter((e) => toISODate(new Date(e.startAt)) === dateISO)}
              tasks={tasks}
              dropSlot={dropSlot}
              setDropSlot={setDropSlot}
              onMoveBlock={moveBlock}
              onToggleLock={toggleLock}
              onDeleteBlock={deleteBlock}
              onDropTask={scheduleTask}
            />
          </Card>
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-faint">
              <Clock size={12} /> Unscheduled — drag onto the timeline
            </h3>
            <div className="space-y-2">
              {unscheduled.length === 0 && (
                <Card className="p-4 text-center text-xs text-muted">Everything open is scheduled.</Card>
              )}
              {unscheduled.slice(0, 10).map((t) => (
                <div
                  key={t.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/task-id", t.id)}
                  className="cursor-grab rounded-xl border border-line bg-surface p-3 transition-colors hover:border-line-strong"
                >
                  <p className="text-sm font-medium">{t.title}</p>
                  <p className="mt-1 text-[11px] text-faint">{t.priority} · {formatDuration(t.estimatedMinutes)}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {view === "week" && <WeekView cursor={cursor} onSelect={(d) => { setCursor(d); setView("day"); }} />}
      {view === "month" && <MonthView cursor={cursor} onSelect={(d) => { setCursor(d); setView("day"); }} />}

      <Modal open={eventModal} onClose={() => setEventModal(false)} title="New calendar event">
        <div className="grid gap-3">
          <Field label="Title"><Input value={eventForm.title} onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })} placeholder="e.g. Client call" autoFocus /></Field>
          <Field label="Starts"><Input type="datetime-local" value={eventForm.start} onChange={(e) => setEventForm({ ...eventForm, start: e.target.value })} /></Field>
          <Field label="Ends"><Input type="datetime-local" value={eventForm.end} onChange={(e) => setEventForm({ ...eventForm, end: e.target.value })} /></Field>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setEventModal(false)}>Cancel</Button>
          <Button variant="primary" onClick={addEvent} disabled={!eventForm.title || !eventForm.start || !eventForm.end}>Add event</Button>
        </div>
      </Modal>
    </div>
  );
}

/* ---------------- day timeline ---------------- */

const HOURS = Array.from({ length: 12 }, (_, i) => i + 7); // 07:00 – 19:00

function DayTimeline({
  blocks, events, tasks, dropSlot, setDropSlot, onMoveBlock, onToggleLock, onDeleteBlock, onDropTask,
}: {
  blocks: Block[];
  events: CalEvent[];
  tasks: Task[];
  dropSlot: string | null;
  setDropSlot: (s: string | null) => void;
  onMoveBlock: (id: string, start: string) => void;
  onToggleLock: (b: Block) => void;
  onDeleteBlock: (b: Block) => void;
  onDropTask: (taskId: string, start: string) => void;
}) {
  const items = [
    ...blocks.map((b) => ({ ...b, type: "block" as const })),
    ...events.map((e) => ({
      id: e.id, taskId: null, date: toISODate(new Date(e.startAt)),
      startTime: e.startAt.slice(11, 16), endTime: e.endAt.slice(11, 16),
      kind: "meeting", reason: "Calendar event", locked: false, title: e.title, type: "event" as const,
    })),
  ].sort((a, b) => a.startTime.localeCompare(b.startTime));

  return (
    <div className="relative">
      {HOURS.map((h) => {
        const slot = `${String(h).padStart(2, "0")}:00`;
        return (
          <div
            key={h}
            onDragOver={(e) => { e.preventDefault(); setDropSlot(slot); }}
            onDragLeave={() => setDropSlot(null)}
            onDrop={(e) => {
              e.preventDefault();
              const taskId = e.dataTransfer.getData("text/task-id");
              const blockId = e.dataTransfer.getData("text/block-id");
              if (taskId) onDropTask(taskId, slot);
              else if (blockId) onMoveBlock(blockId, slot);
              setDropSlot(null);
            }}
            className={cn("flex border-b border-line/60 last:border-0", dropSlot === slot && "drop-target")}
            style={{ minHeight: 56 }}
          >
            <span className="w-16 shrink-0 px-3 pt-2 font-mono text-[11px] text-faint">{formatTime(slot)}</span>
            <div className="flex-1 py-1">
              {items.filter((i) => i.startTime.startsWith(String(h).padStart(2, "0"))).map((item) => {
                const task = item.taskId ? tasks.find((t) => t.id === item.taskId) : null;
                const isBreak = item.kind === "break";
                const isEvent = item.type === "event";
                return (
                  <div
                    key={item.id}
                    draggable={item.type === "block"}
                    onDragStart={(e) => e.dataTransfer.setData("text/block-id", item.id)}
                    className={cn(
                      "group mb-1 flex items-start gap-2 rounded-lg border px-3 py-2",
                      isBreak && "border-line bg-transparent",
                      isEvent && "border-amber-400/25 bg-amber-400/5",
                      !isBreak && !isEvent && "border-accent/25 bg-accent-soft/40",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-sm font-medium", isBreak && "text-xs text-faint")}>
                        {item.type === "block" ? (task?.title ?? "Focus block") : item.title}
                      </p>
                      <p className="text-[11px] text-faint">{formatTime(item.startTime)} – {formatTime(item.endTime)}{item.reason ? ` · ${item.reason}` : ""}</p>
                    </div>
                    {item.type === "block" && (
                      <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                        <button onClick={() => onToggleLock(item as Block)} className="rounded p-1 text-faint hover:text-ink" aria-label={item.locked ? "Unlock" : "Lock"}>
                          {item.locked ? <Lock size={12} /> : <Unlock size={12} />}
                        </button>
                        <button onClick={() => onDeleteBlock(item as Block)} className="rounded p-1 text-faint hover:text-red-300" aria-label="Remove block">
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
      {items.length === 0 && (
        <div className="flex flex-col items-center py-10 text-center">
          <CalendarDays size={20} className="text-faint" />
          <p className="mt-2 text-sm text-muted">Nothing scheduled for this day.</p>
          <p className="mt-1 flex items-center gap-1 text-xs text-faint"><Sparkles size={11} /> Generate a plan, or drag tasks onto the timeline.</p>
        </div>
      )}
    </div>
  );
}

/* ---------------- week / month ---------------- */

function WeekView({ cursor, onSelect }: { cursor: Date; onSelect: (d: Date) => void }) {
  const [data, setData] = useState<Record<string, { blocks: number; events: number; due: number }>>({});
  useEffect(() => {
    const days = Array.from({ length: 7 }, (_, i) => addDays(cursor, i));
    Promise.all(days.map(async (d) => {
      const iso = toISODate(d);
      const [plan, ev, tk] = await Promise.all([
        fetch(`/api/plan?date=${iso}`).then((r) => r.json()).catch(() => ({ blocks: [] })),
        fetch("/api/events").then((r) => r.json()).catch(() => ({ events: [] })),
        fetch("/api/tasks").then((r) => r.json()).catch(() => ({ tasks: [] })),
      ]);
      return { iso, blocks: (plan.blocks ?? []).length, events: (ev.events ?? []).filter((e: CalEvent) => toISODate(new Date(e.startAt)) === iso).length, due: (tk.tasks ?? []).filter((t: Task) => t.dueAt && toISODate(new Date(t.dueAt)) === iso && t.status !== "completed").length };
    })).then((rows) => {
      const map: Record<string, { blocks: number; events: number; due: number }> = {};
      rows.forEach((r) => (map[r.iso] = { blocks: r.blocks, events: r.events, due: r.due }));
      setData(map);
    });
  }, [cursor]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(cursor, i));
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-7">
      {days.map((d) => {
        const iso = toISODate(d);
        const info = data[iso];
        const isToday = iso === toISODate(new Date());
        return (
          <button key={iso} onClick={() => onSelect(d)} className={cn("rounded-xl border p-3 text-left transition-colors", isToday ? "border-accent/40 bg-accent-soft/30" : "border-line bg-surface hover:border-line-strong")}>
            <p className="text-[11px] uppercase text-faint">{d.toLocaleDateString(undefined, { weekday: "short" })}</p>
            <p className="mt-0.5 text-lg font-semibold">{d.getDate()}</p>
            <div className="mt-2 space-y-1 text-[11px] text-muted">
              <p>{info?.blocks ?? "…"} blocks</p>
              <p>{info?.events ?? 0} events</p>
              <p className={info?.due ? "text-amber-200" : ""}>{info?.due ?? 0} due</p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function MonthView({ cursor, onSelect }: { cursor: Date; onSelect: (d: Date) => void }) {
  const [dueMap, setDueMap] = useState<Record<string, number>>({});
  useEffect(() => {
    fetch("/api/tasks").then((r) => r.json()).then((d) => {
      const map: Record<string, number> = {};
      (d.tasks ?? []).forEach((t: Task) => {
        if (t.dueAt && t.status !== "completed") {
          const iso = toISODate(new Date(t.dueAt));
          map[iso] = (map[iso] ?? 0) + 1;
        }
      });
      setDueMap(map);
    }).catch(() => {});
  }, []);

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday start
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<Date | null> = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));

  return (
    <Card className="p-3">
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium uppercase text-faint">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-1">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <div key={i} />;
          const iso = toISODate(d);
          const isToday = iso === toISODate(new Date());
          const due = dueMap[iso] ?? 0;
          return (
            <button
              key={i}
              onClick={() => onSelect(d)}
              className={cn(
                "flex min-h-16 flex-col items-start rounded-lg border p-1.5 text-left transition-colors",
                isToday ? "border-accent/50 bg-accent-soft/40" : "border-transparent hover:border-line hover:bg-surface-2",
              )}
            >
              <span className={cn("text-xs font-medium", isToday ? "text-accent" : "text-muted")}>{d.getDate()}</span>
              {due > 0 && <Badge tone="warn" className="mt-1">{due} due</Badge>}
            </button>
          );
        })}
      </div>
    </Card>
  );
}
