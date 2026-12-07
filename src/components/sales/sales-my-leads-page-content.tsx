"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, Archive, Trash2 } from "lucide-react";
import { DataTable, type Column } from "@/components/shared/data-table";
import { MyLeadsSkeleton } from "@/components/sales/my-leads-skeleton";
import { LeadDetailDialog } from "@/components/sales/lead-detail-dialog";
import { LeadDetailsModal } from "@/components/sales/lead-details-modal";
import { SalesTableControls } from "@/components/sales/sales-table-controls";
import { LeadEditModal } from "@/components/leads/lead-edit-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { GoToTopButton } from "@/components/sales/go-to-top-button";
import { LeadStatusPriorityCell } from "@/components/leads/lead-status-priority-cell";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { Badge } from "@/components/ui/badge";
import { DateTimeCell } from "@/components/ui/date-time-cell";
import { formatTimeAgo } from "@/lib/utils";
import { toast } from "sonner";
import type { TableQueryState } from "@/hooks/use-table-query";
import { useHydrated } from "@/hooks/use-hydrated";
import { useCrmSync } from "@/hooks/use-crm-sync";
import { CRM_MUTATION_ENTITY_TYPES } from "@/lib/crm-sync";
import { ACTIVITY_ACTION_LABELS, ACTIVITY_RESPONSE_LABELS, isSuccessfulActivityResponse } from "@/lib/activity-options";
import { getActivityReasonLabel } from "@/lib/activity-reasons";
import { getLeadDisplayName } from "@/lib/lead-display";
import { navigateBackOrHome } from "@/lib/navbar-navigation";

export type SalesLeadRow = {
  id: string;
  leadNumber: string;
  name: string | null;
  company: string | null;
  email?: string | null;
  phone: string | null;
  status: string;
  priority: string;
  category: string | null;
  source?: { id: string; name: string } | null;
  nextFollowUpAt: Date | null;
  lastActivity?: {
    occurredAt: Date;
    entries: Array<{ type: string; action: string | null; response: string | null; reason?: string | null }>;
  } | null;
  followUps?: Array<{ status: string; dueDate: Date | null; completedAt: Date | null }>;
};

const ENTRY_DISPLAY_ORDER: Record<string, number> = {
  CALL: 0,
  WHATSAPP: 0,
  FOLLOW_UP_COMPLETED: 1,
  FOLLOW_UP_SCHEDULED: 2,
  FOLLOW_UP_RESCHEDULED: 3,
  FOLLOW_UP_CANCELLED: 4,
};

const FOLLOW_UP_LABELS: Record<string, string> = {
  FOLLOW_UP_SCHEDULED: "Follow-up scheduled",
  FOLLOW_UP_RESCHEDULED: "Follow-up rescheduled",
  FOLLOW_UP_COMPLETED: "Follow-up completed",
  FOLLOW_UP_CANCELLED: "Follow-up cancelled",
};

function formatLastActivityEntry(entry: { type: string; action: string | null; response: string | null; reason?: string | null }): string {
  if (entry.type === "CALL" || entry.type === "WHATSAPP") {
    const actionLabel = ACTIVITY_ACTION_LABELS[entry.type as keyof typeof ACTIVITY_ACTION_LABELS] ?? entry.type;
    const responseLabel = entry.response ? ACTIVITY_RESPONSE_LABELS[entry.response as keyof typeof ACTIVITY_RESPONSE_LABELS] ?? entry.response : null;
    const reasonLabel = entry.reason ? getActivityReasonLabel(entry.reason) : null;
    return [actionLabel, responseLabel, reasonLabel].filter(Boolean).join(" \u00B7 ");
  }
  return FOLLOW_UP_LABELS[entry.type] ?? entry.type;
}

