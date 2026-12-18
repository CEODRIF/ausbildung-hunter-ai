export default function BillingLoading() {
  return (
    <div className="px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="shimmer h-44 rounded-3xl border border-line bg-surface" />
        <div className="grid gap-5 lg:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <div
              key={index}
              className="shimmer h-96 rounded-2xl border border-line bg-surface"
            />
          ))}
        </div>
        <div className="shimmer h-48 rounded-3xl border border-line bg-surface" />
        <div className="shimmer h-64 rounded-2xl border border-line bg-surface" />
      </div>
    </div>
  );
}
