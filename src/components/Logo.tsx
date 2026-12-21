/** The site's mark: one trace on a screen. The name beside it is text, in the page's language. */
export function Logo({ name }: { name: string }) {
  return (
    <span className="flex items-center gap-2.5 font-title text-lg font-bold whitespace-nowrap">
      <svg viewBox="0 0 34 22" className="h-5.5 w-8.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 13h5L11 3l7 16 5-11 3 5h6" />
      </svg>
      {name}
    </span>
  );
}
