import { eq, and, desc, asc, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  users, profiles, tasks, documents, extractedItems, commitments,
  calendarEvents, timeBlocks, workflows, workflowExecutions, aiMessages,
  reminders, integrations,
} from "@/db/schema";
import {
  hashPassword, verifyPassword, createSession, destroySession,
  getCurrentUser, getProfile,
} from "@/lib/auth";
import {
  extractFromText, generateDailyPlan, assistantRespond, evaluateWorkflow,
} from "@/lib/engine";
import { seedDemoData, clearDemoData } from "@/lib/seed";
import {
  toISODate, todayISO, addDays, startOfDay, timeToMinutes, minutesToTime,
  isOverdue, isDueToday, isDueSoon,
} from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ path: string[] }> };

const json = (data: unknown, status = 200) => Response.json(data, { status });

async function body(req: Request) {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.includes("application/json")) return {};
  try {
    return await req.json();
  } catch {
    return {};
  }
}

async function userOr401() {
  const user = await getCurrentUser();
  if (!user) return null;
  return user;
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

async function applyEffects(userId: string, effects: Array<{ type: string; payload: Record<string, unknown> }>) {
  const notes: string[] = [];
  for (const e of effects) {
    if (e.type === "reminder") {
      await db.insert(reminders).values({
        userId,
        title: String(e.payload.title ?? "Notification"),
        body: String(e.payload.body ?? ""),
        kind: "automation",
      });
      notes.push("notification created");
    } else if (e.type === "create_task") {
      await db.insert(tasks).values({
        userId,
        title: String(e.payload.title ?? "Follow-up task"),
        priority: String(e.payload.priority ?? "medium"),
        estimatedMinutes: 30,
      });
      notes.push("task created");
    } else if (e.type === "briefing") {
      const open = await db.select().from(tasks).where(eq(tasks.userId, userId));
      const overdue = open.filter((t) => isOverdue(t.dueAt, t.status));
      const dueToday = open.filter((t) => isDueToday(t.dueAt) && t.status !== "completed");
      const content = [
        `# ${String(e.payload.title ?? "Briefing")} — ${new Date().toLocaleDateString()}`,
        "",
        `Open tasks: ${open.filter((t) => t.status !== "completed").length}`,
        `Overdue: ${overdue.length}`,
        `Due today: ${dueToday.length}`,
        "",
        "## Overdue",
        ...overdue.map((t) => `- ${t.title}`),
        "",
        "## Due today",
        ...dueToday.map((t) => `- ${t.title}`),
      ].join("\n");
      await db.insert(documents).values({
        userId,
        title: String(e.payload.title ?? "Briefing"),
        kind: "note",
        content,
        status: "ready",
      });
      notes.push("briefing document generated");
    } else if (e.type === "generate_plan") {
      await generatePlanForUser(userId, todayISO());
      notes.push("daily plan generated");
    } else if (e.type === "reschedule_overdue") {
      const open = await db.select().from(tasks).where(eq(tasks.userId, userId));
      const overdue = open.filter((t) => isOverdue(t.dueAt, t.status));
      const todayEnd = new Date();
      todayEnd.setHours(17, 0, 0, 0);
      for (const t of overdue) {
        await db.update(tasks).set({ dueAt: todayEnd, updatedAt: new Date() }).where(eq(tasks.id, t.id));
      }
      notes.push(`${overdue.length} overdue tasks rescheduled`);
    } else if (e.type === "create_commitment") {
      await db.insert(commitments).values({
        userId,
        title: String(e.payload.title ?? "Follow-up commitment"),
        direction: "mine",
        status: "open",
      });
      notes.push("commitment created");
    } else if (e.type === "extract_deadlines") {
      const docs = await db.select().from(documents).where(eq(documents.userId, userId)).orderBy(desc(documents.createdAt)).limit(5);
      let n = 0;
      for (const d of docs) {
        if (!d.content) continue;
        const cands = extractFromText(d.content);
        for (const c of cands.filter((x) => x.kind === "deadline" || x.kind === "task")) {
          await db.insert(extractedItems).values({
            userId, documentId: d.id, kind: c.kind, title: c.title, detail: c.detail,
            dueAt: c.dueAt ? new Date(c.dueAt) : null, person: c.person, priority: c.priority,
            confidence: c.confidence, needsReview: c.needsReview, sourceSnippet: c.sourceSnippet,
          });
          n++;
        }
      }
      notes.push(`${n} items extracted from recent documents`);
    }
  }
  return notes;
}

async function generatePlanForUser(userId: string, dateISO: string) {
  const profile = await getProfile(userId);
  const allTasks = await db.select().from(tasks).where(eq(tasks.userId, userId));
  const dayStart = startOfDay(new Date(dateISO + "T00:00:00"));
  const dayEnd = addDays(dayStart, 1);
  const events = await db
    .select()
    .from(calendarEvents)
    .where(and(eq(calendarEvents.userId, userId), gte(calendarEvents.startAt, dayStart), lte(calendarEvents.startAt, dayEnd)));

  const existing = await db.select().from(timeBlocks).where(and(eq(timeBlocks.userId, userId), eq(timeBlocks.date, dateISO)));
  const locked = existing.filter((b) => b.locked);

  const taskTitle = (id: string | null) => allTasks.find((t) => t.id === id)?.title ?? "Locked block";
  const obstacles = [
    ...events.map((e) => ({ title: e.title, startAt: e.startAt.toISOString(), endAt: e.endAt.toISOString() })),
    ...locked.map((b) => ({
      title: taskTitle(b.taskId),
      startAt: new Date(`${dateISO}T${b.startTime}:00`).toISOString(),
      endAt: new Date(`${dateISO}T${b.endTime}:00`).toISOString(),
    })),
  ];

  const blocks = generateDailyPlan(
    allTasks.map((t) => ({
      id: t.id, title: t.title, priority: t.priority, status: t.status,
      estimatedMinutes: t.estimatedMinutes, dueAt: t.dueAt?.toISOString() ?? null,
      dependsOnTaskId: t.dependsOnTaskId,
    })),
    obstacles,
    profile.workStart,
    profile.workEnd,
    profile.focusMinutes,
    profile.breakMinutes,
    dateISO,
  );

  await db.delete(timeBlocks).where(and(eq(timeBlocks.userId, userId), eq(timeBlocks.date, dateISO), eq(timeBlocks.locked, false)));
  const inserted = [];
  for (const b of blocks) {
    const [row] = await db.insert(timeBlocks).values({
      userId, taskId: b.taskId, date: b.date, startTime: b.startTime, endTime: b.endTime,
      kind: b.kind, reason: b.reason,
    }).returning();
    inserted.push(row);
  }
  return { blocks: [...locked, ...inserted], hadExisting: existing.length > 0, keptLocked: locked.length };
}

/* ------------------------------------------------------------------ */
/*  GET                                                                */
/* ------------------------------------------------------------------ */

export async function GET(req: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const seg = path.join("/");

  if (seg === "auth/me") {
    const user = await userOr401();
    if (!user) return json({ user: null }, 401);
    const profile = await getProfile(user.id);
    return json({ user: { id: user.id, email: user.email, name: user.name }, profile });
  }

  const user = await userOr401();
  if (!user) return json({ error: "Unauthorized" }, 401);
  const uid = user.id;

  if (seg === "overview") {
    const profile = await getProfile(uid);
    const allTasks = await db.select().from(tasks).where(eq(tasks.userId, uid)).orderBy(desc(tasks.createdAt));
    const allCommitments = await db.select().from(commitments).where(eq(commitments.userId, uid)).orderBy(desc(commitments.createdAt));
    const today = todayISO();
    const dayStart = startOfDay(new Date());
    const dayEnd = addDays(dayStart, 1);
    const events = await db.select().from(calendarEvents).where(and(eq(calendarEvents.userId, uid), gte(calendarEvents.startAt, dayStart), lte(calendarEvents.startAt, dayEnd))).orderBy(asc(calendarEvents.startAt));
    const blocks = await db.select().from(timeBlocks).where(and(eq(timeBlocks.userId, uid), eq(timeBlocks.date, today))).orderBy(asc(timeBlocks.startTime));
    const open = allTasks.filter((t) => t.status !== "completed");
    const overdue = open.filter((t) => isOverdue(t.dueAt, t.status));
    const dueToday = open.filter((t) => isDueToday(t.dueAt));
    const dueSoon = open.filter((t) => isDueSoon(t.dueAt, 3));
    const openCommitments = allCommitments.filter((c) => c.status === "open" || c.status === "waiting" || c.status === "overdue");
    const focusMinutes = blocks.filter((b) => b.kind === "focus" || b.kind === "admin").reduce((s, b) => s + (timeToMinutes(b.endTime) - timeToMinutes(b.startTime)), 0);
    const workMinutes = timeToMinutes(profile.workEnd) - timeToMinutes(profile.workStart);
    const eventMinutes = events.reduce((s, e) => s + (new Date(e.endAt).getTime() - new Date(e.startAt).getTime()) / 60000, 0);
    const availableFocus = Math.max(0, workMinutes - eventMinutes - focusMinutes);

    const suggestions: Array<{ title: string; detail: string; action: string }> = [];
    if (overdue.length) suggestions.push({ title: `${overdue.length} overdue task${overdue.length > 1 ? "s" : ""}`, detail: "Clear the backlog first — overdue work compounds.", action: "reschedule_overdue" });
    if (openCommitments.some((c) => c.status === "overdue")) suggestions.push({ title: "Overdue commitments need a nudge", detail: "Follow up today before they escalate.", action: "open_followups" });
    const waiting = open.filter((t) => t.waitingOn || t.status === "blocked");
    if (waiting.length) suggestions.push({ title: `${waiting.length} task${waiting.length > 1 ? "s" : ""} waiting on someone`, detail: "Send a short chase message to unblock your day.", action: "open_followups" });
    if (dueSoon.length > 3) suggestions.push({ title: "Heavy deadline load this week", detail: "Consider protecting focus time in the Planner.", action: "open_planner" });
    if (!blocks.length && open.length) suggestions.push({ title: "No plan for today yet", detail: "Generate an execution plan to structure your day.", action: "generate_plan" });
    if (!suggestions.length) suggestions.push({ title: "Day looks clear", detail: "Use the space for deep work or planning ahead.", action: "open_tasks" });

    return json({
      user: { name: user.name, email: user.email },
      profile,
      stats: {
        open: open.length,
        overdue: overdue.length,
        dueToday: dueToday.length,
        dueSoon: dueSoon.length,
        completed: allTasks.filter((t) => t.status === "completed").length,
        openCommitments: openCommitments.length,
        availableFocus,
        plannedMinutes: focusMinutes,
      },
      tasks: allTasks,
      commitments: allCommitments,
      events,
      blocks,
      suggestions,
    });
  }

  if (seg === "tasks") {
    const rows = await db.select().from(tasks).where(eq(tasks.userId, uid)).orderBy(desc(tasks.createdAt));
    return json({ tasks: rows });
  }

  if (seg === "documents") {
    const rows = await db.select().from(documents).where(eq(documents.userId, uid)).orderBy(desc(documents.createdAt));
    const items = await db.select().from(extractedItems).where(eq(extractedItems.userId, uid)).orderBy(desc(extractedItems.createdAt));
    return json({ documents: rows, extractedItems: items });
  }

  if (seg === "commitments") {
    const rows = await db.select().from(commitments).where(eq(commitments.userId, uid)).orderBy(desc(commitments.createdAt));
    return json({ commitments: rows });
  }

  if (seg === "events") {
    const rows = await db.select().from(calendarEvents).where(eq(calendarEvents.userId, uid)).orderBy(asc(calendarEvents.startAt));
    return json({ events: rows });
  }

  if (seg === "plan") {
    const date = url.searchParams.get("date") ?? todayISO();
    const rows = await db.select().from(timeBlocks).where(and(eq(timeBlocks.userId, uid), eq(timeBlocks.date, date))).orderBy(asc(timeBlocks.startTime));
    const allTasks = await db.select().from(tasks).where(eq(tasks.userId, uid));
    const dayStart = startOfDay(new Date(date + "T00:00:00"));
    const dayEnd = addDays(dayStart, 1);
    const events = await db.select().from(calendarEvents).where(and(eq(calendarEvents.userId, uid), gte(calendarEvents.startAt, dayStart), lte(calendarEvents.startAt, dayEnd))).orderBy(asc(calendarEvents.startAt));
    return json({ blocks: rows, tasks: allTasks, events, date });
  }

  if (seg === "workflows") {
    const rows = await db.select().from(workflows).where(eq(workflows.userId, uid)).orderBy(desc(workflows.createdAt));
    const execs = await db.select().from(workflowExecutions).where(eq(workflowExecutions.userId, uid)).orderBy(desc(workflowExecutions.startedAt)).limit(50);
    return json({ workflows: rows, executions: execs });
  }

  if (seg === "insights") {
    const allTasks = await db.select().from(tasks).where(eq(tasks.userId, uid));
    const allCommitments = await db.select().from(commitments).where(eq(commitments.userId, uid));
    const execs = await db.select().from(workflowExecutions).where(eq(workflowExecutions.userId, uid));
    const open = allTasks.filter((t) => t.status !== "completed");
    const completed = allTasks.filter((t) => t.status === "completed");
    const overdue = open.filter((t) => isOverdue(t.dueAt, t.status));
    const completionRate = allTasks.length ? Math.round((completed.length / allTasks.length) * 100) : 0;

    const trend: Array<{ day: string; completed: number; created: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = addDays(startOfDay(new Date()), -i);
      const next = addDays(d, 1);
      trend.push({
        day: d.toLocaleDateString(undefined, { weekday: "short" }),
        completed: completed.filter((t) => t.completedAt && new Date(t.completedAt) >= d && new Date(t.completedAt) < next).length,
        created: allTasks.filter((t) => new Date(t.createdAt) >= d && new Date(t.createdAt) < next).length,
      });
    }

    const workload: Array<{ day: string; tasks: number }> = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(startOfDay(new Date()), i);
      const next = addDays(d, 1);
      workload.push({
        day: d.toLocaleDateString(undefined, { weekday: "short" }),
        tasks: open.filter((t) => t.dueAt && new Date(t.dueAt) >= d && new Date(t.dueAt) < next).length,
      });
    }

    const estTotal = completed.reduce((s, t) => s + (t.estimatedMinutes || 0), 0);
    const byPriority = ["critical", "high", "medium", "low"].map((p) => ({
      priority: p,
      open: open.filter((t) => t.priority === p).length,
      done: completed.filter((t) => t.priority === p).length,
    }));
    const missedCommitments = allCommitments.filter((c) => c.status === "overdue").length;

    return json({
      stats: {
        total: allTasks.length,
        completed: completed.length,
        open: open.length,
        overdue: overdue.length,
        completionRate,
        estimatedMinutesDone: estTotal,
        missedCommitments,
        automationRuns: execs.length,
        automationSuccess: execs.filter((e) => e.status === "success").length,
        automationFailed: execs.filter((e) => e.status === "failed").length,
      },
      trend,
      workload,
      byPriority,
    });
  }

  if (seg === "settings") {
    const profile = await getProfile(uid);
    const rows = await db.select().from(integrations).where(eq(integrations.userId, uid));
    return json({ profile, integrations: rows, user: { name: user.name, email: user.email } });
  }

  if (seg === "assistant/history") {
    const rows = await db.select().from(aiMessages).where(eq(aiMessages.userId, uid)).orderBy(asc(aiMessages.createdAt)).limit(60);
    return json({ messages: rows });
  }

  if (seg === "reminders") {
    const rows = await db.select().from(reminders).where(eq(reminders.userId, uid)).orderBy(desc(reminders.createdAt)).limit(30);
    return json({ reminders: rows });
  }

  return json({ error: "Not found" }, 404);
}

