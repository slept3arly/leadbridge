const TABLE_ROW_COUNT = 15;

function SkeletonBlock({ className = "", "data-testid": testId }: { className?: string; "data-testid"?: string }) {
  return <div aria-hidden="true" data-testid={testId} className={`animate-pulse rounded bg-slate-200 ${className}`} />;
}

function MyLeadsTableSkeleton() {
  return (
    <div
      data-testid="my-leads-skeleton-table"
      aria-busy="true"
      className="min-h-[115vh] w-full overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-panel)]"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] divide-y divide-[var(--color-border)] text-left text-sm" role="table" aria-label="Loading My Leads table">
          <thead>
            <tr className="border-b border-[var(--color-border)] bg-slate-50/80">
              {[
                ["Row", "w-5"],
                ["Lead", "w-12"],
                ["Status / Priority", "w-28"],
                ["Source", "w-12"],
                ["Last Activity", "w-20"],
                ["Next Follow-up", "w-24"],
                ["Action", "w-10"],
              ].map(([label, width]) => (
                <th
                  key={label}
                  scope="col"
                  className={`whitespace-nowrap px-3 py-2.5 text-xs font-semibold uppercase tracking-[0.04em] text-[var(--color-muted)] ${label === "Row" ? "w-12" : ""} ${label === "Status / Priority" ? "w-[190px]" : ""} ${label === "Action" ? "w-[110px] text-center" : ""}`}
                >
                  <span className="sr-only">{label}</span>
                  <SkeletonBlock className={`h-3 ${width}`} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {Array.from({ length: TABLE_ROW_COUNT }, (_, index) => (
              <tr key={index} data-testid="my-leads-skeleton-row">
                <td className="w-12 px-3 py-2.5 align-middle"><SkeletonBlock className="h-3.5 w-5" /></td>
                <td className="px-3 py-2.5 align-middle">
                  <div className="max-w-[260px] space-y-1.5">
                    <SkeletonBlock className="h-4 w-32" />
                    <SkeletonBlock className="h-3 w-24" />
                    <SkeletonBlock className="h-3 w-28" />
                  </div>
                </td>
                <td className="w-[190px] px-3 py-2.5 align-middle">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <SkeletonBlock className="h-5 w-20 rounded-full" />
                      <SkeletonBlock className="h-5 w-[76px] rounded-full" />
                    </div>
                    <SkeletonBlock className="h-5 w-32 rounded-full" />
                  </div>
                </td>
                <td className="px-3 py-2.5 align-middle"><SkeletonBlock className="h-4 w-20" /></td>
                <td className="px-3 py-2.5 align-middle">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <SkeletonBlock className="h-4 w-16" />
                      <SkeletonBlock className="h-5 w-16 rounded-full" />
                    </div>
                    <SkeletonBlock className="h-3 w-20" />
                  </div>
                </td>
                <td className="px-3 py-2.5 align-middle">
                  <div className="space-y-1.5">
                    <SkeletonBlock className="h-4 w-20" />
                    <SkeletonBlock className="h-3 w-12" />
                    <SkeletonBlock className="h-5 w-20 rounded-full" />
                  </div>
                </td>
                <td className="w-[110px] whitespace-nowrap px-3 py-2.5 text-center align-middle">
                  <div className="flex items-center justify-center gap-1">
                    <SkeletonBlock className="h-9 w-9 rounded-xl" data-testid="my-leads-action-placeholder" />
                    <SkeletonBlock className="h-9 w-9 rounded-xl" data-testid="my-leads-action-placeholder" />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MyLeadsFullPageSkeleton() {
  return (
    <div data-testid="my-leads-skeleton-full-page" aria-busy="true" className="min-h-[115vh] space-y-6">
      <header className="grid grid-cols-1 gap-4 rounded-2xl border border-white/60 bg-white/85 p-5 backdrop-blur md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-center">
        <div className="min-w-0 space-y-2">
          <SkeletonBlock className="h-7 w-40" />
          <SkeletonBlock className="h-4 w-32" />
        </div>
        <div className="flex justify-center" aria-hidden="true">
          <SkeletonBlock className="h-3 w-28" />
        </div>
        <div className="flex flex-wrap items-center gap-2 md:justify-end">
          <SkeletonBlock className="h-9 w-32 rounded-xl" />
          <SkeletonBlock className="h-9 w-20 rounded-xl" />
        </div>
      </header>

      <section data-testid="my-leads-skeleton-toolbar" className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <SkeletonBlock className="h-10 w-20 shrink-0 rounded-xl" />
        <div className="relative min-w-0 flex-1">
          <SkeletonBlock className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2" />
          <SkeletonBlock className="h-10 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]" />
        </div>
        <SkeletonBlock className="h-10 w-32 shrink-0 rounded-xl" />
        <SkeletonBlock className="h-10 w-24 shrink-0 rounded-xl" />
      </section>

      <section data-testid="my-leads-skeleton-controls" className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          <div className="inline-flex h-10 items-center gap-1 rounded-xl bg-slate-100/80 p-1" aria-hidden="true">
            <SkeletonBlock className="h-8 w-12 rounded-lg" />
            <SkeletonBlock className="h-8 w-16 rounded-lg" />
            <SkeletonBlock className="h-8 w-12 rounded-lg" />
            <SkeletonBlock className="h-8 w-16 rounded-lg" />
          </div>
          <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
            <SkeletonBlock className="h-8 w-24 rounded-full" />
            <SkeletonBlock className="h-8 w-28 rounded-full" />
            <SkeletonBlock className="h-8 w-16 rounded-xl" />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2.5" aria-hidden="true">
          <SkeletonBlock className="h-4 w-32" />
          <SkeletonBlock className="h-8 w-8 rounded-lg" />
          <SkeletonBlock className="h-4 w-10" />
          <SkeletonBlock className="h-8 w-8 rounded-lg" />
        </div>
      </section>

      <MyLeadsTableSkeleton />
    </div>
  );
}

export function MyLeadsSkeleton({ variant }: { variant: "full-page" | "table-only" }) {
  return variant === "full-page" ? <MyLeadsFullPageSkeleton /> : <MyLeadsTableSkeleton />;
}
