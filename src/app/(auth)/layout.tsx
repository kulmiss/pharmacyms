import { getSettings } from "@/lib/settings";
import { staffMetadata } from "@/lib/staff-metadata";
import { ThemeSwitch } from "@/components/shell";

export const dynamic = "force-dynamic";
export const generateMetadata = staffMetadata;

// The default mark: a cross. Used when no logo picture is set.
function CrossMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinejoin="round"
      strokeLinecap="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" />
    </svg>
  );
}

function Logo({ url, big }: { url?: string | null; big?: boolean }) {
  const size = big ? "h-16 w-16 rounded-2xl" : "h-9 w-9 rounded-[10px]";
  // eslint-disable-next-line @next/next/no-img-element
  if (url) return <img src={url} alt="" className={`${size} object-contain`} />;
  return (
    <div className={`${size} grid place-items-center bg-brand text-white`}>
      <CrossMark className={big ? "h-9 w-9" : "h-5 w-5"} />
    </div>
  );
}

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const s = await getSettings();
  const b = s.branding;
  const demo = process.env.DEMO_MODE === "true";
  return (
    <div id="staff-look" className="grid min-h-screen bg-white lg:grid-cols-2 dark:bg-slate-950">
      <div className="flex min-h-screen flex-col px-6 py-7 sm:px-12 sm:py-8">
        <header className="flex items-center gap-2.5">
          <Logo url={b.logoUrl} />
          <span className="text-[17px] font-semibold">{b.name}</span>
          <div className="ml-auto">
            <ThemeSwitch />
          </div>
        </header>
        <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-start pb-12 pt-16 lg:justify-center lg:pt-12">
          {demo && (
            <div className="mb-6 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
              This is the DEMO website. All data is not real.
            </div>
          )}
          {children}
        </main>
        <footer className="text-[13px] text-slate-500 dark:text-slate-400">
          © {new Date().getFullYear()} {b.name} · Need help? Ask your manager.
        </footer>
      </div>
      <aside className="relative hidden overflow-hidden bg-brand-50 lg:flex lg:flex-col lg:justify-center lg:px-20 dark:bg-slate-900">
        {b.loginImageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={b.loginImageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div>
            <Logo url={b.logoUrl} big />
            <h2 className="mt-8 max-w-md text-4xl font-semibold leading-tight tracking-tight">{b.slogan || b.name}</h2>
            <p className="mt-3 max-w-sm text-base text-slate-500 dark:text-slate-400">
              Selling, stock and expiry dates in one place.
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
