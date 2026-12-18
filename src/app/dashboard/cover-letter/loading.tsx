export default function CoverLetterLoading() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-10">
      <div className="shimmer h-24 rounded-3xl border border-line bg-surface" />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="shimmer h-[480px] rounded-3xl border border-line bg-surface" />
        <div className="shimmer h-[480px] rounded-3xl border border-line bg-surface" />
      </div>
    </div>
  );
}
