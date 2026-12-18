export default function OpportunitiesLoading() {
  return (
    <div className="bg-background px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="shimmer h-44 rounded-3xl border border-line bg-surface" />
        <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
          <div className="hidden h-96 rounded-2xl border border-line bg-surface shimmer lg:block" />
          <div className="space-y-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div
                key={index}
                className="shimmer h-36 rounded-2xl border border-line bg-surface"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
