"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Search, LayoutGrid, List, CheckSquare, AlertTriangle, PauseCircle, Circle } from "lucide-react";
import { cn, STATUS_META, PRIORITY_WEIGHT, isOverdue } from "@/lib/utils";
import { Button, Input, Select, Spinner, EmptyState } from "@/components/ui";
import { TaskCard, TaskForm, type Task } from "@/components/task-ui";
import { useToast } from "@/components/shell";

const COLUMNS = [
  { key: "not_started", label: "Not started", icon: <Circle size={13} /> },
  { key: "in_progress", label: "In progress", icon: <PauseCircle size={13} /> },
  { key: "blocked", label: "Blocked", icon: <AlertTriangle size={13} /> },
  { key: "completed", label: "Completed", icon: <CheckSquare size={13} /> },
];

export default function TasksPage() {
  const pushToast = useToast();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"board" | "list">("board");
  const [search, setSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [sort, setSort] = useState("priority");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [dropCol, setDropCol] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/tasks").catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      setTasks(d.tasks ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (data: Partial<Task>) => {
    if (editing) {
      await fetch(`/api/tasks/${editing.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).catch(() => {});
      pushToast({ title: "Task updated", tone: "ok" });
    } else {
      const r = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      }).catch(() => null);
      if (r?.ok) pushToast({ title: "Task created", detail: String(data.title ?? ""), tone: "ok" });
      else pushToast({ title: "Could not create task", tone: "danger" });
    }
    setEditing(null);
    load();
  };

  const setStatus = async (task: Task, status: string) => {
    await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }).catch(() => {});
    load();
  };

  const remove = async (task: Task) => {
    await fetch(`/api/tasks/${task.id}`, { method: "DELETE" }).catch(() => {});
    pushToast({ title: "Task deleted", tone: "info" });
    load();
  };

  const filtered = useMemo(() => {
    let list = tasks.filter((t) => {
      if (search && !t.title.toLowerCase().includes(search.toLowerCase()) && !t.description.toLowerCase().includes(search.toLowerCase())) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      return true;
    });
    list = [...list].sort((a, b) => {
      if (sort === "priority") return (PRIORITY_WEIGHT[b.priority] ?? 2) - (PRIORITY_WEIGHT[a.priority] ?? 2);
      if (sort === "due") return new Date(a.dueAt ?? "2999").getTime() - new Date(b.dueAt ?? "2999").getTime();
      if (sort === "created") return new Date(b.createdAt ?? 0).getTime() - new Date(a.createdAt ?? 0).getTime();
      return a.title.localeCompare(b.title);
    });
    return list;
  }, [tasks, search, priorityFilter, sort]);

  const overdueCount = tasks.filter((t) => isOverdue(t.dueAt, t.status)).length;

  if (loading) return <Spinner label="Loading tasks…" />;

  return (
    <div className="animate-rise space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Tasks</h1>
          <p className="mt-1 text-sm text-muted">
            {tasks.filter((t) => t.status !== "completed").length} open · {overdueCount} overdue · drag cards between columns to update status.
          </p>
        </div>
        <Button variant="primary" onClick={() => { setEditing(null); setFormOpen(true); }}>
          <Plus size={14} /> New task
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 sm:max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks…" className="pl-9" />
        </div>
        <Select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="w-36">
          <option value="all">All priorities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value)} className="w-40">
          <option value="priority">Sort: priority</option>
          <option value="due">Sort: due date</option>
          <option value="created">Sort: newest</option>
          <option value="title">Sort: title</option>
        </Select>
        <div className="ml-auto flex gap-1 rounded-lg border border-line bg-surface p-0.5">
          <button onClick={() => setView("board")} className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs", view === "board" ? "bg-surface-2 text-ink" : "text-faint")} aria-label="Board view">
            <LayoutGrid size={13} /> Board
          </button>
          <button onClick={() => setView("list")} className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs", view === "list" ? "bg-surface-2 text-ink" : "text-faint")} aria-label="List view">
            <List size={13} /> List
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<CheckSquare size={18} />}
          title="No tasks match"
          detail="Create your first task, or capture a document in the Inbox and let LOOP extract the work for you."
          action={<Button variant="primary" size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus size={13} /> New task</Button>}
        />
      ) : view === "board" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {COLUMNS.map((col) => {
            const colTasks = filtered.filter((t) => t.status === col.key);
            return (
              <div
                key={col.key}
                onDragOver={(e) => { e.preventDefault(); setDropCol(col.key); }}
                onDragLeave={() => setDropCol(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData("text/task-id");
                  const task = tasks.find((t) => t.id === id);
                  if (task && task.status !== col.key) setStatus(task, col.key);
                  setDropCol(null);
                }}
                className={cn("min-h-40 rounded-xl border border-line bg-bg-elev/50 p-2 transition-colors", dropCol === col.key && "drop-target")}
              >
                <div className="flex items-center gap-2 px-2 pb-2 pt-1">
                  <span className="text-faint">{col.icon}</span>
                  <span className="text-xs font-semibold">{col.label}</span>
                  <span className="ml-auto rounded-full bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-muted">{colTasks.length}</span>
                </div>
                <div className="space-y-2">
                  {colTasks.map((t) => (
                    <TaskCard key={t.id} task={t} compact onEdit={(task) => { setEditing(task); setFormOpen(true); }} onStatusChange={setStatus} onDelete={remove} />
                  ))}
                  {colTasks.length === 0 && <p className="px-2 py-6 text-center text-[11px] text-faint">Drop tasks here</p>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((t) => (
            <TaskCard key={t.id} task={t} onEdit={(task) => { setEditing(task); setFormOpen(true); }} onStatusChange={setStatus} onDelete={remove} />
          ))}
        </div>
      )}

      <TaskForm
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditing(null); }}
        initial={editing}
        tasks={tasks}
        onSave={save}
      />
    </div>
  );
}
