"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCrmSync } from "@/hooks/use-crm-sync";
import { CRM_MUTATION_ENTITY_TYPES } from "@/lib/crm-sync";
import { KpiCard } from "@/components/shared/kpi-card";
import { ACTIVITY_ACTION_OPTIONS, getActivityInterestLabel, getActivityResponseLabel } from "@/lib/activity-options";
import { getStatusLabel } from "@/lib/lead-constants";
import { buildActivityTreeHref, type ActivityTreeFlow } from "@/lib/activity-tree";
import { MonthlyReportDownload } from "@/components/sales/monthly-report-download";

interface AttentionCounts {
  todayFollowUpCount: number;
  overdueFollowUpCount: number;
  upcomingFollowUpCount: number;
}

interface SalesDashboardData {
  cards: { myLeads: number; myOpenLeads: number; myClosedLeads: number };
  attention: AttentionCounts;
  canExport: boolean;
  activityTree: ActivityTreeBranch[];
  workedLeadsToday: number;
}

interface ActivityTreeBranch {
  status: "NEW" | "OLD" | "CONVERTED";
  leadCount: number;
  createdTodayCount: number;
  createdBeforeTodayCount: number;
  callCount: number;
  whatsappCount: number;
  respondedCount: number;
  noResponseCount: number;
  interestedCount: number;
  notInterestedCount: number;
  detailSharedCount: number;
  positiveCount: number;
  orderedCount: number;
}

function ActivityNode({
  label,
  count,
  kind,
  href,
}: {
  label: string;
  count: number;
  kind: "root" | "oldBranch" | "newBranch" | "convertedBranch" | "method" | "responded" | "noResponse" | "interested" | "notInterested" | "detail" | "positive" | "ordered";
  href?: string;
}) {
  const styles = {
    root: "min-h-8 rounded-full border border-[var(--color-ink)] bg-[var(--color-ink)] px-3 py-1.5 text-white group-hover:bg-slate-800",
    oldBranch: "min-h-11 rounded-xl border border-slate-800 bg-slate-800 px-4 py-2.5 text-white shadow-sm",
    newBranch: "min-h-11 rounded-xl border border-[var(--color-brand)] bg-[var(--color-brand)] px-4 py-2.5 text-white shadow-sm",
    convertedBranch: "min-h-11 rounded-xl border border-emerald-700 bg-emerald-700 px-4 py-2.5 text-white shadow-sm",
    method: "min-h-10 rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2 text-[var(--color-ink)] group-hover:border-[var(--color-brand)] group-hover:bg-blue-50/40",
    responded: "min-h-10 rounded-xl border border-emerald-300 bg-emerald-50/70 px-3.5 py-2 text-emerald-950",
    noResponse: "min-h-10 rounded-xl border border-dashed border-slate-300 bg-slate-100/90 px-3.5 py-2 text-slate-700",
    interested: "min-h-10 rounded-xl border border-blue-300 bg-blue-50/70 px-3.5 py-2 text-blue-950",
    notInterested: "min-h-10 rounded-xl border border-dashed border-rose-200 bg-rose-50/60 px-3.5 py-2 text-rose-900",
    detail: "min-h-9 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-indigo-950",
    positive: "min-h-9 rounded-xl border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-emerald-950",
    ordered: "min-h-9 rounded-xl border border-violet-300 bg-violet-50/70 px-3 py-2 text-violet-950",
  };
  const labelStyles = {
    root: "text-xs font-semibold text-white",
    oldBranch: "text-sm font-semibold text-white",
    newBranch: "text-sm font-semibold text-white",
    convertedBranch: "text-sm font-semibold text-white",
    method: "text-xs font-semibold text-[var(--color-ink)]",
    responded: "text-xs font-medium text-emerald-950",
    noResponse: "text-xs font-medium text-slate-700",
    interested: "text-xs font-medium text-blue-950",
    notInterested: "text-xs font-medium text-rose-900",
    detail: "text-xs font-medium text-indigo-950",
    positive: "text-xs font-medium text-emerald-950",
    ordered: "text-xs font-medium text-violet-950",
  };
  const countStyles = {
    root: "text-sm font-bold",
    oldBranch: "text-lg font-bold",
    newBranch: "text-lg font-bold",
    convertedBranch: "text-lg font-bold",
    method: "text-base font-bold",
    responded: "text-base font-bold",
    noResponse: "text-base font-bold",
    interested: "text-base font-bold",
    notInterested: "text-base font-bold",
    detail: "text-sm font-bold",
    positive: "text-sm font-bold",
    ordered: "text-sm font-bold",
  };
  const countColorStyles = {
    root: "text-white",
    oldBranch: "text-white",
    newBranch: "text-white",
    convertedBranch: "text-white",
    method: "text-[var(--color-ink)]",
    responded: "text-[var(--color-success)]",
    noResponse: "text-slate-700",
    interested: "text-[var(--color-brand)]",
    notInterested: "text-[var(--color-danger)]",
    detail: "text-indigo-950",
    positive: "text-emerald-950",
    ordered: "text-violet-950",
  };

  const content = (
      <div className={`flex w-full items-center justify-between gap-2 ${styles[kind]}`}>
        <span className={`min-w-0 truncate ${labelStyles[kind]}`}>{label}</span>
        <span className={`shrink-0 tabular-nums ${countColorStyles[kind]} ${countStyles[kind]}`}>{count}</span>
      </div>
  );
  const className = `${kind === "root" ? "inline-flex w-fit max-w-full" : "block"} group min-w-0 rounded-xl transition-all hover:-translate-y-[1px] hover:shadow-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[var(--color-brand)] focus-visible:ring-offset-2`;
  return href ? <Link href={href} className={className}>{content}</Link> : <div className={className}>{content}</div>;
}

