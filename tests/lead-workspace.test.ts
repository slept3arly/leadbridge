import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildLeadWorkspaceTimeline, organizeLeadWorkspaceFollowUps } from "../src/lib/lead-workspace";
import type { ActivityEventItem, LeadFollowUp, LeadNote } from "../src/hooks/use-lead-details";

const event = (id: string, occurredAt: string, type = "INTERACTION", entries: ActivityEventItem["entries"] = []): ActivityEventItem => ({
  id,
  type,
  occurredAt,
  createdAt: occurredAt,
  actor: null,
  metadata: null,
  entries,
});

const note = (id: string, createdAt: string, content: string): LeadNote => ({
  id,
  content,
  whatIDid: null,
  whatCustomerSaid: null,
  createdAt,
  editedAt: createdAt,
  authorId: "author-1",
  author: { id: "author-1", name: "Salesperson" },
});

test("workspace timeline joins saved note content and adds legacy notes once, newest first", () => {
  const joined = event("event-1", "2035-04-10T10:00:00.000Z", "NOTE", [{
    id: "entry-1",
    type: "NOTE_ADDED",
    action: null,
    response: null,
    interest: null,
    message: "Note added",
    metadata: { noteId: "note-1" },
    followUpId: null,
    followUp: null,
    createdAt: "2035-04-10T10:00:00.000Z",
  }]);
  const timeline = buildLeadWorkspaceTimeline(
    [event("newer", "2035-04-12T10:00:00.000Z"), joined],
    [note("note-1", "2035-04-10T10:00:00.000Z", "Saved content"), note("legacy", "2035-04-11T10:00:00.000Z", "Historical note")],
  );

  assert.deepEqual(timeline.map((item) => item.id), ["newer", "legacy-note-legacy", "event-1"]);
  assert.equal(timeline[2].entries[0].message, "Saved content");
  assert.equal(timeline[1].entries[0].message, "Historical note");
  assert.equal(timeline[1].entries[0].response, null);
});

const followUp = (id: string, status: string, dueDate: string | null, completedAt: string | null = null): LeadFollowUp => ({
  id,
  title: id,
  description: null,
  dueDate,
  dueTime: null,
  priority: "MEDIUM",
  status,
  completedAt,
  noteId: null,
  assignedUser: null,
  createdBy: { id: "creator", name: "Creator" },
  createdAt: "2035-04-01T00:00:00.000Z",
});

test("workspace follow-ups keep all pending tasks, sort next action first, and identify overdue dates", () => {
  const result = organizeLeadWorkspaceFollowUps([
    followUp("later", "PENDING", "2035-04-20T00:00:00.000Z"),
    followUp("overdue", "PENDING", "2035-04-09T00:00:00.000Z"),
    followUp("completed", "COMPLETED", "2035-04-08T00:00:00.000Z", "2035-04-08T12:00:00.000Z"),
    followUp("today", "PENDING", "2035-04-10T00:00:00.000Z"),
  ], new Date("2035-04-10T16:00:00.000Z"));

  assert.deepEqual(result.pending.map((item) => item.id), ["overdue", "today", "later"]);
  assert.deepEqual([...result.overdueIds], ["overdue"]);
  assert.deepEqual(result.completed.map((item) => item.id), ["completed"]);
});

