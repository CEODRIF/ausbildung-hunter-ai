export default function SavedOpportunitiesLoading() {
  return (
    <div className="px-4 py-6 sm:px-6 lg:px-10">
      <div className="mx-auto max-w-5xl space-y-3">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="shimmer h-32 rounded-2xl border border-line bg-surface"
          />
        ))}
      </div>
    </div>
  );
}