function ContactMethodMergeConnector() {
  return (
    <div aria-hidden="true" className="relative h-8">
      <span className="absolute left-1/4 top-0 h-3 border-l-2 border-slate-400" />
      <span className="absolute left-3/4 top-0 h-3 border-l-2 border-slate-400" />
      <span className="absolute left-1/4 right-1/4 top-3 border-t-2 border-slate-400" />
      <span className="absolute left-1/2 top-3 h-2 -translate-x-1/2 border-l-2 border-slate-400" />
      <span className="absolute left-1/4 right-1/4 top-5 border-t-2 border-slate-400" />
      <span className="absolute left-1/4 top-5 h-3 border-l-2 border-slate-400" />
      <span className="absolute left-3/4 top-5 h-3 border-l-2 border-slate-400" />
    </div>
  );
}

function DescendantConnector({ parentX, columns }: { parentX: string; columns: 2 | 3 }) {
  const side = columns === 2 ? "25%" : "16.6667%";
  const childCenters = columns === 2 ? ["25%", "75%"] : ["16.6667%", "50%", "83.3333%"];
  return (
    <div aria-hidden="true" className="relative h-6">
      <span className="absolute top-0 h-3 border-l-2 border-slate-400" style={{ left: parentX }} />
      <span className="absolute top-3 border-t-2 border-slate-400" style={{ left: side, right: side }} />
      {childCenters.map((center) => <span key={center} className="absolute top-3 h-3 border-l-2 border-slate-400" style={{ left: center }} />)}
    </div>
  );
}