function LastActivityCell({ lastActivity }: { lastActivity: SalesLeadRow["lastActivity"] }) {
  const hydrated = useHydrated();
  const display = !lastActivity || lastActivity.entries.length === 0 || !hydrated ? null : (() => {
    const sorted = [...lastActivity.entries].sort(
      (a, b) => (ENTRY_DISPLAY_ORDER[a.type] ?? 99) - (ENTRY_DISPLAY_ORDER[b.type] ?? 99),
    );
    const visible = sorted.slice(0, 2);
    const remaining = sorted.length - visible.length;
    return { entries: visible, remaining, timeAgo: formatTimeAgo(lastActivity.occurredAt) };
  })();

  if (display === null) {
    return <span className="text-sm text-[var(--color-muted)]">No activity yet</span>;
  }

  return (
    <div className="min-w-0 space-y-1 leading-tight [overflow-wrap:anywhere]">
      {display.entries.map((entry, i) => entry.type === "CALL" || entry.type === "WHATSAPP" ? (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-medium text-[var(--color-ink)]">
            {ACTIVITY_ACTION_LABELS[entry.type as keyof typeof ACTIVITY_ACTION_LABELS] ?? entry.type}
          </span>
          {entry.response && (
            <Badge
              label={ACTIVITY_RESPONSE_LABELS[entry.response] ?? entry.response}
              toneKey={isSuccessfulActivityResponse(entry.response) ? "CONVERTED" : "OLD"}
              variant="rounded"
              className="px-1.5 py-0.5 text-[10px]"
            />
          )}
          {entry.reason && <span className="text-xs text-[var(--color-muted)]">{getActivityReasonLabel(entry.reason)}</span>}
        </div>
      ) : (
        <div key={i} className="text-xs font-medium text-[var(--color-ink)]">{formatLastActivityEntry(entry)}</div>
      ))}
      {display.remaining > 0 && <div className="text-xs text-[var(--color-muted)]">+{display.remaining} more</div>}
      <div className="text-xs text-[var(--color-muted)]">{display.timeAgo}</div>
    </div>
  );
}

function NextFollowUpCell({ nextFollowUpAt }: { nextFollowUpAt: Date | null }) {
  const hydrated = useHydrated();
  const display = !nextFollowUpAt || !hydrated ? null : (() => {
    const now = new Date();
    const due = new Date(nextFollowUpAt);
    const isOverdue = due < now;

    if (isOverdue) {
      const diffMs = now.getTime() - due.getTime();
      const totalMinutes = Math.floor(diffMs / 60000);
      const days = Math.floor(totalMinutes / 1440);
      const hours = Math.floor((totalMinutes % 1440) / 60);
      const minutes = totalMinutes % 60;

      const parts: string[] = [];
      if (days > 0) parts.push(`${days}d`);
      if (hours > 0) parts.push(`${hours}h`);
      if (parts.length === 0 && minutes > 0) parts.push(`${minutes}m`);

      const urgencyLabel = parts.length > 0 ? `Overdue · ${parts.join(" ")}` : "Overdue";

      return { urgencyLabel, isOverdue: true };
    } else {
      return { urgencyLabel: "Pending", isOverdue: false };
    }
  })();

  if (!display) {
    return <span className="text-sm text-[var(--color-muted)]">-</span>;
  }

  return (
    <div className="min-w-0 leading-tight [overflow-wrap:anywhere]">
      <DateTimeCell value={nextFollowUpAt} overdue={display.isOverdue} />
      <div className="flex items-center gap-1.5 mt-0.5">
        {display.isOverdue ? (
          <span className="inline-flex max-w-full items-center whitespace-normal break-words rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
            {display.urgencyLabel}
          </span>
        ) : (
          <span className="inline-flex max-w-full items-center whitespace-normal break-words rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
            {display.urgencyLabel}
          </span>
        )}
      </div>
    </div>
  );
}

