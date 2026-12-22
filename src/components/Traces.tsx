import { CHANNELS, signalPath } from "@/lib/signal";

/** The screen on the login page: the six course signals running together. Decoration only. */
export function Traces({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-col gap-1 overflow-hidden rounded-3xl border border-line bg-[#17162b] ${className}`} aria-hidden="true" data-traces>
      {Array.from({ length: CHANNELS }, (_, channel) => (
        <svg key={channel} data-ch={channel} viewBox="0 0 600 100" preserveAspectRatio="none" className="h-0 w-full grow overflow-visible stroke-ch motion-safe:animate-draw rtl:-scale-x-100" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={signalPath(channel, 0, 1)} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        </svg>
      ))}
    </div>
  );
}
