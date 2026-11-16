"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, variant, children }: { href: string; variant: "top" | "bottom"; children: React.ReactNode }) {
  const pathname = usePathname();
  const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
  const base =
    variant === "bottom"
      ? "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px]"
      : "rounded-lg px-3 py-2 text-sm";
  return (
    <Link href={href} aria-current={active ? "page" : undefined} className={`${base} ${active ? "font-semibold text-accent" : "text-muted"}`}>
      {children}
    </Link>
  );
}
