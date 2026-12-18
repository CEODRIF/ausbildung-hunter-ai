export default function BewerbungScannerLoading() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-10">
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="shimmer h-80 rounded-3xl border border-line bg-surface" />
        <div className="shimmer h-[520px] rounded-3xl border border-line bg-surface" />
      </div>
    </div>
  );
}