function ActivityBranch({ branch }: { branch: ActivityTreeBranch }) {
  const flowHref = (flow: ActivityTreeFlow) => buildActivityTreeHref({ status: branch.status, flow });
  return (
    <section className="min-w-0 rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)] p-3.5 shadow-sm" aria-label={`${getStatusLabel(branch.status)} Leads activity`}>
      <div>
        <ActivityNode label={`${getStatusLabel(branch.status)} Leads`} count={branch.leadCount} kind={branch.status === "OLD" ? "oldBranch" : branch.status === "CONVERTED" ? "convertedBranch" : "newBranch"} href={buildActivityTreeHref({ status: branch.status, flow: "worked" })} />
      </div>
      {branch.status === "NEW" && <>
        <DescendantConnector parentX="50%" columns={2} />
        <div className="grid min-w-0 grid-cols-2">
          <div className="px-1"><ActivityNode label="Created Today" count={branch.createdTodayCount} kind="method" /></div>
          <div className="px-1"><ActivityNode label="Created Before Today" count={branch.createdBeforeTodayCount} kind="method" /></div>
        </div>
        <p className="mt-3 text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--color-muted)]">Today&apos;s activity by contact method</p>
      </>}
      <DescendantConnector parentX="50%" columns={2} />
      <div className="grid min-w-0 grid-cols-2">
        <div className="px-1"><ActivityNode label={ACTIVITY_ACTION_OPTIONS[0].label} count={branch.callCount} kind="method" href={buildActivityTreeHref({ status: branch.status, action: "CALL", flow: "call" })} /></div>
        <div className="px-1"><ActivityNode label={ACTIVITY_ACTION_OPTIONS[1].label} count={branch.whatsappCount} kind="method" href={buildActivityTreeHref({ status: branch.status, action: "WHATSAPP", flow: "whatsapp" })} /></div>
      </div>
      <ContactMethodMergeConnector />
      <div className="grid min-w-0 grid-cols-2">
        <div className="px-1"><ActivityNode label="Responded" count={branch.respondedCount} kind="responded" href={flowHref("responded")} /></div>
        <div className="px-1"><ActivityNode label={getActivityResponseLabel("NO_RESPONSE")} count={branch.noResponseCount} kind="noResponse" href={flowHref("no-response")} /></div>
      </div>
      <DescendantConnector parentX="25%" columns={2} />
      <div className="grid min-w-0 grid-cols-2">
        <div className="px-1"><ActivityNode label="Interested" count={branch.interestedCount} kind="interested" href={flowHref("interested")} /></div>
        <div className="px-1"><ActivityNode label={getActivityInterestLabel("NOT_INTERESTED")} count={branch.notInterestedCount} kind="notInterested" href={flowHref("not-interested")} /></div>
      </div>
      <DescendantConnector parentX="25%" columns={3} />
      <div className="grid min-w-0 grid-cols-3">
        <div className="px-1"><ActivityNode label={getActivityInterestLabel("DETAIL_SHARED")} count={branch.detailSharedCount} kind="detail" href={flowHref("detail-shared")} /></div>
        <div className="px-1"><ActivityNode label={getActivityInterestLabel("POSITIVE")} count={branch.positiveCount} kind="positive" href={flowHref("positive")} /></div>
        <div className="px-1"><ActivityNode label={getActivityInterestLabel("ORDERED")} count={branch.orderedCount} kind="ordered" href={flowHref("ordered")} /></div>
      </div>
    </section>
  );
}

export function SalesDashboardClient({ data }: { data: SalesDashboardData }) {
  const router = useRouter();
  useCrmSync({ entityTypes: CRM_MUTATION_ENTITY_TYPES, onRefresh: () => router.refresh() });

  return (
    <div className="space-y-8">

      {/* Section 1: What Needs My Attention */}
      <section>
        <h2 className="mb-4 text-base font-semibold text-ink">What Needs My Attention</h2>
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-3">
          <KpiCard
            title="Overdue Follow-ups"
            count={data.attention.overdueFollowUpCount}
            description="Past due and still awaiting completion."
            href="/sales/my-leads?filter.followUp=overdue"
          />
          <KpiCard
            title="Today's Follow-ups"
            count={data.attention.todayFollowUpCount}
            description="Follow-ups scheduled for today."
            href="/sales/my-leads?filter.followUp=today"
          />
          <KpiCard
            title="Upcoming Follow-ups"
            count={data.attention.upcomingFollowUpCount}
            description="Follow-ups scheduled after today."
            href="/sales/my-leads?filter.followUp=upcoming"
          />
        </div>
      </section>

      {/* Section 2: Today's Activity */}
      <section>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold text-ink">Today&apos;s Activity</h2>
            <ActivityNode label="Worked Leads Today" count={data.workedLeadsToday} kind="root" href={buildActivityTreeHref({ flow: "worked" })} />
          </div>
          {data.canExport && <MonthlyReportDownload />}
          <p className="w-full text-xs text-[var(--color-muted)]">Each lead is counted once in outcomes, even if contacted by both methods.</p>
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-3">
          {(["OLD", "NEW", "CONVERTED"] as const).map((status) => {
            const branch = data.activityTree.find((item) => item.status === status);
            return branch ? <ActivityBranch key={status} branch={branch} /> : null;
          })}
        </div>
      </section>

    </div>
  );
}
