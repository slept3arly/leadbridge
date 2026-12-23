# LeadBridge Backend

> **Status:** Canonical
> **Last verified:** 2026-11-24
> **Source of truth:** `src/services/`, `src/lib/`, `src/runtime/`

## Service Layer

`src/services/` contains domain services and supporting execution and policy modules. Most service modules export a class and a singleton instance.

Lead status and activity classification identifiers are defined by Prisma enums and presented through the shared catalogs in `src/lib/lead-constants.ts`, `src/lib/activity-options.ts`, and `src/lib/activity-reasons.ts`. `REPEATED` is a selectable Sales workflow status with generic status-change history and no special transition side effects. `DETAIL_SHARED`, `POSITIVE`, and `ORDERED` are successful-response Interest values; Reasons remain valid only for `NOT_INTERESTED`. `ORDERED` is added as an additive `InterestType` enum value, preserving existing ActivityEntry records.

`src/lib/export/` contains export category definitions, policy metadata, selectable field allowlists, validation schemas, and date contracts. `src/services/export/` enforces category authorization and lead scope, shares typed filter construction between record counts and downloads, builds explicit Prisma projections from selected fields, retrieves row exports in bounded keyset pages, serializes selected CSV cells, and streams bounded UTF-8 response chunks. The legacy `/api/export` and `/api/export/count` parameters are adapted in `src/lib/export/legacy-compatibility.ts`; date-only end values cover the full UTC date while timestamp ends remain inclusive to the supplied millisecond. Sync History diagnostics pass through `src/lib/sync-error.ts` before display or export. Count and download requests are separate and do not share a database snapshot.

Daily Activity metrics are aggregated by `activityTreeRangeSql()` in `src/lib/activity-tree-query.ts`. Dashboard Sales uses one UTC day, the Monthly Daily Activity Report uses the current UTC month through today, and Manager Team analytics uses one UTC day with the direct report IDs resolved by `DashboardService.team()`. All three use the same qualifying INTERACTION + CALL/WHATSAPP entry rules, distinct-lead counts, latest successful response ordering, current lead status/owner, and deleted/archived lead exclusions. ActivityEvent timestamps use PostgreSQL `TIMESTAMP(3)` without time zone; UTC wall-clock boundaries are explicitly cast to that type to avoid session-timezone conversion. Historical events follow the lead's current owner and status because the schema does not retain event-time snapshots. Dashboard and Team use UTC half-open day intervals. The report has one zero-filled row per date. Its workbook contains Worked Leads Today, the Old and Converted branch root counts, New Created Today, and Old/New/Total outcome counts for Detail Shared, Positive, and Ordered. New Lead Follow-up is explicitly report-only: it requires a qualifying contact interaction and a linked `FOLLOW_UP_COMPLETED` entry on the same event. The expanded shared aggregation remains available to Dashboard and Team consumers but is not added as extra workbook columns.

Monthly report scope is resolved from the server actor: Admin includes eligible leads assigned to non-deleted Sales users; Manager and Senior reports include only leads currently assigned to the authenticated user; Juniors remain denied. Team analytics includes only the Manager's current non-deleted direct Junior/Senior reports, excludes the Manager's own leads, and defaults to all team members; selecting a member narrows the same shared aggregation. The report's field schema drives flat CSV headers and grouped XLSX headers. Its maximum 31 daily rows use ExcelJS's document model; ordinary and large row exports remain on the bounded CSV streaming path. Future exports should opt into XLSX only when spreadsheet presentation features justify the workbook generator.

Lead exports accept comma-separated status, source, action, response, priority, category, interest, and reason values, archive state, search, ADMIN assignee selection, lead-created date bounds, and activity date bounds. Activity date uses `ActivityEvent.occurredAt`; all selected activity entry predicates (`action`, `response`, `interest`, `reason`) are nested under the same event and same `CALL`/`WHATSAPP` `ActivityEntry`, matching the Leads table relationship semantics. Contradictory combinations (such as `activityInterest` or `activityReason` with non-contacted responses, or `activityReason` without `NOT_INTERESTED`) are rejected. Users, Providers, Sync History, and Reports also share typed filter validation and query builders between `/api/export`, `/api/export/count`, `/api/providers/sync-runs`, and `/api/reports`. Reports calendar presets (`today`, `this-week` Monday–today, `this-month`, `previous-month`, `last-7-days`, `last-30-days`, `all-time`, `custom`) resolve in UTC via `resolveExportDateRange()`. The detailed endpoint parameters and date-boundary behavior are in the API guide.

