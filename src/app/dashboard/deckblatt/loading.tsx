export default function DashboardDeckblattLoading() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="shimmer h-5 w-40 rounded-full" />
      <div className="shimmer mt-3 h-9 w-72 max-w-full rounded-xl" />
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.08fr_0.92fr]">
        <div className="space-y-4">
          <div className="shimmer h-56 rounded-3xl border border-line bg-surface" />
          <div className="shimmer h-52 rounded-3xl border border-line bg-surface" />
          <div className="shimmer h-44 rounded-3xl border border-line bg-surface" />
        </div>
        <div className="shimmer aspect-[210/297] max-h-[680px] w-full rounded-3xl border border-line bg-surface" />
      </div>
    </div>
  );
}
