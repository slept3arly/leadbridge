"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { RefreshCw } from "lucide-react";
import { KpiCard } from "@/components/shared/kpi-card";
import { DataTable } from "@/components/shared/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { getStatusLabel } from "@/lib/lead-constants";
import { formatSalesPrivilege } from "@/lib/permissions";
import type { TeamDashboardData, TeamMemberPerformanceRow } from "@/services/team-dashboard-helpers";

function formatShortUtcDay(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
}

export function TeamAnalyticsPanel({
  onViewMemberLeads,
}: {
  onViewMemberLeads: (memberId: string) => void;
}) {
  const [data, setData] = useState<TeamDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const requestVersion = useRef(0);

  const loadDashboard = useCallback(async () => {
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const params = selectedMemberId ? `?memberId=${encodeURIComponent(selectedMemberId)}` : "";
      const response = await axios.get<{ data: TeamDashboardData }>(`/api/team/dashboard${params}`);
      if (version !== requestVersion.current) return;
      const nextData = response.data.data;
      setData(nextData);
      if (!selectedMemberId && nextData.memberPerformance[0]) setSelectedMemberId(nextData.memberPerformance[0].userId);
    } catch {
      if (version === requestVersion.current) {
        setData(null);
        setError("Failed to load team analytics. The selected member may no longer be assigned to your team. Please retry.");
        if (selectedMemberId) setSelectedMemberId(null);
      }
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [selectedMemberId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadDashboard(), 0);
    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  if (loading && !data) {
    return (
      <div className="flex min-h-[240px] items-center justify-center rounded-2xl border border-[var(--color-border)] bg-white">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-[var(--color-brand)] border-t-transparent" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-3 rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700" role="alert">
        <p>{error}</p>
        <Button variant="secondary" size="sm" onClick={() => void loadDashboard()}>
          <RefreshCw size={14} />
          Retry
        </Button>
      </div>
    );
  }

  if (!data) return null;

  const maxTrendValue = Math.max(
    1,
    ...data.trends.map((point) => Math.max(point.leadsCreated, point.interactions)),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--color-muted)]">
          Direct team metrics only (Junior &amp; Senior). Excludes your personal leads and deleted leads. UTC day boundaries.
        </p>
        <Button variant="secondary" size="sm" onClick={() => void loadDashboard()} isLoading={loading}>
          <RefreshCw size={14} />
          Refresh
        </Button>
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-2.5 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}

      {(() => {
      const selectedMember = data.memberPerformance.find((member) => member.userId === selectedMemberId) ?? data.memberPerformance[0];
      return <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm font-semibold" htmlFor="analytics-member">Team member</label>
        <Select id="analytics-member" aria-label="Select analytics team member" value={selectedMemberId ?? ""} onChange={(event) => setSelectedMemberId(event.target.value || null)} className="h-10 min-w-56">
          {data.memberPerformance.map((member) => <option key={member.userId} value={member.userId}>{member.name} · {formatSalesPrivilege(member.salesPrivilege)}{member.active ? "" : " · Inactive"}</option>)}
        </Select>
      </div>
      {selectedMember ? <h2 className="text-lg font-semibold text-[var(--color-ink)]">Analytics for {selectedMember.name}{selectedMember.active ? "" : " (Inactive)"}</h2> : <h2 className="text-lg font-semibold">No team members assigned</h2>}
      {/* A. Selected member overview */}
      <section aria-label="Selected member overview" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <KpiCard title="Assigned Leads" count={data.overview.assignedLeads} description="Non-deleted team leads" />
        <KpiCard title="Worked Today" count={data.overview.workedLeadsToday} description="Unique leads contacted today" />
        <KpiCard title="Converted Leads" count={data.overview.convertedLeads} description="Assigned leads with converted status" />
      </section>

      {/* B. Follow-ups */}
      <section aria-label="Team follow-up metrics" className="space-y-2">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard title="Overdue Follow-ups" count={data.followUps.overdue} description="Pending records before today (UTC)" />
          <KpiCard title="Due Today" count={data.followUps.today} description="Pending records due today (UTC)" />
          <KpiCard title="Upcoming Follow-ups" count={data.followUps.upcoming} description="Pending records after today (UTC)" />
          <KpiCard title="Completed Today" count={data.followUps.completedToday} description="Completed records today (UTC)" />
        </div>
        <p className="text-[11px] text-[var(--color-muted)]">
          Follow-up counts represent rows on non-deleted team leads. Completed Today includes follow-ups auto-completed when superseded by a newer follow-up.
        </p>
      </section>

      {/* C. Today's Activity Tree */}
      <Card className="p-5">
        <CardHeader className="mb-4">
          <CardTitle className="text-base">Today&apos;s Activity Breakdown (Unique Leads)</CardTitle>
        </CardHeader>
        <div className="grid gap-4 md:grid-cols-2">
          {data.activityTree.map((branch) => (
            <div key={branch.status} className="space-y-3 rounded-xl border border-[var(--color-border)] bg-slate-50/60 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[var(--color-ink)]">
                  {getStatusLabel(branch.status)} Leads Worked
                </span>
                <span className="text-lg font-bold tabular-nums text-[var(--color-ink)]">
                  {branch.leadCount}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 border border-[var(--color-border)]">
                  <span className="text-[var(--color-muted)]">Calls</span>
                  <span className="font-semibold tabular-nums">{branch.callCount}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 border border-[var(--color-border)]">
                  <span className="text-[var(--color-muted)]">WhatsApp</span>
                  <span className="font-semibold tabular-nums">{branch.whatsappCount}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 border border-emerald-200">
                  <span className="text-emerald-900">Responded</span>
                  <span className="font-semibold tabular-nums text-emerald-900">{branch.respondedCount}</span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 border border-slate-200">
                  <span className="text-slate-700">No Response</span>
                  <span className="font-semibold tabular-nums text-slate-700">{branch.noResponseCount}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                <div className="rounded-lg bg-indigo-50 px-2.5 py-2 border border-indigo-200">
                  <p className="text-[10px] text-indigo-800">Detail Shared</p>
                  <p className="font-bold tabular-nums text-indigo-950">{branch.detailSharedCount}</p>
                </div>
                <div className="rounded-lg bg-emerald-50 px-2.5 py-2 border border-emerald-200">
                  <p className="text-[10px] text-emerald-800">Positive</p>
                  <p className="font-bold tabular-nums text-emerald-950">{branch.positiveCount}</p>
                </div>
                <div className="rounded-lg bg-violet-50 px-2.5 py-2 border border-violet-200">
                  <p className="text-[10px] text-violet-800">Ordered</p>
                  <p className="font-bold tabular-nums text-violet-950">{branch.orderedCount}</p>
                </div>
                <div className="rounded-lg bg-rose-50 px-2.5 py-2 border border-rose-200">
                  <p className="text-[10px] text-rose-800">Not Interested</p>
                  <p className="font-bold tabular-nums text-rose-950">{branch.notInterestedCount}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[11px] text-[var(--color-muted)]">
          Activity tree covers non-archived, non-deleted New/Old leads contacted today (UTC). Each lead is counted once under its latest responded outcome.
        </p>
      </Card>

      {/* D. Lead Pipeline & F. 7-Day Trends */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <CardHeader className="mb-4">
            <CardTitle className="text-base">Lead Pipeline (Unique Leads)</CardTitle>
          </CardHeader>
          <div className="space-y-4">
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.04em] text-[var(--color-muted)]">
                Primary Statuses
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {data.pipeline.canonical.map((item) => (
                  <div key={item.status} className="rounded-xl border border-[var(--color-border)] bg-slate-50/70 p-3">
                    <Badge label={getStatusLabel(item.status)} toneKey={item.status} className="mb-2" />
                    <p className="text-xl font-bold tabular-nums text-[var(--color-ink)]">{item.count}</p>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.04em] text-[var(--color-muted)]">
                Legacy Statuses
              </p>
              <div className="grid grid-cols-3 gap-2">
                {data.pipeline.legacy.map((item) => (
                  <div key={item.status} className="rounded-xl border border-dashed border-[var(--color-border)] bg-white p-3">
                    <Badge label={getStatusLabel(item.status)} toneKey={item.status} className="mb-1.5" />
                    <p className="text-lg font-semibold tabular-nums text-[var(--color-ink)]">{item.count}</p>
                  </div>
                ))}
              </div>
            </div>
            <p className="text-[11px] text-[var(--color-muted)]">
              Excludes deleted leads. Includes archived leads to match existing pipeline status summaries.
            </p>
          </div>
        </Card>

        <Card className="p-5">
          <CardHeader className="mb-4">
            <CardTitle className="text-base">7-Day Trends (UTC)</CardTitle>
          </CardHeader>
          <div className="space-y-2.5">
            {data.trends.map((point) => (
              <div key={point.date} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--color-ink)]">{formatShortUtcDay(point.date)}</span>
                  <span className="tabular-nums text-[var(--color-muted)]">
                    {point.leadsCreated} leads · {point.interactions} interactions
                  </span>
                </div>
                <div className="grid gap-1">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-[var(--color-ink)] transition-all"
                      style={{ width: `${Math.round((point.leadsCreated / maxTrendValue) * 100)}%` }}
                    />
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-slate-400 transition-all"
                      style={{ width: `${Math.round((point.interactions / maxTrendValue) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-[var(--color-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[var(--color-ink)]" /> Leads created (unique leads)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-slate-400" /> Interactions logged (activity entries)
            </span>
          </div>
        </Card>
      </div>
      </>;
      })()}

      {/* E. Member Performance */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-[var(--color-ink)]">Member Performance</h3>
          <p className="text-xs text-[var(--color-muted)] tabular-nums">
            Selected member today: {data.memberPerformance.find((member) => member.userId === selectedMemberId)?.calls ?? 0} calls · {data.memberPerformance.find((member) => member.userId === selectedMemberId)?.whatsapp ?? 0} WhatsApp · {data.memberPerformance.find((member) => member.userId === selectedMemberId)?.responses ?? 0} responses
          </p>
        </div>
        <DataTable
          rows={data.memberPerformance}
          compact
          tableClassName="min-w-[960px] table-fixed"
          emptyTitle="No team members assigned"
          emptyDescription="Add a Junior or Senior salesperson on the Team Members tab to see performance metrics."
          columns={[
            {
              key: "name",
              header: "Name",
              headerClassName: "w-[170px]",
              className: "w-[170px]",
              render: (row: TeamMemberPerformanceRow) => <button type="button" className="block max-w-full truncate text-left font-semibold text-[var(--color-brand)] hover:underline" title={row.name} onClick={() => setSelectedMemberId(row.userId)}>{row.name}</button>,
            },
            {
              key: "salesPrivilege",
              header: "Privilege",
              headerClassName: "w-24",
              className: "w-24",
              render: (row: TeamMemberPerformanceRow) => (
                <Badge label={formatSalesPrivilege(row.salesPrivilege)} toneKey={row.salesPrivilege} className="whitespace-nowrap" />
              ),
            },
            {
              key: "active",
              header: "Status",
              headerClassName: "w-24",
              className: "w-24",
              render: (row: TeamMemberPerformanceRow) => (
                <Badge label={row.active ? "Active" : "Inactive"} toneKey={row.active ? "Active" : "Inactive"} className="whitespace-nowrap" />
              ),
            },
            {
              key: "assignedLeads",
              header: "Assigned",
              headerClassName: "w-24 text-right",
              className: "w-24 text-right tabular-nums",
              render: (row: TeamMemberPerformanceRow) => row.assignedLeads,
            },
            {
              key: "workedToday",
              header: "Worked Today",
              headerClassName: "w-28 text-right",
              className: "w-28 text-right tabular-nums",
              render: (row: TeamMemberPerformanceRow) => row.workedToday,
            },
            {
              key: "calls",
              header: "Calls",
              headerClassName: "w-20 text-right",
              className: "w-20 text-right tabular-nums",
              render: (row: TeamMemberPerformanceRow) => row.calls,
            },
            {
              key: "whatsapp",
              header: "WhatsApp",
              headerClassName: "w-24 text-right",
              className: "w-24 text-right tabular-nums",
              render: (row: TeamMemberPerformanceRow) => row.whatsapp,
            },
            {
              key: "responses",
              header: "Responses",
              headerClassName: "w-24 text-right",
              className: "w-24 text-right tabular-nums",
              render: (row: TeamMemberPerformanceRow) => row.responses,
            },
            {
              key: "convertedLeads",
              header: "Converted",
              headerClassName: "w-24 text-right",
              className: "w-24 text-right tabular-nums",
              render: (row: TeamMemberPerformanceRow) => row.convertedLeads,
            },
            {
              key: "viewLeads",
              header: "Leads",
              headerClassName: "w-28 text-center",
              className: "w-28 text-center",
              render: (row: TeamMemberPerformanceRow) => (
                <Button variant="secondary" size="sm" onClick={() => onViewMemberLeads(row.userId)}>
                  View Leads
                </Button>
              ),
            },
          ]}
        />
      </div>
    </div>
  );
}
