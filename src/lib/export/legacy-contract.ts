/** Query keys accepted by the live GET /api/export compatibility route. */
export const LEGACY_EXPORT_QUERY_PARAMETERS = {
  leads: [
    "type", "format", "status", "assignedUserId", "from", "to", "search", "source", "activityDate",
    "activityFrom", "activityTo", "activityAction", "activityResponse", "priority", "category",
    "activityInterest", "activityReason", "archived", "columns",
  ],
  users: ["type", "format", "columns", "search", "role", "active", "banned", "salesPrivilege", "designation", "from", "to"],
  providers: ["type", "format", "columns", "active", "sourceType"],
  "sync-history": ["type", "format", "from", "to", "connectorId", "status", "errorOutcome"],
  reports: ["type", "format", "from", "to", "source", "owner", "status"],
  "monthly-daily-activity": ["type", "format"],
  activities: ["type", "format"],
  "follow-ups": ["type", "format"],
  notes: ["type", "format"],
  connectors: ["type", "format"],
} as const;

/** Backward-compatible default field selections for GET /api/export. */
export const LEGACY_EXPORT_COLUMNS = {
  leads: ["serialNumber", "name", "company", "phone", "status", "city", "district", "state", "source"],
  users: ["name", "email", "role", "active", "employeeCode", "designation", "phone", "createdAt"],
  providers: ["name", "slug", "sourceType", "active", "createdAt"],
  "sync-history": ["runId", "connector", "type", "status", "startedAt", "completedAt", "recordsSeen", "recordsCreated", "recordsUpdated", "recordsSkipped", "errorDiagnostic"],
} as const;