/* ------------------------------------------------------------------ */
/*  POST                                                               */
/* ------------------------------------------------------------------ */

export async function POST(req: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  const seg = path.join("/");
  const data = await body(req);

  if (seg === "auth/signup") {
    const email = String(data.email ?? "").trim().toLowerCase();
    const password = String(data.password ?? "");
    const name = String(data.name ?? "").trim();
    if (!email.includes("@") || password.length < 6) return json({ error: "Enter a valid email and a password of at least 6 characters." }, 400);
    const existing = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existing.length) return json({ error: "An account with this email already exists." }, 409);
    const [created] = await db.insert(users).values({ email, passwordHash: hashPassword(password), name: name || email.split("@")[0] }).returning();
    await db.insert(profiles).values({ userId: created.id });
    await createSession(created.id);
    await seedDemoData(created.id);
    return json({ user: { id: created.id, email: created.email, name: created.name }, seeded: true });
  }

  if (seg === "auth/login") {
    const email = String(data.email ?? "").trim().toLowerCase();
    const password = String(data.password ?? "");
    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (!rows[0] || !verifyPassword(password, rows[0].passwordHash)) return json({ error: "Invalid email or password." }, 401);
    await createSession(rows[0].id);
    const profile = await getProfile(rows[0].id);
    return json({ user: { id: rows[0].id, email: rows[0].email, name: rows[0].name }, profile });
  }

  if (seg === "auth/demo") {
    const email = "demo@loop.app";
    let rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    let demoUser = rows[0];
    if (!demoUser) {
      const [created] = await db.insert(users).values({
        email,
        passwordHash: hashPassword("demo1234"),
        name: "Demo User",
      }).returning();
      await db.insert(profiles).values({ userId: created.id, onboarded: true });
      demoUser = created;
    }
    await seedDemoData(demoUser.id);
    await createSession(demoUser.id);
    const profile = await getProfile(demoUser.id);
    return json({ user: { id: demoUser.id, email: demoUser.email, name: demoUser.name }, profile, demo: true });
  }

  if (seg === "auth/logout") {
    await destroySession();
    return json({ ok: true });
  }

  const user = await userOr401();
  if (!user) return json({ error: "Unauthorized" }, 401);
  const uid = user.id;

  if (seg === "tasks") {
    const title = String(data.title ?? "").trim();
    if (!title) return json({ error: "Title is required." }, 400);
    const [row] = await db.insert(tasks).values({
      userId: uid,
      title,
      description: String(data.description ?? ""),
      priority: String(data.priority ?? "medium"),
      status: String(data.status ?? "not_started"),
      category: String(data.category ?? "General"),
      tags: Array.isArray(data.tags) ? data.tags : [],
      estimatedMinutes: Number(data.estimatedMinutes ?? 30),
      dueAt: data.dueAt ? new Date(data.dueAt) : null,
      reminderMinutes: Number(data.reminderMinutes ?? 60),
      blockedReason: String(data.blockedReason ?? ""),
      waitingOn: String(data.waitingOn ?? ""),
      dependsOnTaskId: data.dependsOnTaskId ?? null,
      sourceDocumentId: data.sourceDocumentId ?? null,
    }).returning();
    return json({ task: row }, 201);
  }

  if (seg === "documents") {
    const title = String(data.title ?? "").trim() || "Untitled capture";
    const content = String(data.content ?? "");
    if (!content.trim()) return json({ error: "Content is required." }, 400);
    const [row] = await db.insert(documents).values({
      userId: uid, title, kind: String(data.kind ?? "note"), content, status: "ready",
    }).returning();
    const candidates = extractFromText(content);
    for (const c of candidates) {
      await db.insert(extractedItems).values({
        userId: uid, documentId: row.id, kind: c.kind, title: c.title, detail: c.detail,
        dueAt: c.dueAt ? new Date(c.dueAt) : null, person: c.person, priority: c.priority,
        confidence: c.confidence, needsReview: c.needsReview, sourceSnippet: c.sourceSnippet,
      });
    }
    return json({ document: row, extracted: candidates.length }, 201);
  }

  if (seg === "documents/upload") {
    const form = await req.formData();
    const file = form.get("file") as File | null;
    if (!file) return json({ error: "No file provided." }, 400);
    const MAX = 10 * 1024 * 1024;
    if (file.size > MAX) return json({ error: "File exceeds 10 MB limit." }, 400);
    const allowed = ["application/pdf", "image/png", "image/jpeg", "image/webp", "text/plain", "text/markdown"];
    if (!allowed.includes(file.type)) return json({ error: `Unsupported file type: ${file.type || "unknown"}.` }, 400);

    const buffer = Buffer.from(await file.arrayBuffer());
    let content = "";
    let dataUrl = "";
    if (file.type === "application/pdf") {
      try {
        const { PDFParse } = await import("pdf-parse");
        const parser = new PDFParse({ data: buffer });
        const parsed = await parser.getText();
        content = parsed.text ?? "";
        await parser.destroy();
      } catch (e) {
        console.error("PDF parse failed:", e instanceof Error ? e.message : e);
        return json({ error: "Could not extract text from this PDF. It may be scanned — try pasting the text instead." }, 422);
      }
    } else if (file.type.startsWith("image/")) {
      dataUrl = `data:${file.type};base64,${buffer.toString("base64")}`;
      content = String(form.get("transcript") ?? "");
    } else {
      content = buffer.toString("utf-8");
    }

    const [row] = await db.insert(documents).values({
      userId: uid,
      title: file.name.replace(/\.[^.]+$/, ""),
      kind: file.type === "application/pdf" ? "pdf" : file.type.startsWith("image/") ? "image" : "note",
      content,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type,
      dataUrl,
      status: content ? "ready" : "processing",
    }).returning();

    let extracted = 0;
    if (content.trim()) {
      const candidates = extractFromText(content);
      for (const c of candidates) {
        await db.insert(extractedItems).values({
          userId: uid, documentId: row.id, kind: c.kind, title: c.title, detail: c.detail,
          dueAt: c.dueAt ? new Date(c.dueAt) : null, person: c.person, priority: c.priority,
          confidence: c.confidence, needsReview: c.needsReview, sourceSnippet: c.sourceSnippet,
        });
        extracted++;
      }
    }
    return json({ document: row, extracted }, 201);
  }

  if (seg.startsWith("documents/") && seg.endsWith("/extract")) {
    const id = seg.split("/")[1];
    const rows = await db.select().from(documents).where(and(eq(documents.id, id), eq(documents.userId, uid))).limit(1);
    if (!rows[0]) return json({ error: "Document not found." }, 404);
    const candidates = extractFromText(rows[0].content);
    for (const c of candidates) {
      await db.insert(extractedItems).values({
        userId: uid, documentId: id, kind: c.kind, title: c.title, detail: c.detail,
        dueAt: c.dueAt ? new Date(c.dueAt) : null, person: c.person, priority: c.priority,
        confidence: c.confidence, needsReview: c.needsReview, sourceSnippet: c.sourceSnippet,
      });
    }
    return json({ extracted: candidates.length });
  }

  if (seg.startsWith("extracted/") && seg.endsWith("/approve")) {
    const id = seg.split("/")[1];
    const rows = await db.select().from(extractedItems).where(and(eq(extractedItems.id, id), eq(extractedItems.userId, uid))).limit(1);
    if (!rows[0]) return json({ error: "Item not found." }, 404);
    const item = rows[0];
    await db.update(extractedItems).set({ status: "approved" }).where(eq(extractedItems.id, id));
    let created: Record<string, unknown> | null = null;
    if (item.kind === "task" || item.kind === "deadline") {
      const [t] = await db.insert(tasks).values({
        userId: uid, title: item.title.replace(/^Deadline:\s*/, ""), description: item.detail,
        priority: item.priority, estimatedMinutes: 45, dueAt: item.dueAt,
        sourceDocumentId: item.documentId,
      }).returning();
      created = { type: "task", id: t.id, title: t.title };
    } else if (item.kind === "commitment") {
      const [c] = await db.insert(commitments).values({
        userId: uid, title: item.title, detail: item.detail, responsiblePerson: item.person || "You",
        direction: "mine", status: "open", dueAt: item.dueAt, sourceDocumentId: item.documentId,
      }).returning();
      created = { type: "commitment", id: c.id, title: c.title };
    } else if (item.kind === "event") {
      const start = item.dueAt ?? new Date();
      const end = new Date(start.getTime() + 30 * 60000);
      const [e] = await db.insert(calendarEvents).values({
        userId: uid, title: item.title, startAt: start, endAt: end, kind: "meeting",
      }).returning();
      created = { type: "event", id: e.id, title: e.title };
    }
    return json({ ok: true, created });
  }

  if (seg.startsWith("extracted/") && seg.endsWith("/reject")) {
    const id = seg.split("/")[1];
    await db.update(extractedItems).set({ status: "rejected" }).where(and(eq(extractedItems.id, id), eq(extractedItems.userId, uid)));
    return json({ ok: true });
  }

  if (seg === "commitments") {
    const title = String(data.title ?? "").trim();
    if (!title) return json({ error: "Title is required." }, 400);
    const [row] = await db.insert(commitments).values({
      userId: uid,
      title,
      detail: String(data.detail ?? ""),
      responsiblePerson: String(data.responsiblePerson ?? "You"),
      direction: String(data.direction ?? "mine"),
      status: String(data.status ?? "open"),
      dueAt: data.dueAt ? new Date(data.dueAt) : null,
      followUpAt: data.followUpAt ? new Date(data.followUpAt) : null,
      sourceDocumentId: data.sourceDocumentId ?? null,
      relatedTaskId: data.relatedTaskId ?? null,
    }).returning();
    return json({ commitment: row }, 201);
  }

  if (seg === "events") {
    const title = String(data.title ?? "").trim();
    if (!title || !data.startAt || !data.endAt) return json({ error: "Title, start and end are required." }, 400);
    const [row] = await db.insert(calendarEvents).values({
      userId: uid, title, startAt: new Date(data.startAt), endAt: new Date(data.endAt),
      kind: String(data.kind ?? "meeting"),
    }).returning();
    return json({ event: row }, 201);
  }

  if (seg === "plan/generate") {
    const date = String(data.date ?? todayISO());
    const result = await generatePlanForUser(uid, date);
    return json({ ...result, date });
  }

  if (seg === "plan/move") {
    const blockId = String(data.blockId ?? "");
    const startTime = String(data.startTime ?? "");
    const date = String(data.date ?? todayISO());
    if (!blockId || !startTime) return json({ error: "blockId and startTime required." }, 400);
    const rows = await db.select().from(timeBlocks).where(and(eq(timeBlocks.id, blockId), eq(timeBlocks.userId, uid))).limit(1);
    if (!rows[0]) return json({ error: "Block not found." }, 404);
    const dur = timeToMinutes(rows[0].endTime) - timeToMinutes(rows[0].startTime);
    await db.update(timeBlocks).set({ startTime, endTime: minutesToTime(timeToMinutes(startTime) + dur), date }).where(eq(timeBlocks.id, blockId));
    return json({ ok: true });
  }

  if (seg === "plan/block") {
    const taskId = data.taskId ? String(data.taskId) : null;
    const date = String(data.date ?? todayISO());
    const startTime = String(data.startTime ?? "09:00");
    const endTime = String(data.endTime ?? "10:00");
    if (!startTime || !endTime) return json({ error: "startTime and endTime required." }, 400);
    const [row] = await db.insert(timeBlocks).values({
      userId: uid, taskId, date, startTime, endTime,
      kind: String(data.kind ?? "focus"), reason: String(data.reason ?? "Manually scheduled."),
      locked: Boolean(data.locked ?? false),
    }).returning();
    return json({ block: row }, 201);
  }

  if (seg === "workflows") {
    const name = String(data.name ?? "").trim();
    if (!name) return json({ error: "Name is required." }, 400);
    const [row] = await db.insert(workflows).values({
      userId: uid, name, description: String(data.description ?? ""),
      trigger: data.trigger ?? { type: "manual" },
      conditions: Array.isArray(data.conditions) ? data.conditions : [],
      actions: Array.isArray(data.actions) ? data.actions : [],
      enabled: data.enabled !== false,
    }).returning();
    return json({ workflow: row }, 201);
  }

  if (seg.startsWith("workflows/") && seg.endsWith("/run")) {
    const id = seg.split("/")[1];
    const rows = await db.select().from(workflows).where(and(eq(workflows.id, id), eq(workflows.userId, uid))).limit(1);
    if (!rows[0]) return json({ error: "Workflow not found." }, 404);
    const wf = rows[0];
    const allTasks = await db.select().from(tasks).where(eq(tasks.userId, uid));
    const allCommitments = await db.select().from(commitments).where(eq(commitments.userId, uid));
    const allDocs = await db.select().from(documents).where(eq(documents.userId, uid));
    const result = evaluateWorkflow(
      wf.trigger as Record<string, unknown>,
      (wf.conditions as Array<Record<string, unknown>>) ?? [],
      (wf.actions as Array<Record<string, unknown>>) ?? [],
      {
        tasks: allTasks.map((t) => ({ id: t.id, title: t.title, status: t.status, dueAt: t.dueAt?.toISOString() ?? null, priority: t.priority })),
        commitments: allCommitments.map((c) => ({ id: c.id, title: c.title, status: c.status, dueAt: c.dueAt?.toISOString() ?? null })),
        documents: allDocs.map((d) => ({ id: d.id, title: d.title, kind: d.kind, createdAt: d.createdAt.toISOString() })),
      },
    );
    let notes: string[] = [];
    if (result.status === "success") notes = await applyEffects(uid, result.effects);
    const [exec] = await db.insert(workflowExecutions).values({
      workflowId: wf.id, userId: uid, status: result.status,
      summary: result.summary + (notes.length ? ` Effects: ${notes.join(", ")}.` : ""),
      error: result.error, finishedAt: new Date(),
    }).returning();
    await db.update(workflows).set({ lastRunAt: new Date() }).where(eq(workflows.id, wf.id));
    return json({ execution: exec, result });
  }

  if (seg === "workflows/tick") {
    const enabled = await db.select().from(workflows).where(and(eq(workflows.userId, uid), eq(workflows.enabled, true)));
    const ran: string[] = [];
    for (const wf of enabled) {
      const trigger = wf.trigger as Record<string, unknown>;
      if (trigger.type !== "schedule") continue;
      const freq = String(trigger.frequency ?? "daily");
      const now = new Date();
      const last = wf.lastRunAt ? new Date(wf.lastRunAt) : null;
      const due = !last || (freq === "daily" && last.getDate() !== now.getDate()) || (freq === "weekly" && now.getDay() === 1 && (!last || now.getTime() - last.getTime() > 6 * 86400000));
      if (!due) continue;
      const allTasks = await db.select().from(tasks).where(eq(tasks.userId, uid));
      const allCommitments = await db.select().from(commitments).where(eq(commitments.userId, uid));
      const allDocs = await db.select().from(documents).where(eq(documents.userId, uid));
      const result = evaluateWorkflow(trigger, (wf.conditions as Array<Record<string, unknown>>) ?? [], (wf.actions as Array<Record<string, unknown>>) ?? [], {
        tasks: allTasks.map((t) => ({ id: t.id, title: t.title, status: t.status, dueAt: t.dueAt?.toISOString() ?? null, priority: t.priority })),
        commitments: allCommitments.map((c) => ({ id: c.id, title: c.title, status: c.status, dueAt: c.dueAt?.toISOString() ?? null })),
        documents: allDocs.map((d) => ({ id: d.id, title: d.title, kind: d.kind, createdAt: d.createdAt.toISOString() })),
      });
      if (result.status === "success") {
        const notes = await applyEffects(uid, result.effects);
        await db.insert(workflowExecutions).values({
          workflowId: wf.id, userId: uid, status: "success",
          summary: result.summary + (notes.length ? ` Effects: ${notes.join(", ")}.` : ""), finishedAt: new Date(),
        });
        await db.update(workflows).set({ lastRunAt: new Date() }).where(eq(workflows.id, wf.id));
        ran.push(wf.name);
      }
    }
    return json({ ran });
  }

  if (seg === "assistant") {
    const message = String(data.message ?? "").trim();
    if (!message) return json({ error: "Message required." }, 400);
    const profile = await getProfile(uid);
    const allTasks = await db.select().from(tasks).where(eq(tasks.userId, uid));
    const allCommitments = await db.select().from(commitments).where(eq(commitments.userId, uid));
    const today = todayISO();
    const dayStart = startOfDay(new Date());
    const dayEnd = addDays(dayStart, 1);
    const events = await db.select().from(calendarEvents).where(and(eq(calendarEvents.userId, uid), gte(calendarEvents.startAt, dayStart), lte(calendarEvents.startAt, dayEnd)));
    const blocks = await db.select().from(timeBlocks).where(and(eq(timeBlocks.userId, uid), eq(timeBlocks.date, today)));
    const reply = assistantRespond(message, {
      tasks: allTasks.map((t) => ({ id: t.id, title: t.title, priority: t.priority, status: t.status, dueAt: t.dueAt?.toISOString() ?? null, estimatedMinutes: t.estimatedMinutes, waitingOn: t.waitingOn })),
      commitments: allCommitments.map((c) => ({ id: c.id, title: c.title, direction: c.direction, status: c.status, dueAt: c.dueAt?.toISOString() ?? null, responsiblePerson: c.responsiblePerson })),
      events: events.map((e) => ({ title: e.title, startAt: e.startAt.toISOString(), endAt: e.endAt.toISOString() })),
      blocks: blocks.map((b) => ({ title: allTasks.find((t) => t.id === b.taskId)?.title ?? (b.kind === "break" ? "Break" : "Focus block"), startTime: b.startTime, endTime: b.endTime, kind: b.kind })),
      workStart: profile.workStart,
      workEnd: profile.workEnd,
      userName: user.name || user.email,
    });
    await db.insert(aiMessages).values({ userId: uid, role: "user", content: message });
    const [saved] = await db.insert(aiMessages).values({ userId: uid, role: "assistant", content: reply.content, actions: reply.actions }).returning();
    return json({ reply: reply.content, actions: reply.actions, message: saved });
  }

  if (seg === "assistant/action") {
    const type = String(data.type ?? "");
    if (type === "generate_plan") {
      const result = await generatePlanForUser(uid, todayISO());
      return json({ ok: true, message: `Plan generated: ${result.blocks.length} blocks scheduled${result.keptLocked ? `, ${result.keptLocked} locked block${result.keptLocked > 1 ? "s" : ""} preserved` : ""}.` });
    }
    if (type === "reschedule_overdue") {
      const open = await db.select().from(tasks).where(eq(tasks.userId, uid));
      const overdue = open.filter((t) => isOverdue(t.dueAt, t.status));
      const todayEnd = new Date();
      todayEnd.setHours(17, 0, 0, 0);
      for (const t of overdue) {
        await db.update(tasks).set({ dueAt: todayEnd, updatedAt: new Date() }).where(eq(tasks.id, t.id));
      }
      await generatePlanForUser(uid, todayISO());
      return json({ ok: true, message: `${overdue.length} overdue task${overdue.length === 1 ? "" : "s"} moved to today and the plan was rebuilt.` });
    }
    if (type === "create_task") {
      const [t] = await db.insert(tasks).values({ userId: uid, title: String(data.title ?? "New task"), priority: String(data.priority ?? "medium"), estimatedMinutes: Number(data.estimatedMinutes ?? 30) }).returning();
      return json({ ok: true, message: `Task created: ${t.title}`, task: t });
    }
    return json({ error: "Unknown action." }, 400);
  }

  if (seg === "seed") {
    await seedDemoData(uid);
    return json({ ok: true });
  }

  if (seg === "seed/clear") {
    await clearDemoData(uid);
    return json({ ok: true });
  }

  return json({ error: "Not found" }, 404);
}