| Service | File | Purpose |
|---|---|---|
| `LeadWorkflowService` | `lead-workflow.service.ts` | Atomic manual lead creation with initial interaction; Record Progress orchestration |
| `LeadService` | `lead.service.ts` | Lead CRUD, list/paginate, search, assign, activity enrichment, change-aware updates |
| `FollowUpService` | `follow-up.service.ts` | Shared scheduling, supersession, completion, rescheduling, soft cancellation, and lead date recalculation |
| `ActivityEventService` | `activity-event.service.ts` | Activity event/entry creation, querying by lead or follow-up |
| `DashboardService` | `dashboard.service.ts` | Admin and sales dashboard aggregations |
| `AttentionService` | `attention.service.ts` | Attention center: overdue, today's, new, needs-attention leads |
| `NoteService` | `note.service.ts` | Note CRUD with optional follow-up scheduling |
| `UserService` | `user.service.ts` | User listing, pagination, assignable users |
| `ProviderService` | `provider.service.ts` | Provider CRUD, routing rules, stats |
| `ConnectorService` | `connector.service.ts` | Connector listing, sync run recording, Gmail account discovery |
| `ConnectorHealthService` | `connector-health.service.ts` | Health tracking (consecutive failures, average duration) |
| `ExecutionLockService` | `execution-lock.service.ts` | Distributed lock for connector execution |
| `SchedulerService` | `scheduler.service.ts` | Discover due connectors and execute them |
| `ParserService` | `parser.service.ts` | Parser registry access and management |
| `ParserRequestService` | `parser-request.service.ts` | Parser request listing and status updates |
| `ExportService` | `export.service.ts` | CSV record production and shared report data access; flat exports remain incremental and streamed |
| `ReportService` | `report.service.ts` | Analytics: summary, sources, assignments, status, trends |
| `SettingsService` | `settings.service.ts` | Global settings with caching and definitions |
| `DuplicateService` | `duplicate.service.ts` | Potential duplicate detection by email/phone |
| `UnmatchedEmailService` | `unmatched-email.service.ts` | Handle unmatched emails |

## Service Patterns

### Access Control

Services use `accessWhere()` to build Prisma `where` clauses based on role:

```typescript
// SALES users only see their own leads
private accessWhere(user: AppSession) {
  if (user.role === "SALES") {
    return { assignedUserId: user.id, isDeleted: false };
  }
  return { isDeleted: false }; // ADMIN sees all
}
```

### Pagination

All list endpoints use OFFSET pagination via `parseListQuery()` from `src/lib/query-builder.ts`:

```typescript
const query = parseListQuery(urlSearchParams);
// Returns: { page, pageSize, search, sortBy, sortDirection, filters, dateFrom, dateTo }
```

Search uses `ILIKE '%term%'` across 6 fields: `displayName`, `company`, `email`, `phone`, `alternatePhone`, and `leadNumber`. Lead display names are nullable; API responses and exports preserve `null`, while UI components use the display-only `Unnamed Lead` fallback.

Lead duplicate warnings compare email and each provided phone value against both stored primary and alternate phone fields. They remain potential-match warnings and do not impose uniqueness. Manual primary and alternate phones use the existing ten-digit rule. Connector phone compatibility remains unchanged; connector lead names may be absent and blank names normalize to `null`.

`ActivityReason` is shared by activity schemas and persistence. New reason labels/enum values are added through a forward Prisma migration; existing identifiers and nullable historical reasons are preserved.

Lead stores nullable `city` and nullable `district` as independent location fields. Each field is validated and normalized independently; differing values are accepted. Single-key writes affect only that key, and omitted PATCH fields remain unchanged. Lead list/detail projections return both. The generic lead list filter parser supports `filter.district`; export city filters continue to target only city. District is included in the default selectable Leads CSV projection and serializes null as an empty cell. Connector normalization still supplies city, and this change does not alter connector mappings.

### Activity Recording

Manual lead creation and Record Progress are orchestrated by `LeadWorkflowService`. Manual `POST /api/leads` requires one CALL or WHATSAPP interaction; it atomically creates the lead, SYSTEM/CREATED event, exactly one INTERACTION event, and an optional pending follow-up. Connector/import creation continues through `LeadService.create()` and does not require or fabricate a customer interaction.

`Lead.product` remains a nullable database field for historical records and compatibility. The manual lead forms and current detail/list projections omit it. The optional API input remains accepted for older clients, while `LeadService.updateFieldsInTransaction()` updates only submitted fields, so an omitted Product value is preserved. Connector imports continue mapping parsed Product values into the stored field.

`recordLeadProgress()` atomically records one genuine interaction, optionally changes status/priority/category/requirement, explicitly completes the supplied pending follow-up ID, and optionally schedules a task through the shared follow-up lifecycle service. Scheduling supersedes the one existing pending task, with completion and scheduling entries grouped into the caller's event. Interaction-only updates leave pending tasks unchanged. Manual lead creation, note-based scheduling, standalone scheduling, and completion-with-next use the same lifecycle scheduler. Activity notes remain on the activity entry; they are not converted to `Note` records or copied into `FollowUp.description`.

Follow-ups for assigned leads are assigned to the lead's responsible salesperson even when Admin performs the workflow. For an unassigned lead, the task is assigned to the acting user. Sales access remains scoped to assigned leads; lead creation remains controlled by `CREATE_LEAD` (SENIOR Sales only).