export function SalesMyLeadsPageContent({
  leads,
  initial,
  pagination,
  leadSources,
  user,
  canDelete,
  canArchive,
  canCreate,
}: {
  leads: SalesLeadRow[];
  initial: Partial<TableQueryState>;
  pagination?: { page: number; pageSize: number; total: number; totalPages: number };
  leadSources: Array<{ id: string; name: string }>;
  user: { id: string; role: string };
  canDelete: boolean;
  canArchive: boolean;
  canCreate: boolean;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [detailLeadId, setDetailLeadId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  useCrmSync({ entityTypes: CRM_MUTATION_ENTITY_TYPES, onRefresh: () => router.refresh() });

  const [archiveTarget, setArchiveTarget] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleArchiveConfirm() {
    if (!archiveTarget) return;
    setArchiving(true);
    setArchiveError(null);
    try {
      const axios = (await import("axios")).default;
      await axios.patch(`/api/leads/${archiveTarget}`, { isArchived: true });
      toast.success("Lead archived");
      setArchiveTarget(null);
      router.refresh();
    } catch {
      setArchiveError("Failed to archive lead. Please try again.");
    } finally {
      setArchiving(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const axios = (await import("axios")).default;
      await axios.delete(`/api/leads/${deleteTarget}`);
      toast.success("Lead deleted");
      setDeleteTarget(null);
      router.refresh();
    } catch {
      setDeleteError("Failed to delete lead. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  const startRow = pagination ? (pagination.page - 1) * pagination.pageSize + 1 : 1;

  const columns: Column<SalesLeadRow>[] = [
    {
      key: "number",
      header: "Row",
      headerClassName: "w-12",
      className: "w-12",
      render: (_lead: SalesLeadRow, index: number) => (
        <span className="text-xs text-[var(--color-muted)] tabular-nums">{startRow + index}</span>
      ),
    },
    {
      key: "lead",
      header: "Lead",
      render: (lead: SalesLeadRow) => (
        <div className="min-w-0 max-w-[260px] [overflow-wrap:anywhere]">
          <p className="text-sm font-semibold text-[var(--color-ink)]">{getLeadDisplayName(lead.name)}</p>
          {lead.company && <p className="text-xs text-[var(--color-muted)]">{lead.company}</p>}
          {(lead.phone || lead.email || lead.leadNumber) && (
            <p className="text-xs text-[var(--color-muted)]">{lead.phone ?? lead.email ?? `#${lead.leadNumber}`}</p>
          )}
        </div>
      ),
    },
    {
      key: "statusPriority",
      header: "Status / Priority",
      headerClassName: "w-[190px] min-w-[190px]",
      className: "w-[190px] min-w-[190px] align-middle",
      render: (lead: SalesLeadRow) => <LeadStatusPriorityCell status={lead.status} priority={lead.priority} category={lead.category} />,
    },
    {
      key: "source",
      header: "Source",
      render: (lead: SalesLeadRow) => (
        <span className="block min-w-0 text-sm font-medium text-[var(--color-ink)] [overflow-wrap:anywhere]">
          {lead.source?.name ?? <span className="text-xs font-normal text-[var(--color-muted)]">—</span>}
        </span>
      ),
    },
    {
      key: "lastActivity",
      header: "Last Activity",
      render: (lead: SalesLeadRow) => <LastActivityCell lastActivity={lead.lastActivity} />,
    },
    {
      key: "nextFollowUpAt",
      header: "Next Follow-up",
      render: (lead: SalesLeadRow) => <NextFollowUpCell nextFollowUpAt={lead.nextFollowUpAt} />,
    },
    {
      key: "actions",
      header: "Action",
      headerClassName: "w-[110px] whitespace-nowrap text-center",
      className: "w-[110px] whitespace-nowrap text-center",
      render: (lead: SalesLeadRow) => (
        <div
          className="flex items-center justify-center gap-1"
          onClick={(e) => e.stopPropagation()}
        >
          {canArchive ? (
            <IconActionButton
              icon={Archive}
              label={`Archive ${getLeadDisplayName(lead.name)}`}
              isLoading={archiving && archiveTarget === lead.id}
              onClick={() => {
                setArchiveError(null);
                setArchiveTarget(lead.id);
              }}
            />
          ) : null}
          {canDelete ? (
            <IconActionButton
              icon={Trash2}
              label={`Delete ${getLeadDisplayName(lead.name)}`}
              isLoading={deleting && deleteTarget === lead.id}
              onClick={() => {
                setDeleteError(null);
                setDeleteTarget(lead.id);
              }}
            />
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <>
      <SalesTableControls
        initial={initial}
        pagination={pagination}
        leadSources={leadSources}
        salesLayout
        leadingAction={(
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Back"
            className="h-10 shrink-0 rounded-xl px-3 focus-visible:ring-[var(--color-brand)]"
            onClick={() => navigateBackOrHome({
              pathname: "/sales/my-leads",
              historyLength: window.history.length,
              back: () => router.back(),
              push: (href) => router.push(href),
              refresh: () => router.refresh(),
              scheduleRefresh: (callback) => window.setTimeout(callback, 50),
            })}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back
          </Button>
        )}
        startTransition={startTransition}
        actions={
          canCreate ? (
            <Button variant="primary" onClick={() => setCreateOpen(true)} className="h-10 shrink-0 rounded-xl">
              <Plus size={16} />
              Create Lead
            </Button>
          ) : null
        }
      />
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {isPending
          ? "Updating leads."
          : `${pagination?.total ?? leads.length} ${(pagination?.total ?? leads.length) === 1 ? "lead" : "leads"} found.`}
      </div>
      <div aria-busy={isPending}>
        <DataTable
          rows={leads}
          columns={columns}
          isLoading={isPending}
          loadingFallback={<MyLeadsSkeleton variant="table-only" />}
          compact
          tableClassName="min-w-[1080px]"
          emptyTitle="No leads found"
          emptyDescription="Try adjusting your search or filters."
          emptyAction={canCreate ? (
            <Button type="button" variant="primary" onClick={() => setCreateOpen(true)} className="gap-1.5">
              <Plus size={16} />
              Create Lead
            </Button>
          ) : undefined}
          onRowClick={(row) => setDetailLeadId(row.id)}
          getRowAccessibleLabel={(row) => `Open details for ${getLeadDisplayName(row.name)}`}
        />
      </div>
      <GoToTopButton />
      <LeadDetailDialog
        currentUserId={user.id}
        isAdmin={user.role === "ADMIN"}
        canArchive={canArchive}
        canDelete={canDelete}
        hideFollowUpActions
        leadSources={leadSources}
      />
      {detailLeadId && (
        <LeadDetailsModal
          leadId={detailLeadId}
          currentUserId={user.id}
          isAdmin={user.role === "ADMIN"}
          canArchive={canArchive}
          canDelete={canDelete}
          hideFollowUpActions
          leadSources={leadSources}
          onClose={() => setDetailLeadId(null)}
          onUpdate={() => router.refresh()}
        />
      )}
      {canCreate && (
        <LeadEditModal
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          leadSources={leadSources}
          submitLabel="Save"
        />
      )}
      <ConfirmDialog
        open={archiveTarget !== null}
        title="Archive lead?"
        description="This will move the lead to Archived. You can restore it later."
        confirmLabel="Archive"
        cancelLabel="Cancel"
        variant="destructive"
        isLoading={archiving}
        error={archiveError}
        onConfirm={handleArchiveConfirm}
        onCancel={() => { setArchiveTarget(null); setArchiveError(null); }}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete lead?"
        description="This will permanently delete this lead. This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="destructive"
        isLoading={deleting}
        error={deleteError}
        onConfirm={handleDeleteConfirm}
        onCancel={() => { setDeleteTarget(null); setDeleteError(null); }}
      />
    </>
  );
}