test("Lead Details pending follow-up cards are read-only and retain completed follow-ups", () => {
  const workspace = readFileSync("src/components/sales/lead-details-modal.tsx", "utf8");
  const card = workspace.slice(workspace.indexOf("function FollowUpsColumn"), workspace.indexOf("export function LeadDetailsModal"));

  assert.match(card, /followUp\.title/);
  assert.match(card, /followUp\.dueDate/);
  assert.match(card, /followUp\.assignedUser/);
  assert.match(card, /label="Overdue"/);
  assert.match(card, /Completed follow-ups/);
  assert.match(card, /<details/);
  assert.match(card, /\{!hideActions && \(/);
  assert.match(workspace, /hideActions=\{hideFollowUpActions\}/);
  assert.match(workspace, /onReschedule=\{/);
  assert.match(workspace, /onDelete=\{handleDeleteFollowUp\}/);

  const form = readFileSync("src/components/leads/record-progress-form.tsx", "utf8");
  assert.match(form, /record-progress-schedule-toggle/);
});

test("Lead Details keeps lead actions and embeds activity entry in the workspace", () => {
  const header = readFileSync("src/components/sales/lead-header.tsx", "utf8");
  const workspace = readFileSync("src/components/sales/lead-details-modal.tsx", "utf8");

  assert.match(header, /onViewDetails/);
  assert.match(header, /View Details/);
  assert.doesNotMatch(header, /Edit Details/);
  assert.doesNotMatch(header, /onRecordProgress|Log Activity/);
  assert.match(header, /canArchive &&/);
  assert.match(header, /canDelete && onDelete/);
  assert.match(workspace, /onEditActivity=\{!isAdmin && !readOnly \?/);
  assert.match(workspace, /onViewDetails=\{\(\) => setViewDetailsOpen\(true\)\}/);
  assert.match(workspace, /RecordProgressForm/);
  assert.doesNotMatch(workspace, /RecordProgressModal/);
  assert.match(workspace, /<ConfirmDialog[\s\S]*title=\{leadDraft\?\.isArchived/);
  assert.match(workspace, /title="Delete lead\?"/);
});

test("Activity and History header stays concise while timing details remain in View Details", () => {
  const workspace = readFileSync("src/components/sales/lead-details-modal.tsx", "utf8");
  const info = readFileSync("src/components/sales/lead-info-section.tsx", "utf8");

  assert.match(workspace, /id="workspace-history-panel"[\s\S]*<h3 id="workspace-history-title"[^>]*>Activity &amp; History/);
  assert.doesNotMatch(workspace, /Most recent first|Assigned to \{lead\.assignedUser/);
  assert.doesNotMatch(workspace, /<main[\s\S]*?<LeadInfoSection/);
  assert.doesNotMatch(workspace, /firstContactedAt|lastContactedAt|closedAt/);
  assert.match(workspace, /--workspace-grid-columns/);
  assert.match(workspace, /overflow-y-auto[\s\S]*lg:flex/);
  assert.match(workspace, /workspace-panel-scroll/);
  const form = readFileSync("src/components/leads/record-progress-form.tsx", "utf8");
  assert.match(form, /mode === "embedded" && <header className="sticky top-0 z-10 flex h-14/);
  assert.match(form, /mode === "standalone" && <footer/);
  assert.doesNotMatch(form, /mode === "embedded" && <footer/);
  assert.match(form, /workspace-panel-scroll min-h-0 flex-1 space-y-8 overflow-y-auto/);
  assert.match(info, /Lead timing/);
  assert.match(info, /First contacted/);
  assert.match(info, /Last contacted/);
  assert.match(info, /Closed/);
});

test("View Details reuses the customer information display and existing edit flow", () => {
  const popup = readFileSync("src/components/sales/lead-details-popup.tsx", "utf8");
  const workspace = readFileSync("src/components/sales/lead-details-modal.tsx", "utf8");
  const info = readFileSync("src/components/sales/lead-info-section.tsx", "utf8");

  assert.match(popup, /role="dialog"/);
  assert.match(popup, /aria-modal="true"/);
  assert.match(popup, /aria-labelledby="lead-view-details-title"/);
  assert.match(popup, /useAccessibleDialog/);
  assert.match(popup, /<h2 id="lead-view-details-title"[^>]*>View Details/);
  assert.match(popup, /<LeadInfoSection lead=\{lead\}/);
  assert.match(popup, /onClick=\{onEdit\}[^>]*data-autofocus/);
  assert.match(workspace, /onEdit=\{readOnly \? undefined : \(\) => \{ setViewDetailsOpen\(false\); setEditLeadOpen\(true\); \}\}/);
  assert.match(workspace, /<LeadEditModal[\s\S]*onSaved=\{refresh\}/);
  assert.match(info, /fields\.filter\(\(field\) => displayValue\(field\.value\)\.trim\(\) !== ""\)/);
  assert.match(info, /mailto:/);
  assert.match(info, /tel:/);
});

test("Lead Workspace retains historical Product labels and uses no separate workflow action", () => {
  const history = readFileSync("src/components/sales/daily-history.tsx", "utf8");
  const workspace = readFileSync("src/components/sales/lead-details-modal.tsx", "utf8");

  assert.match(history, /product: "Product"/);
  assert.match(workspace, /RecordProgressForm/);
  assert.match(readFileSync("src/components/leads/record-progress-form.tsx", "utf8"), /record-progress-schedule-toggle/);
  assert.doesNotMatch(workspace, /RecordProgressModal/);
});
