"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Upload, FileText, FileImage, Mail, Mic, StickyNote, File, Check, X, Pencil,
  Sparkles, Trash2, RefreshCw, AlertTriangle, ChevronDown, ChevronRight, Link2,
} from "lucide-react";
import { cn, formatDateTime, formatDate } from "@/lib/utils";
import { Button, Card, Input, Textarea, Select, Field, Spinner, Badge, EmptyState } from "@/components/ui";
import { useToast } from "@/components/shell";

type Doc = {
  id: string; title: string; kind: string; content: string; fileName: string;
  fileSize: number; mimeType: string; dataUrl: string; status: string; isDemo: boolean; createdAt: string;
};

type Item = {
  id: string; documentId: string; kind: string; title: string; detail: string;
  dueAt: string | null; person: string; priority: string; confidence: number;
  needsReview: boolean; sourceSnippet: string; status: string;
};

const KIND_ICONS: Record<string, React.ReactNode> = {
  pdf: <FileText size={15} />,
  image: <FileImage size={15} />,
  email: <Mail size={15} />,
  voice: <Mic size={15} />,
  meeting: <FileText size={15} />,
  note: <StickyNote size={15} />,
};

const KIND_LABELS: Record<string, string> = {
  pdf: "PDF", image: "Image", email: "Email", voice: "Voice note", meeting: "Meeting", note: "Note",
};

