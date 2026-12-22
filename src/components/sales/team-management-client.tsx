"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import axios from "axios";
import { Plus, Eye, Users, ContactRound, Lock, BarChart3 } from "lucide-react";
import { DataTable } from "@/components/shared/data-table";
import { SearchToolbar } from "@/components/shared/search-toolbar";
import { DateTimeDisplay } from "@/components/shared/date-time-display";
import { LeadDetailsModal } from "@/components/sales/lead-details-modal";
import { TeamMemberModal } from "@/components/sales/team-member-modal";
import { TeamAnalyticsPanel } from "@/components/sales/team-analytics-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { useHydrated } from "@/hooks/use-hydrated";
import { formatSalesPrivilege } from "@/lib/permissions";
import { formatDate } from "@/lib/utils";
import { LEAD_STATUSES } from "@/lib/lead-constants";

export type SerializedTeamMember = {
  id: string;
  name: string;
  email: string;
  salesPrivilege: "JUNIOR" | "SENIOR";
  active: boolean;
  assignedLeads: number;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SerializedTeamLead = {
  id: string;
  leadNumber: string;
  name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  priority: string;
  nextFollowUpAt: string | null;
  updatedAt: string;
  assignedUser: { id: string; name: string } | null;
  source: { id: string; name: string } | null;
};

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export function TeamManagementClient({
  currentUserId,
  initialMembers,
  initialMembersPagination,
}: {
  currentUserId: string;
  initialMembers: SerializedTeamMember[];
  initialMembersPagination: Pagination;
}) {
  const hydrated = useHydrated();
  const timeZone = hydrated ? undefined : "UTC";

  const [tab, setTab] = useState<"members" | "leads" | "analytics">("members");
  const [members, setMembers] = useState<SerializedTeamMember[]>(initialMembers);
  const [membersPagination, setMembersPagination] = useState<Pagination>(initialMembersPagination);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberPrivilegeFilter, setMemberPrivilegeFilter] = useState("");
  const [memberActiveFilter, setMemberActiveFilter] = useState("");
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<SerializedTeamMember | null>(null);

  const [leads, setLeads] = useState<SerializedTeamLead[]>([]);
  const [leadsPagination, setLeadsPagination] = useState<Pagination>({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
  const [leadsSearch, setLeadsSearch] = useState("");
  const [leadsOwnerFilter, setLeadsOwnerFilter] = useState("");
  const [leadsStatusFilter, setLeadsStatusFilter] = useState("");
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [leadsError, setLeadsError] = useState<string | null>(null);
  const [activeLeadId, setActiveLeadId] = useState<string | null>(null);
  const leadsRequest = useRef(0);

  const fetchMembers = useCallback(async (page = 1) => {
    setMembersLoading(true);
    setMembersError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "25" });
      if (memberSearch.trim()) params.set("search", memberSearch.trim());
      if (memberPrivilegeFilter) params.set("salesPrivilege", memberPrivilegeFilter);
      if (memberActiveFilter) params.set("active", memberActiveFilter);
      const { data } = await axios.get(`/api/team?${params.toString()}`);
      setMembers(data.data ?? []);
      setMembersPagination(data.pagination ?? { page: 1, pageSize: 25, total: 0, totalPages: 1 });
    } catch {
      setMembersError("Failed to load team members. Please try again.");
    } finally {
      setMembersLoading(false);
    }
  }, [memberSearch, memberPrivilegeFilter, memberActiveFilter]);

  const fetchLeads = useCallback(async (page = 1) => {
    const requestId = ++leadsRequest.current;
    setLeadsLoading(true);
    setLeadsError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: "25" });
      if (leadsSearch.trim()) params.set("search", leadsSearch.trim());
      if (leadsOwnerFilter) params.set("filter.assignedUserId", leadsOwnerFilter);
      if (leadsStatusFilter) params.set("filter.status", leadsStatusFilter);
      const { data } = await axios.get(`/api/team/leads?${params.toString()}`);
      if (requestId !== leadsRequest.current) return;
      setLeads(data.data ?? []);
      setLeadsPagination(data.pagination ?? { page: 1, pageSize: 25, total: 0, totalPages: 1 });
    } catch {
      if (requestId === leadsRequest.current) {
        setLeads([]);
        setLeadsError("Failed to load team leads. Please try again.");
      }
    } finally {
      if (requestId === leadsRequest.current) setLeadsLoading(false);
    }
  }, [leadsSearch, leadsOwnerFilter, leadsStatusFilter]);


  useEffect(() => {
    if (tab !== "members") return;
    const timer = window.setTimeout(() => {
      void fetchMembers(1);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [tab, memberSearch, memberPrivilegeFilter, memberActiveFilter, fetchMembers]);

  useEffect(() => {
    if (tab !== "leads") return;
    const timer = window.setTimeout(() => {
      void fetchLeads(1);
    }, 200);
    return () => {
      window.clearTimeout(timer);
      leadsRequest.current += 1;
    };
  }, [tab, leadsSearch, leadsOwnerFilter, leadsStatusFilter, fetchLeads]);

  const openCreate = () => {
    setSelectedMember(null);
    setModalOpen(true);
  };

  const openEdit = (member: SerializedTeamMember) => {
    setSelectedMember(member);
    setModalOpen(true);
  };

  const viewMemberLeads = (memberId: string) => {
    setLeadsOwnerFilter(memberId);
    setTab("leads");
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Team management views" className="inline-flex items-center rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "members"}
            onClick={() => setTab("members")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === "members" ? "bg-white text-[var(--color-ink)] shadow-sm" : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
            }`}
          >
            <Users size={16} />
            Team Members
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "leads"}
            onClick={() => setTab("leads")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === "leads" ? "bg-white text-[var(--color-ink)] shadow-sm" : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
            }`}
          >
            <ContactRound size={16} />
            Team Leads
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "analytics"}
            onClick={() => setTab("analytics")}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
              tab === "analytics" ? "bg-white text-[var(--color-ink)] shadow-sm" : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
            }`}
          >
            <BarChart3 size={16} />
            Analytics
          </button>
        </div>

        {tab === "members" && (
          <Button variant="secondary" onClick={openCreate} className="h-10">
            <Plus size={16} />
            Add Team Member
          </Button>
        )}
      </div>

      {tab === "analytics" ? (
        <TeamAnalyticsPanel onViewMemberLeads={viewMemberLeads} />
      ) : tab === "members" ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <SearchToolbar
                value={memberSearch}
                onChange={setMemberSearch}
                placeholder="Search team members..."
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Filter by privilege"
                value={memberPrivilegeFilter}
                onChange={(e) => setMemberPrivilegeFilter(e.target.value)}
                className="h-10 w-36"
              >
                <option value="">All Privileges</option>
                <option value="SENIOR">Senior</option>
                <option value="JUNIOR">Junior</option>
              </Select>
              <Select
                aria-label="Filter by status"
                value={memberActiveFilter}
                onChange={(e) => setMemberActiveFilter(e.target.value)}
                className="h-10 w-32"
              >
                <option value="">All Status</option>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </Select>
            </div>
          </div>

          {membersError && (
            <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              {membersError}
            </p>
          )}

          <DataTable
            rows={members}
            compact
            tableClassName="min-w-[1060px] table-fixed"
            isLoading={membersLoading}
            emptyTitle="No team members assigned"
            emptyDescription="Add a Junior or Senior salesperson to start building your team."
            emptyAction={
              <Button variant="secondary" onClick={openCreate}>
                <Plus size={16} />
                Add Team Member
              </Button>
            }
            columns={[
              {
                key: "avatar",
                header: "",
                headerClassName: "w-14",
                className: "w-14",
                render: (member: SerializedTeamMember) => (
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-600">
                    {member.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                  </div>
                ),
              },
              {
                key: "name",
                header: "Name",
                headerClassName: "w-[170px]",
                className: "w-[170px]",
                render: (member: SerializedTeamMember) => <span className="block truncate font-semibold" title={member.name}>{member.name}</span>,
              },
              {
                key: "email",
                header: "Email",
                headerClassName: "w-[220px]",
                className: "w-[220px]",
                render: (member: SerializedTeamMember) => <span className="block truncate" title={member.email}>{member.email}</span>,
              },
              {
                key: "salesPrivilege",
                header: "Privilege",
                headerClassName: "w-28",
                className: "w-28",
                render: (member: SerializedTeamMember) => (
                  <Badge label={formatSalesPrivilege(member.salesPrivilege)} toneKey={member.salesPrivilege} className="whitespace-nowrap" />
                ),
              },
              {
                key: "active",
                header: "Status",
                headerClassName: "w-24",
                className: "w-24",
                render: (member: SerializedTeamMember) => (
                  <Badge label={member.active ? "Active" : "Inactive"} toneKey={member.active ? "Active" : "Inactive"} className="whitespace-nowrap" />
                ),
              },
              {
                key: "assignedLeads",
                header: "Leads",
                headerClassName: "w-20 text-right",
                className: "w-20 text-right tabular-nums",
                render: (member: SerializedTeamMember) => member.assignedLeads,
              },
              {
                key: "lastLoginAt",
                header: "Last Login",
                headerClassName: "w-[140px]",
                className: "w-[140px] whitespace-nowrap",
                render: (member: SerializedTeamMember) => <DateTimeDisplay date={member.lastLoginAt} fallback="-" className="text-sm" />,
              },
              {
                key: "createdAt",
                header: "Created",
                headerClassName: "w-[120px]",
                className: "w-[120px] whitespace-nowrap",
                render: (member: SerializedTeamMember) => formatDate(member.createdAt, "-", timeZone),
              },
              {
                key: "actions",
                header: "Actions",
                headerClassName: "w-[160px] text-center",
                className: "w-[160px] text-center",
                render: (member: SerializedTeamMember) => (
                  <div className="flex items-center justify-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => viewMemberLeads(member.id)}>
                      Leads
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => openEdit(member)}>
                      Edit
                    </Button>
                  </div>
                ),
              },
            ]}
          />

          {membersPagination.totalPages > 1 && (
            <div className="flex items-center justify-end gap-2">
              <span className="text-sm text-[var(--color-muted)] tabular-nums">
                Page {membersPagination.page} of {membersPagination.totalPages} ({membersPagination.total})
              </span>
              <Button variant="secondary" size="sm" disabled={membersPagination.page <= 1} onClick={() => void fetchMembers(membersPagination.page - 1)}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={membersPagination.page >= membersPagination.totalPages} onClick={() => void fetchMembers(membersPagination.page + 1)}>
                Next
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-medium text-indigo-800" role="status">
            <Lock size={14} className="shrink-0" />
            Read-only view of leads assigned to your direct team members. Your own leads are in My Leads.
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <SearchToolbar
                value={leadsSearch}
                onChange={setLeadsSearch}
                placeholder="Search team leads..."
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Filter by team member"
                value={leadsOwnerFilter}
                onChange={(e) => setLeadsOwnerFilter(e.target.value)}
                className="h-10 w-44"
              >
                <option value="">All Team Members</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filter by lead status"
                value={leadsStatusFilter}
                onChange={(e) => setLeadsStatusFilter(e.target.value)}
                className="h-10 w-36"
              >
                <option value="">All Status</option>
                {LEAD_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
              <Button variant="secondary" size="sm" onClick={() => {
                setLeadsSearch("");
                setLeadsOwnerFilter("");
                setLeadsStatusFilter("");
                setLeadsPagination((current) => ({ ...current, page: 1 }));
              }}>Clear All</Button>
            </div>
          </div>

          {leadsError && (
            <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              {leadsError}
            </p>
          )}

          <DataTable
            rows={leads}
            compact
            tableClassName="min-w-[1040px] table-fixed"
            isLoading={leadsLoading}
            emptyTitle="No team leads found"
            emptyDescription="No leads match your current filter for your assigned team members."
            columns={[
              {
                key: "owner",
                header: "Owner",
                headerClassName: "w-[150px]",
                className: "w-[150px]",
                render: (lead: SerializedTeamLead) => (
                  <span className="block truncate font-semibold text-[var(--color-ink)]" title={lead.assignedUser?.name ?? "-"}>
                    {lead.assignedUser?.name ?? "-"}
                  </span>
                ),
              },
              {
                key: "name",
                header: "Lead",
                headerClassName: "w-[200px]",
                className: "w-[200px]",
                render: (lead: SerializedTeamLead) => (
                  <div className="min-w-0">
                    <p className="truncate font-medium">{lead.name || lead.leadNumber}</p>
                    {lead.company && <p className="truncate text-xs text-[var(--color-muted)]">{lead.company}</p>}
                  </div>
                ),
              },
              {
                key: "contact",
                header: "Contact",
                headerClassName: "w-[170px]",
                className: "w-[170px]",
                render: (lead: SerializedTeamLead) => (
                  <div className="min-w-0 text-xs">
                    {lead.phone && <p className="truncate">{lead.phone}</p>}
                    {lead.email && <p className="truncate text-[var(--color-muted)]">{lead.email}</p>}
                    {!lead.phone && !lead.email && <span className="text-[var(--color-muted)]">-</span>}
                  </div>
                ),
              },
              {
                key: "status",
                header: "Status",
                headerClassName: "w-28",
                className: "w-28",
                render: (lead: SerializedTeamLead) => <Badge label={lead.status} toneKey={lead.status} className="whitespace-nowrap" />,
              },
              {
                key: "priority",
                header: "Priority",
                headerClassName: "w-24",
                className: "w-24",
                render: (lead: SerializedTeamLead) => <Badge label={lead.priority} toneKey={lead.priority} className="whitespace-nowrap" />,
              },
              {
                key: "updatedAt",
                header: "Updated",
                headerClassName: "w-[130px]",
                className: "w-[130px] whitespace-nowrap",
                render: (lead: SerializedTeamLead) => formatDate(lead.updatedAt, "-", timeZone),
              },
              {
                key: "view",
                header: "View",
                headerClassName: "w-24 text-center",
                className: "w-24 text-center",
                render: (lead: SerializedTeamLead) => (
                  <Button variant="secondary" size="sm" onClick={() => setActiveLeadId(lead.id)}>
                    <Eye size={14} />
                    View
                  </Button>
                ),
              },
            ]}
          />

          {leadsPagination.totalPages > 1 && (
            <div className="flex items-center justify-end gap-2">
              <span className="text-sm text-[var(--color-muted)] tabular-nums">
                Page {leadsPagination.page} of {leadsPagination.totalPages} ({leadsPagination.total})
              </span>
              <Button variant="secondary" size="sm" disabled={leadsPagination.page <= 1} onClick={() => void fetchLeads(leadsPagination.page - 1)}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={leadsPagination.page >= leadsPagination.totalPages} onClick={() => void fetchLeads(leadsPagination.page + 1)}>
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      <TeamMemberModal
        key={selectedMember ? selectedMember.id : "new-team-member"}
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setSelectedMember(null);
        }}
        member={selectedMember}
        onSaved={() => void fetchMembers(membersPagination.page)}
      />

      {activeLeadId && (
        <LeadDetailsModal
          leadId={activeLeadId}
          currentUserId={currentUserId}
          isAdmin={false}
          canArchive={false}
          canDelete={false}
          hideFollowUpActions
          readOnly
          onClose={() => setActiveLeadId(null)}
        />
      )}
    </div>
  );
}
