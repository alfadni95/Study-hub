"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const STYLE = {
  bottom: { base: "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[13px]", on: "font-semibold text-fg [&_svg]:stroke-[2.4]", off: "text-muted" },
  rail: { base: "flex min-h-11 items-center gap-3 rounded-xl px-3", on: "bg-accent font-semibold text-accent-fg", off: "hover:bg-soft" },
  course: { base: "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm", on: "bg-soft font-semibold", off: "hover:bg-soft" },
};

/** A link of the main navigation, marked while one of its sections (`also`) is open. */
export function NavLink({ href, variant, also = [], children, ...rest }: { href: string; variant: keyof typeof STYLE; also?: string[]; children: React.ReactNode } & Record<`data-${string}`, unknown>) {
  const pathname = usePathname();
  const inside = (section: string) => (section === "/" ? pathname === "/" : pathname === section || pathname.startsWith(`${section}/`));
  const active = [href, ...also].some(inside);
  const style = STYLE[variant];
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={`${style.base} ${active ? style.on : style.off}`} {...rest}>
      {children}
    </Link>
  );
}