export default function InboxPage() {
  const pushToast = useToast();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "proposed" | "approved" | "rejected">("proposed");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/documents").catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      setDocs(d.documents ?? []);
      setItems(d.extractedItems ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const approve = async (item: Item) => {
    const r = await fetch(`/api/extracted/${item.id}/approve`, { method: "POST" }).catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      pushToast({ title: "Approved", detail: d.created ? `Created ${d.created.type}: ${d.created.title}` : "Item approved", tone: "ok" });
      load();
    } else {
      pushToast({ title: "Approval failed", tone: "danger" });
    }
  };

  const reject = async (item: Item) => {
    await fetch(`/api/extracted/${item.id}/reject`, { method: "POST" }).catch(() => {});
    load();
  };

  const editItem = async (item: Item, patch: Partial<Item>) => {
    await fetch(`/api/extracted/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    }).catch(() => {});
    load();
  };

  const deleteDoc = async (doc: Doc) => {
    await fetch(`/api/documents/${doc.id}`, { method: "DELETE" }).catch(() => {});
    pushToast({ title: "Document removed", tone: "info" });
    load();
  };

  const reExtract = async (doc: Doc) => {
    const r = await fetch(`/api/documents/${doc.id}/extract`, { method: "POST" }).catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      pushToast({ title: "Extraction complete", detail: `${d.extracted} items proposed for review`, tone: "ok" });
      load();
    }
  };

  const onFile = async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    pushToast({ title: "Uploading…", detail: file.name, tone: "info" });
    const r = await fetch("/api/documents/upload", { method: "POST", body: form }).catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      pushToast({
        title: "Captured",
        detail: d.extracted > 0 ? `${d.extracted} items extracted for review` : "No actionable items found in this file",
        tone: "ok",
      });
      load();
    } else {
      const d = await r?.json().catch(() => null);
      pushToast({ title: "Upload failed", detail: d?.error ?? "Try pasting the text instead", tone: "danger" });
    }
  };

  if (loading) return <Spinner label="Loading inbox…" />;

  const proposed = items.filter((i) => i.status === "proposed");
  const visibleItems = items.filter((i) => (filter === "all" ? true : i.status === filter) && (!selectedDoc || i.documentId === selectedDoc));
  const selected = docs.find((d) => d.id === selectedDoc);

  return (
    <div className="animate-rise space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
          <p className="mt-1 text-sm text-muted">Capture everything. LOOP extracts tasks, commitments and deadlines — you approve what counts.</p>
        </div>
        <div className="flex gap-2">
          <input ref={fileRef} type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.md" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            <Upload size={14} /> Upload file
          </Button>
          <Button variant="primary" onClick={() => setCaptureOpen((v) => !v)}>
            <Sparkles size={14} /> Capture text
          </Button>
        </div>
      </div>

      {captureOpen && (
        <CaptureForm onDone={() => { setCaptureOpen(false); load(); }} />
      )}

      {/* review banner */}
      {proposed.length > 0 && (
        <Card className="flex items-start gap-3 border-accent/30 bg-accent-soft/40 p-4">
          <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" />
          <div>
            <p className="text-sm font-medium">{proposed.length} extracted item{proposed.length > 1 ? "s" : ""} awaiting your review</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">
              Nothing becomes a task or commitment until you approve it. Items flagged “needs review” have uncertain dates or people — edit them before approving.
            </p>
          </div>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* documents */}
        <div className="lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-faint">Captured sources</h2>
            <span className="text-xs text-faint">{docs.length}</span>
          </div>
          <div className="space-y-2">
            {docs.length === 0 && (
              <EmptyState
                icon={<InboxIcon />}
                title="Nothing captured yet"
                detail="Paste an email, meeting notes, or a voice transcript — or upload a PDF. LOOP will find the actionable items inside."
              />
            )}
            {docs.map((doc) => {
              const count = items.filter((i) => i.documentId === doc.id && i.status === "proposed").length;
              const isSel = selectedDoc === doc.id;
              return (
                <button
                  key={doc.id}
                  onClick={() => setSelectedDoc(isSel ? null : doc.id)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors",
                    isSel ? "border-accent/40 bg-accent-soft/30" : "border-line bg-surface hover:border-line-strong",
                  )}
                >
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted">
                    {KIND_ICONS[doc.kind] ?? <File size={15} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{doc.title}</span>
                    <span className="mt-0.5 block text-[11px] text-faint">
                      {KIND_LABELS[doc.kind] ?? doc.kind} · {formatDateTime(doc.createdAt)}
                      {doc.isDemo && " · demo"}
                    </span>
                    {count > 0 && <Badge tone="accent" className="mt-1.5">{count} to review</Badge>}
                  </span>
                  {isSel ? <ChevronDown size={14} className="mt-1 text-faint" /> : <ChevronRight size={14} className="mt-1 text-faint" />}
                </button>
              );
            })}
          </div>

          {selected && (
            <Card className="mt-3 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-wider text-faint">Source</p>
                <div className="flex gap-1">
                  <button onClick={() => reExtract(selected)} className="rounded-md p-1.5 text-faint hover:bg-surface-2 hover:text-ink" title="Re-run extraction" aria-label="Re-run extraction">
                    <RefreshCw size={13} />
                  </button>
                  <button onClick={() => deleteDoc(selected)} className="rounded-md p-1.5 text-faint hover:bg-red-400/10 hover:text-red-300" title="Delete document" aria-label="Delete document">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
              {selected.dataUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={selected.dataUrl} alt={selected.title} className="mt-3 max-h-48 w-full rounded-lg border border-line object-cover" />
              )}
              <p className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap text-xs leading-relaxed text-muted">
                {selected.content || "No text extracted. For images, add a transcript so LOOP can analyze the content."}
              </p>
            </Card>
          )}
        </div>

        {/* extracted items */}
        <div className="lg:col-span-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-faint">
              Extracted items {selectedDoc && <span className="normal-case text-accent">· filtered by source</span>}
            </h2>
            <div className="flex gap-1 rounded-lg border border-line bg-surface p-0.5">
              {(["proposed", "approved", "rejected", "all"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn("rounded-md px-2.5 py-1 text-xs capitalize transition", filter === f ? "bg-surface-2 text-ink" : "text-faint hover:text-muted")}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            {visibleItems.length === 0 && (
              <EmptyState
                icon={<Sparkles size={18} />}
                title={filter === "proposed" ? "Nothing to review" : "No items here"}
                detail="Capture a document and LOOP will propose tasks, commitments, deadlines and events. You stay in control of what becomes real."
              />
            )}
            {visibleItems.map((item) => (
              <ExtractedRow key={item.id} item={item} onApprove={() => approve(item)} onReject={() => reject(item)} onEdit={(patch) => editItem(item, patch)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function InboxIcon() {
  return <Upload size={18} />;
}

function CaptureForm({ onDone }: { onDone: () => void }) {
  const pushToast = useToast();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("note");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!content.trim()) return;
    setSaving(true);
    const r = await fetch("/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: title.trim() || "Untitled capture", kind, content }),
    }).catch(() => null);
    setSaving(false);
    if (r?.ok) {
      const d = await r.json();
      pushToast({
        title: "Captured & analyzed",
        detail: d.extracted > 0 ? `${d.extracted} items proposed for review` : "No actionable items detected — try more specific text",
        tone: "ok",
      });
      onDone();
    } else {
      pushToast({ title: "Capture failed", tone: "danger" });
    }
  };

  return (
    <Card className="animate-rise p-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Email from Sarah — board review" />
        </Field>
        <Field label="Source type">
          <Select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="note">Note</option>
            <option value="email">Email</option>
            <option value="meeting">Meeting summary</option>
            <option value="voice">Voice transcript</option>
          </Select>
        </Field>
      </div>
      <div className="mt-3">
        <Field label="Content" hint="Paste emails, notes, transcripts — LOOP looks for action items, deadlines, people and commitments.">
          <Textarea rows={6} value={content} onChange={(e) => setContent(e.target.value)} placeholder={"Example:\n\"The project report needs to be submitted by Friday. Coordinate with the design team and share the final version with me before submission.\""} />
        </Field>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" onClick={onDone}>Cancel</Button>
        <Button variant="primary" onClick={save} loading={saving} disabled={!content.trim()}>
          <Sparkles size={13} /> Capture & analyze
        </Button>
      </div>
    </Card>
  );
}

function ExtractedRow({ item, onApprove, onReject, onEdit }: { item: Item; onApprove: () => void; onReject: () => void; onEdit: (p: Partial<Item>) => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [due, setDue] = useState(item.dueAt ? new Date(item.dueAt).toISOString().slice(0, 16) : "");
  const [priority, setPriority] = useState(item.priority);
  const [person, setPerson] = useState(item.person);

  const kindTone: Record<string, "accent" | "warn" | "neutral" | "ok" | "danger"> = {
    task: "accent", commitment: "warn", event: "neutral", deadline: "danger", person: "neutral",
  };

  return (
    <div className={cn(
      "rounded-xl border bg-surface p-3.5",
      item.status === "approved" && "opacity-60",
      item.status === "rejected" && "opacity-40",
      item.status === "proposed" && "border-line",
    )}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={kindTone[item.kind] ?? "neutral"}>{item.kind}</Badge>
            <span className="text-[11px] text-faint">{item.confidence}% confidence</span>
            {item.needsReview && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                <AlertTriangle size={11} /> needs review
              </span>
            )}
            {item.person && <span className="text-[11px] text-faint">· {item.person}</span>}
            {item.dueAt && <span className="text-[11px] text-faint">· {formatDate(item.dueAt)}</span>}
          </div>
          {editing ? (
            <div className="mt-2 grid gap-2">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
              <div className="grid grid-cols-3 gap-2">
                <Input type="datetime-local" value={due} onChange={(e) => setDue(e.target.value)} />
                <Select value={priority} onChange={(e) => setPriority(e.target.value)}>
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </Select>
                <Input value={person} onChange={(e) => setPerson(e.target.value)} placeholder="Person" />
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="primary" onClick={() => { onEdit({ title, priority, person, dueAt: due ? new Date(due).toISOString() : null }); setEditing(false); }}>
                  Save edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-1.5 text-sm font-medium text-ink">{item.title}</p>
              {item.sourceSnippet && (
                <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-relaxed text-faint">
                  <Link2 size={11} className="mt-0.5 shrink-0" />
                  <span className="italic">“{item.sourceSnippet}”</span>
                </p>
              )}
            </>
          )}
        </div>
        {item.status === "proposed" && !editing && (
          <div className="flex shrink-0 items-center gap-1">
            <button onClick={() => setEditing(true)} className="rounded-md p-1.5 text-faint hover:bg-surface-2 hover:text-ink" aria-label="Edit item">
              <Pencil size={13} />
            </button>
            <button onClick={onReject} className="rounded-md p-1.5 text-faint hover:bg-red-400/10 hover:text-red-300" aria-label="Reject item">
              <X size={14} />
            </button>
            <button onClick={onApprove} className="flex items-center gap-1 rounded-md bg-accent-strong px-2.5 py-1.5 text-xs font-medium text-white hover:brightness-110" aria-label="Approve item">
              <Check size={13} /> Approve
            </button>
          </div>
        )}
        {item.status === "approved" && <Badge tone="ok">approved</Badge>}
        {item.status === "rejected" && <Badge tone="neutral">rejected</Badge>}
      </div>
    </div>
  );
}