Lead PATCH and workflow field changes compare normalized values against the row read in the transaction, update only changed columns, and use `updatedAt` as a conditional concurrency token. Unchanged patches do not update lead timestamps/actor metadata or create field-history entries. Follow-up lifecycle transitions use a lead-row `FOR UPDATE` lock, reject multiple legacy pending rows as HTTP 409, and use conditional state transitions. Replacement, history, and denormalized-field recalculation are atomic. Cancellation is soft: PENDING becomes CANCELLED with server-derived `cancelledAt`; the row and activity links remain. The `FollowUp_one_pending_per_lead` partial unique index is defined in the checked-in migration as a second integrity layer. Deployment state is specific to the database selected by `DATABASE_URL`; verify the target database before relying on the index.

Interaction validation pairs CALL with `PICKED_UP`, `NOT_PICKED_UP`, `INVALID_NUMBER`, or `SWITCHED_OFF`, and WHATSAPP with `REPLIED` or `NOT_REPLIED`. Legacy `NO_RESPONSE` remains stored and readable for history, but is not an option for new interactions. Priority enums include `COLD`; MEDIUM remains the stored value displayed as “Medium”.

No business timezone is configured. Follow-up due dates persist as UTC instants. Date-only workflow values use UTC midnight; date-time values require an explicit offset. Existing browser forms submit ISO instants after local date/time selection. A business timezone/default-hour decision remains deferred.

```typescript
await prisma.$transaction(async (tx) => {
  const lead = await tx.lead.create({ data: ... });
  await activityEventService.createEvent({
    leadId: lead.id,
    type: "SYSTEM",
    entries: [{ type: "CREATED" }],
  }, tx);
  return lead;
});
```

The initial activity actor is always the authenticated caller. Follow-up assignment is derived from the lead owner and never accepted from the workflow payload. Cache invalidation runs only after a successful transaction and includes affected Sales-user dashboard/attention tags when Admin works on their lead. Activity, Note, and standalone follow-up API routes remain available for their supported edit, historical, compatibility, and schedule-only behaviors; primary interaction creation and task completion in the UI use the unified workflows.

The Manager team dashboard is cached by authenticated Manager and selected direct report, with `TAG.TEAM_DASHBOARD(managerId)` invalidating all member views for that Manager. A selected member is validated against the Manager's current direct, non-deleted Junior/Senior reports. Lead, activity, follow-up, note, and user-management mutations invalidate affected Manager tags after successful writes; ownership changes invalidate both prior and current team owners. Team pipeline metrics include archived leads, while the activity tree explicitly excludes archived leads. Team Leads filters use `filter.<name>` query parameters and are applied to rows and counts before pagination.

### Denormalized Field Maintenance

`FollowUpService.recalculateLeadFollowUpFields()` runs inside transactions whenever follow-ups change:

- `Lead.nextFollowUpAt` = MIN `dueDate` where status = PENDING
- `Lead.lastFollowUpAt` = MAX `completedAt` where status = COMPLETED

## Shared Libraries (`src/lib/`)

| File | Purpose |
|---|---|
| `prisma.ts` | Prisma client singleton with PrismaPg adapter |
| `auth.ts` | Better Auth server configuration |
| `auth-client.ts` | Better Auth client configuration |
| `session.ts` | `getSession()`, `requireSession()`, `AppSession` type |
| `api.ts` | `apiError()`, `withApiAuthorization()`, `withPermissionAuthorization()`, `handleApiError()` |
| `permissions.ts` | `Permission` enum, `can()` function for RBAC |
| `validation.ts` | Zod schemas for all request types, including manual creation and progress workflows |
| `follow-up-date.ts` | UTC instant parsing for date-only and offset-bearing workflow due dates |
| `query-builder.ts` | `parseListQuery()`, `containsSearch()`, `pagination()` helpers |
| `cache-tags.ts` | Cache tag constants and `invalidateAfterMutation()` |
| `logger.ts` | Pino logger named "leadbridge" |
| `navigation.tsx` | Navigation configuration for admin/sales |
| `utils.ts` | `cn()`, date formatting, `startOfTodayUTC()`, `daysSince()` |
| `get-error-message.ts` | Error message extraction from Axios/Error/strings |
| `service-errors.ts` | `ServiceError` class |
| `lead-constants.ts` | Status/priority/category value constants |

## Request Proxy and Authorization

`src/proxy.ts` exports Next.js `proxy()` and matches `/login`, `/admin/:path*`, and `/sales/:path*`. It checks for the Better Auth session cookie to redirect page requests without one from `/admin/*` and `/sales/*` to `/login`, and redirects requests with a cookie away from `/login` to `/`. This proxy check supports navigation flow; cookie presence alone does not authenticate or authorize a request.

Dashboard layouts use `requireSession(role)` from `src/lib/session.ts` to validate the server session and role. API route handlers use the authorization wrappers in `src/lib/api.ts` to validate sessions and enforce roles or permissions. These server-side checks are the authoritative access controls.

## Background Jobs

`src/jobs/index.ts` is empty. There is no background job system. The scheduler (`POST /api/scheduler/trigger`) must be triggered by an external cron service.
