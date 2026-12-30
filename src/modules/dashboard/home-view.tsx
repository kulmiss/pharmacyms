"use client";
import Link from "next/link";
import { useCanOpen } from "@/components/can-open";
import { NAV } from "@/components/nav";
import { useApp } from "@/components/app-context";
import { Today } from "./today";
import { Alert, PageHeader, clsx } from "@/components/ui";

const TONES = [
  "text-teal-600 bg-teal-500/10",
  "text-blue-500 bg-blue-500/10",
  "text-violet-500 bg-violet-500/10",
  "text-amber-500 bg-amber-500/10",
  "text-rose-500 bg-rose-500/10",
];

// Home page. Every person sees the pages of the own role.
export default function HomeView() {
  const { user, branding, on } = useApp();
  const canOpen = useCanOpen();
  const pages = NAV.flatMap((g) => g.items).filter(
    (i) => !["/", "/alerts", "/help"].includes(i.href) && canOpen(i.href),
  );
  return (
    <div>
      <PageHeader
        title={`Hello, ${user.name.split(" ")[0]}`}
        subOnPhone
        sub={`${user.roleName} · ${user.branchName ?? branding.name}`}
      />
      {on("dashboard") && (
        <div className="mb-6">
          <Today />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {pages.map((p, i) => (
          <Link
            key={p.href}
            href={p.href}
            className="card group flex items-center gap-3 p-3 transition max-[359px]:gap-2 max-[359px]:p-2 hover:border-brand"
          >
            <span className={clsx("grid h-10 w-10 shrink-0 place-items-center rounded-lg", TONES[i % TONES.length])}>
              <p.icon className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold leading-tight">{p.label}</span>
          </Link>
        ))}
      </div>
      {!pages.length && (
        <Alert>There is nothing to do here for your role right now. If you need something, ask your manager.</Alert>
      )}
    </div>
  );
}
