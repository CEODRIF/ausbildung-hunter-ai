export default function TemplatesLoading() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-10">
      <div className="shimmer h-24 rounded-3xl border border-line bg-surface" />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="shimmer h-80 rounded-2xl border border-line bg-surface"
          />
        ))}
      </div>
    </div>
  );
}
