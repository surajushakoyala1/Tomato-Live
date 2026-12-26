export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-cream-300 bg-cream-50/80 px-6 py-12 text-center">
      {Icon ? (
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-tomato-500 shadow-card ring-1 ring-cream-200">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </div>
      ) : null}
      <h4 className="font-display text-base font-bold text-ink-900">{title}</h4>
      {description ? (
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-500">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
