"use client";

import { useEffect, useState } from "react";
import {
  AreaChart, Area, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Cell,
} from "recharts";
import { CheckCircle2, AlertTriangle, Clock, Handshake, Zap, TrendingUp } from "lucide-react";
import { Card, SectionTitle, Spinner, EmptyState } from "@/components/ui";
import { formatDuration } from "@/lib/utils";

type Insights = {
  stats: {
    total: number; completed: number; open: number; overdue: number;
    completionRate: number; estimatedMinutesDone: number; missedCommitments: number;
    automationRuns: number; automationSuccess: number; automationFailed: number;
  };
  trend: Array<{ day: string; completed: number; created: number }>;
  workload: Array<{ day: string; tasks: number }>;
  byPriority: Array<{ priority: string; open: number; done: number }>;
};

const chartColors = {
  grid: "rgba(140,140,150,0.15)",
  tick: "#8b8b93",
  accent: "#818cf8",
  accentSoft: "rgba(129,140,248,0.25)",
  amber: "#fbbf24",
  emerald: "#34d399",
};

export default function InsightsPage() {
  const [data, setData] = useState<Insights | null>(null);

  useEffect(() => {
    fetch("/api/insights")
      .then((r) => r.json())
      .then(setData)
      .catch(() => {});
  }, []);

  if (!data) return <Spinner label="Loading insights…" />;

  const { stats, trend, workload, byPriority } = data;

  if (stats.total === 0) {
    return (
      <div className="animate-rise space-y-5">
        <h1 className="text-2xl font-semibold tracking-tight">Insights</h1>
        <EmptyState
          icon={<TrendingUp size={18} />}
          title="No data yet"
          detail="Insights are derived from your actual tasks, commitments and automations. Create tasks or capture a document to see trends."
        />
      </div>
    );
  }

  return (
    <div className="animate-rise space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Insights</h1>
        <p className="mt-1 text-sm text-muted">Derived from your real data — no arbitrary productivity scores.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={<CheckCircle2 size={15} />} label="Completion rate" value={`${stats.completionRate}%`} sub={`${stats.completed} of ${stats.total} tasks`} tone="text-emerald-400" />
        <StatCard icon={<AlertTriangle size={15} />} label="Overdue now" value={stats.overdue} sub="open past due date" tone={stats.overdue > 0 ? "text-red-300" : "text-faint"} />
        <StatCard icon={<Clock size={15} />} label="Estimated time done" value={formatDuration(stats.estimatedMinutesDone)} sub="sum of estimates, completed tasks" tone="text-accent" />
        <StatCard icon={<Handshake size={15} />} label="Missed commitments" value={stats.missedCommitments} sub="currently overdue" tone={stats.missedCommitments > 0 ? "text-amber-300" : "text-faint"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <SectionTitle>Completed vs created — last 14 days</SectionTitle>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                <CartesianGrid stroke={chartColors.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: chartColors.tick, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: chartColors.tick, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                <Area type="monotone" dataKey="completed" stroke={chartColors.accent} fill={chartColors.accentSoft} strokeWidth={2} name="Completed" />
                <Area type="monotone" dataKey="created" stroke={chartColors.amber} fill="transparent" strokeWidth={1.5} strokeDasharray="4 3" name="Created" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-4">
          <SectionTitle>Upcoming workload — next 7 days</SectionTitle>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={workload} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                <CartesianGrid stroke={chartColors.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: chartColors.tick, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: chartColors.tick, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="tasks" radius={[4, 4, 0, 0]} name="Tasks due">
                  {workload.map((w, i) => (
                    <Cell key={i} fill={i === 0 ? chartColors.amber : chartColors.accent} fillOpacity={i === 0 ? 0.9 : 0.55} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-[11px] text-faint">Amber = today. A spike means you should protect focus time or renegotiate deadlines.</p>
        </Card>

        <Card className="p-4">
          <SectionTitle>Tasks by priority</SectionTitle>
          <div className="space-y-3">
            {byPriority.map((p) => {
              const total = p.open + p.done;
              const pct = total ? Math.round((p.done / total) * 100) : 0;
              return (
                <div key={p.priority}>
                  <div className="flex items-center justify-between text-xs">
                    <span className="capitalize text-muted">{p.priority}</span>
                    <span className="text-faint">{p.done}/{total} done</span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="p-4">
          <SectionTitle>Automation usage</SectionTitle>
          <div className="flex items-center gap-4">
            <div className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-accent/30">
              <div className="text-center">
                <p className="text-xl font-semibold">{stats.automationRuns}</p>
                <p className="text-[10px] text-faint">runs</p>
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <p className="flex items-center gap-2 text-muted"><Zap size={13} className="text-emerald-400" /> {stats.automationSuccess} succeeded</p>
              <p className="flex items-center gap-2 text-muted"><Zap size={13} className="text-red-400" /> {stats.automationFailed} failed</p>
              <p className="text-xs leading-relaxed text-faint">Every run is logged in Automations with its real outcome — nothing is simulated.</p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

function StatCard({ icon, label, value, sub, tone }: { icon: React.ReactNode; label: string; value: string | number; sub: string; tone: string }) {
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">{label}</p>
        <span className={tone}>{icon}</span>
      </div>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-[11px] text-faint">{sub}</p>
    </Card>
  );
}
