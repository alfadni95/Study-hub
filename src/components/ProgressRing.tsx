/** Small ring showing how many lectures are done. */
export function ProgressRing({ done, total }: { done: number; total: number }) {
  const ratio = total > 0 ? done / total : 0;
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 48 48" className="size-14 shrink-0 -rotate-90" role="img" aria-label={`${done}/${total}`}>
      <circle cx="24" cy="24" r={r} fill="none" strokeWidth="5" className="stroke-line" />
      {ratio > 0 && (
        <circle cx="24" cy="24" r={r} fill="none" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${c * ratio} ${c}`} className="stroke-accent" />
      )}
      <text x="24" y="24" textAnchor="middle" dominantBaseline="central" transform="rotate(90 24 24)" className="fill-fg text-[12px] font-semibold">
        {Math.round(ratio * 100)}%
      </text>
    </svg>
  );
}
