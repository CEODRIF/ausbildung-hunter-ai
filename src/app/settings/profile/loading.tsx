export default function ProfileSettingsLoading() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-10">
      <div className="shimmer h-44 rounded-3xl border border-line bg-surface" />
      <div className="grid gap-5 xl:grid-cols-2">
        <div className="shimmer h-64 rounded-3xl border border-line bg-surface" />
        <div className="shimmer h-64 rounded-3xl border border-line bg-surface" />
      </div>
      <div className="shimmer h-72 rounded-3xl border border-line bg-surface" />
    </div>
  );
}
