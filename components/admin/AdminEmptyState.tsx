export function AdminEmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-[var(--radius-xl)] border border-dashed border-[var(--border-default)] bg-[rgba(var(--lumeo-paper-rgb),0.03)] px-4 py-5 text-center">
      <p className="text-sm font-semibold text-[var(--lumeo-paper-50)]">{title}</p>
      <p className="mx-auto mt-1 max-w-xl text-xs leading-5 text-[var(--lumeo-paper-400)]">{description}</p>
    </div>
  );
}