/* ------------------------------------------------------------------ */
/*  PATCH / DELETE                                                     */
/* ------------------------------------------------------------------ */

export async function PATCH(req: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  const seg = path.join("/");
  const data = await body(req);
  const user = await userOr401();
  if (!user) return json({ error: "Unauthorized" }, 401);
  const uid = user.id;

  if (seg.startsWith("tasks/")) {
    const id = seg.split("/")[1];
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.title !== undefined) patch.title = String(data.title);
    if (data.description !== undefined) patch.description = String(data.description);
    if (data.priority !== undefined) patch.priority = String(data.priority);
    if (data.status !== undefined) {
      patch.status = String(data.status);
      patch.completedAt = data.status === "completed" ? new Date() : null;
    }
    if (data.category !== undefined) patch.category = String(data.category);
    if (data.tags !== undefined) patch.tags = data.tags;
    if (data.estimatedMinutes !== undefined) patch.estimatedMinutes = Number(data.estimatedMinutes);
    if (data.dueAt !== undefined) patch.dueAt = data.dueAt ? new Date(data.dueAt) : null;
    if (data.reminderMinutes !== undefined) patch.reminderMinutes = Number(data.reminderMinutes);
    if (data.blockedReason !== undefined) patch.blockedReason = String(data.blockedReason);
    if (data.waitingOn !== undefined) patch.waitingOn = String(data.waitingOn);
    if (data.dependsOnTaskId !== undefined) patch.dependsOnTaskId = data.dependsOnTaskId || null;
    if (data.sourceDocumentId !== undefined) patch.sourceDocumentId = data.sourceDocumentId || null;
    const [row] = await db.update(tasks).set(patch).where(and(eq(tasks.id, id), eq(tasks.userId, uid))).returning();
    if (!row) return json({ error: "Task not found." }, 404);
    return json({ task: row });
  }

  if (seg.startsWith("commitments/")) {
    const id = seg.split("/")[1];
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.title !== undefined) patch.title = String(data.title);
    if (data.detail !== undefined) patch.detail = String(data.detail);
    if (data.responsiblePerson !== undefined) patch.responsiblePerson = String(data.responsiblePerson);
    if (data.direction !== undefined) patch.direction = String(data.direction);
    if (data.status !== undefined) patch.status = String(data.status);
    if (data.dueAt !== undefined) patch.dueAt = data.dueAt ? new Date(data.dueAt) : null;
    if (data.followUpAt !== undefined) patch.followUpAt = data.followUpAt ? new Date(data.followUpAt) : null;
    if (data.relatedTaskId !== undefined) patch.relatedTaskId = data.relatedTaskId || null;
    const [row] = await db.update(commitments).set(patch).where(and(eq(commitments.id, id), eq(commitments.userId, uid))).returning();
    if (!row) return json({ error: "Commitment not found." }, 404);
    return json({ commitment: row });
  }

  if (seg.startsWith("workflows/")) {
    const id = seg.split("/")[1];
    const patch: Record<string, unknown> = {};
    if (data.name !== undefined) patch.name = String(data.name);
    if (data.description !== undefined) patch.description = String(data.description);
    if (data.trigger !== undefined) patch.trigger = data.trigger;
    if (data.conditions !== undefined) patch.conditions = data.conditions;
    if (data.actions !== undefined) patch.actions = data.actions;
    if (data.enabled !== undefined) patch.enabled = Boolean(data.enabled);
    const [row] = await db.update(workflows).set(patch).where(and(eq(workflows.id, id), eq(workflows.userId, uid))).returning();
    if (!row) return json({ error: "Workflow not found." }, 404);
    return json({ workflow: row });
  }

  if (seg.startsWith("plan/")) {
    const id = seg.split("/")[1];
    const patch: Record<string, unknown> = {};
    if (data.locked !== undefined) patch.locked = Boolean(data.locked);
    if (data.title !== undefined) patch.title = String(data.title);
    if (data.startTime !== undefined) patch.startTime = String(data.startTime);
    if (data.endTime !== undefined) patch.endTime = String(data.endTime);
    const [row] = await db.update(timeBlocks).set(patch).where(and(eq(timeBlocks.id, id), eq(timeBlocks.userId, uid))).returning();
    if (!row) return json({ error: "Block not found." }, 404);
    return json({ block: row });
  }

  if (seg.startsWith("extracted/")) {
    const id = seg.split("/")[1];
    const patch: Record<string, unknown> = {};
    if (data.title !== undefined) patch.title = String(data.title);
    if (data.priority !== undefined) patch.priority = String(data.priority);
    if (data.dueAt !== undefined) patch.dueAt = data.dueAt ? new Date(data.dueAt) : null;
    if (data.person !== undefined) patch.person = String(data.person);
    patch.status = "edited";
    const [row] = await db.update(extractedItems).set(patch).where(and(eq(extractedItems.id, id), eq(extractedItems.userId, uid))).returning();
    if (!row) return json({ error: "Item not found." }, 404);
    return json({ item: row });
  }

  if (seg === "settings") {
    const profile = await getProfile(uid);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (data.workStart !== undefined) patch.workStart = String(data.workStart);
    if (data.workEnd !== undefined) patch.workEnd = String(data.workEnd);
    if (data.focusMinutes !== undefined) patch.focusMinutes = Number(data.focusMinutes);
    if (data.breakMinutes !== undefined) patch.breakMinutes = Number(data.breakMinutes);
    if (data.theme !== undefined) patch.theme = String(data.theme);
    if (data.onboarded !== undefined) patch.onboarded = Boolean(data.onboarded);
    if (data.timezone !== undefined) patch.timezone = String(data.timezone);
    if (data.preferences !== undefined) patch.preferences = data.preferences;
    const [row] = await db.update(profiles).set(patch).where(eq(profiles.id, profile.id)).returning();
    if (data.name !== undefined) {
      await db.update(users).set({ name: String(data.name) }).where(eq(users.id, uid));
    }
    return json({ profile: row });
  }

  if (seg === "integrations") {
    const provider = String(data.provider ?? "");
    const status = String(data.status ?? "not_configured");
    const existing = await db.select().from(integrations).where(and(eq(integrations.userId, uid), eq(integrations.provider, provider))).limit(1);
    if (existing[0]) {
      const [row] = await db.update(integrations).set({ status, config: data.config ?? {}, updatedAt: new Date() }).where(eq(integrations.id, existing[0].id)).returning();
      return json({ integration: row });
    }
    const [row] = await db.insert(integrations).values({ userId: uid, provider, status, config: data.config ?? {} }).returning();
    return json({ integration: row });
  }

  return json({ error: "Not found" }, 404);
}

