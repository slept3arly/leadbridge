export type MonthlyDailyActivityDateRange = {
  from: Date;
  toExclusive: Date;
  rowCount: number;
};

export type MonthlyDailyActivityRow = {
  date: string;
  workedLeadsToday: number;
  reportOnlyNewLeadFollowUp: number;
  newLeadCount: number;
  newLeadCallCount: number;
  newLeadWhatsAppCount: number;
  newLeadRespondedCount: number;
  newLeadNoResponseCount: number;
  newLeadInterestedCount: number;
  newLeadNotInterestedCount: number;
  newLeadDetailSharedCount: number;
  newLeadPositiveCount: number;
  newLeadOrderedCount: number;
  newLeadCreatedTodayCount: number;
  newLeadCreatedBeforeTodayCount: number;
  detailSharedOld: number;
  detailSharedNew: number;
  detailSharedTotal: number;
  positiveOld: number;
  positiveNew: number;
  positiveTotal: number;
  orderedOld: number;
  orderedNew: number;
  orderedTotal: number;
  oldLeadCount: number;
  oldLeadCallCount: number;
  oldLeadWhatsAppCount: number;
  oldLeadRespondedCount: number;
  oldLeadNoResponseCount: number;
  oldLeadInterestedCount: number;
  oldLeadNotInterestedCount: number;
  oldLeadDetailSharedCount: number;
  oldLeadPositiveCount: number;
  oldLeadOrderedCount: number;
  convertedLeadCount: number;
  convertedLeadCallCount: number;
  convertedLeadWhatsAppCount: number;
  convertedLeadRespondedCount: number;
  convertedLeadNoResponseCount: number;
  convertedLeadInterestedCount: number;
  convertedLeadNotInterestedCount: number;
  convertedLeadDetailSharedCount: number;
  convertedLeadPositiveCount: number;
  convertedLeadOrderedCount: number;
};

/** Current UTC calendar month through today, with a half-open upper boundary. */
export function getMonthlyDailyActivityDateRange(now: Date = new Date()): MonthlyDailyActivityDateRange {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return {
    from: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)),
    toExclusive: new Date(today.getTime() + 24 * 60 * 60 * 1000),
    rowCount: today.getUTCDate(),
  };
}
