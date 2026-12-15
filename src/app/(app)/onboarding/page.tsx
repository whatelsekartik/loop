"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Zap, CheckSquare, ArrowRight, ArrowLeft, Sparkles, CalendarDays } from "lucide-react";
import { Button, Input, Field, Card } from "@/components/ui";
import { LoopMark } from "@/app/page";
import { cn } from "@/lib/utils";

const STEPS = [
  { id: "welcome", label: "Welcome", icon: <Sparkles size={14} /> },
  { id: "hours", label: "Working hours", icon: <Clock size={14} /> },
  { id: "first", label: "First task", icon: <CheckSquare size={14} /> },
  { id: "plan", label: "First plan", icon: <CalendarDays size={14} /> },
];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [workStart, setWorkStart] = useState("09:00");
  const [workEnd, setWorkEnd] = useState("18:00");
  const [taskTitle, setTaskTitle] = useState("");
  const [busy, setBusy] = useState(false);

  const finish = async () => {
    setBusy(true);
    await fetch("/api/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ workStart, workEnd, onboarded: true }),
    }).catch(() => {});
    setBusy(false);
    router.replace("/today");
  };

  const next = async () => {
    if (step === 2 && taskTitle.trim()) {
      await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: taskTitle.trim(), priority: "high", estimatedMinutes: 45 }),
      }).catch(() => {});
    }
    if (step === 3) {
      await fetch("/api/plan/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch(() => {});
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg p-4">
      <div className="w-full max-w-lg">
        <div className="mb-6 flex items-center gap-2.5">
          <LoopMark size={30} />
          <div>
            <p className="text-lg font-semibold tracking-tight">Welcome to LOOP</p>
            <p className="text-xs text-faint">Close the loop on everything that matters.</p>
          </div>
        </div>

        {/* stepper */}
        <div className="mb-6 flex gap-1.5">
          {STEPS.map((s, i) => (
            <div key={s.id} className="flex-1">
              <div className={cn("h-1 rounded-full transition-colors", i <= step ? "bg-accent" : "bg-surface-2")} />
              <p className={cn("mt-1.5 flex items-center gap-1 text-[11px]", i === step ? "text-ink" : "text-faint")}>
                {s.icon} {s.label}
              </p>
            </div>
          ))}
        </div>

        <Card className="p-6">
          {step === 0 && (
            <div className="animate-rise">
              <h2 className="text-base font-semibold">Your personal execution system</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                LOOP connects your information, tasks, schedules and commitments into one loop:
                capture → understand → extract → plan → automate → track.
              </p>
              <ul className="mt-4 space-y-2 text-sm text-muted">
                <li className="flex gap-2"><Zap size={14} className="mt-0.5 shrink-0 text-accent" /> Capture emails, notes and PDFs — LOOP finds the work inside.</li>
                <li className="flex gap-2"><CheckSquare size={14} className="mt-0.5 shrink-0 text-accent" /> Every extracted item needs your approval before it counts.</li>
                <li className="flex gap-2"><CalendarDays size={14} className="mt-0.5 shrink-0 text-accent" /> Get a realistic daily plan that explains its own reasoning.</li>
              </ul>
              <p className="mt-4 rounded-lg border border-line bg-surface p-3 text-xs leading-relaxed text-faint">
                We've loaded realistic demo data so you can explore immediately. It's clearly marked and removable anytime in Settings.
              </p>
            </div>
          )}

          {step === 1 && (
            <div className="animate-rise">
              <h2 className="text-base font-semibold">When do you work?</h2>
              <p className="mt-2 text-sm text-muted">The planner builds your day inside these hours and protects your calendar events.</p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <Field label="Work starts"><Input type="time" value={workStart} onChange={(e) => setWorkStart(e.target.value)} /></Field>
                <Field label="Work ends"><Input type="time" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} /></Field>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="animate-rise">
              <h2 className="text-base font-semibold">Create your first task</h2>
              <p className="mt-2 text-sm text-muted">Optional — you can skip this. Or capture a document in the Inbox and let LOOP extract tasks for you.</p>
              <div className="mt-4">
                <Field label="Task title">
                  <Input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="e.g. Review the Q3 report" autoFocus />
                </Field>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="animate-rise">
              <h2 className="text-base font-semibold">Generate your first plan</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                LOOP will order your open tasks by deadline and priority, fit them around your calendar, insert breaks, and explain why each block is where it is.
              </p>
              <p className="mt-3 text-xs text-faint">Locked focus periods are always preserved — regeneration never silently overwrites your schedule.</p>
            </div>
          )}

          <div className="mt-6 flex items-center justify-between">
            <div className="flex gap-2">
              {step > 0 && (
                <Button variant="ghost" size="sm" onClick={() => setStep((s) => s - 1)}>
                  <ArrowLeft size={13} /> Back
                </Button>
              )}
              <button onClick={finish} className="text-xs text-faint hover:text-muted">Skip setup</button>
            </div>
            {step < STEPS.length - 1 ? (
              <Button variant="primary" size="sm" onClick={next}>
                Continue <ArrowRight size={13} />
              </Button>
            ) : (
              <Button variant="primary" size="sm" onClick={finish} loading={busy}>
                <Zap size={13} /> Generate plan & enter LOOP
              </Button>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