export async function DELETE(req: Request, ctx: Ctx) {
  const { path } = await ctx.params;
  const seg = path.join("/");
  const user = await userOr401();
  if (!user) return json({ error: "Unauthorized" }, 401);
  const uid = user.id;

  if (seg.startsWith("tasks/")) {
    const id = seg.split("/")[1];
    await db.delete(tasks).where(and(eq(tasks.id, id), eq(tasks.userId, uid)));
    return json({ ok: true });
  }
  if (seg.startsWith("commitments/")) {
    const id = seg.split("/")[1];
    await db.delete(commitments).where(and(eq(commitments.id, id), eq(commitments.userId, uid)));
    return json({ ok: true });
  }
  if (seg.startsWith("documents/")) {
    const id = seg.split("/")[1];
    await db.delete(documents).where(and(eq(documents.id, id), eq(documents.userId, uid)));
    return json({ ok: true });
  }
  if (seg.startsWith("events/")) {
    const id = seg.split("/")[1];
    await db.delete(calendarEvents).where(and(eq(calendarEvents.id, id), eq(calendarEvents.userId, uid)));
    return json({ ok: true });
  }
  if (seg.startsWith("workflows/")) {
    const id = seg.split("/")[1];
    await db.delete(workflows).where(and(eq(workflows.id, id), eq(workflows.userId, uid)));
    return json({ ok: true });
  }
  if (seg.startsWith("plan/")) {
    const id = seg.split("/")[1];
    await db.delete(timeBlocks).where(and(eq(timeBlocks.id, id), eq(timeBlocks.userId, uid)));
    return json({ ok: true });
  }
  return json({ error: "Not found" }, 404);
}
