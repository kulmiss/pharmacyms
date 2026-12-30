"use client";
// The selling page when there is no internet: the name, the PIN, then the same page as always.
import { useCallback, useEffect, useMemo, useState } from "react";
import { CloudOff, UserRound, Wifi } from "lucide-react";
import { AppProvider, type AppData } from "@/components/app-context";
import { IdleLogout, LoginAgain, logOut } from "@/components/login-again";
import { ThemeSwitch } from "@/components/shell";
import { Alert, Button, Empty, Field, Input, LinkButton, Select, Skeleton, ToastProvider } from "@/components/ui";
import { errorText } from "@/lib/client";
import { leaveCounter, loadCounter, startWithPin, useSell, whoIsLoggedIn, type Start } from "../engine";
import { useKeepPage } from "../keep-page";
import { SellPage } from "./sell-page";

/** Does the server answer? navigator.onLine only knows about the cable. */
async function works() {
  try {
    const r = await fetch("/api/health", { cache: "no-store", signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch {
    return false;
  }
}

export function CounterAlone() {
  const s = useSell();
  const [back, setBack] = useState(false);
  useKeepPage(true);
  useEffect(() => {
    void loadCounter();
    // Somebody opened this address by hand, and there is internet: the normal page is better.
    const byHand = !new URLSearchParams(location.search).has("off");
    const look = async () => {
      const ok = await works();
      setBack(ok);
      if (ok && byHand) location.replace("/sell");
    };
    void look();
    const t = setInterval(look, 10_000);
    window.addEventListener("online", look);
    return () => {
      clearInterval(t);
      window.removeEventListener("online", look);
    };
  }, []);
  if (!s.ready) return <Skeleton rows={8} />;
  const { start, me } = s;
  if (!start || !s.register)
    return (
      <Empty
        icon={<CloudOff />}
        title="No internet"
        text="This computer did not sell yet. The first time, it needs the internet. Please try again soon."
        action={<LinkButton href="/">Try again</LinkButton>}
      />
    );
  return (
    <AppProvider value={dataOf(start)}>
      <ToastProvider>
        <Frame start={start} back={back} name={me ? start.worker.name : null}>
          {me ? <SellPage /> : <PinPage start={start} />}
        </Frame>
      </ToastProvider>
    </AppProvider>
  );
}

function Frame({
  start,
  back,
  name,
  children,
}: {
  start: Start;
  back: boolean;
  name: string | null;
  children: React.ReactNode;
}) {
  const { logo, me } = useSell();
  const end = useCallback(() => leaveCounter(), []);
  return (
    <div id="staff-look" className="min-h-screen" style={{ "--head": "3.5rem" } as React.CSSProperties}>
      <header className="no-print sticky top-0 z-40 flex h-14 items-center gap-2 bg-[var(--topbar,#111827)] px-3 text-slate-200 sm:px-4">
        {logo ? (
          <img src={logo} alt="" className="h-8 w-8 shrink-0 rounded-lg object-contain" />
        ) : (
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand font-bold text-white">
            {start.settings.name.slice(0, 1)}
          </span>
        )}
        <span className="min-w-0 truncate font-semibold text-white">{start.settings.name}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <ThemeSwitch className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white" />
          {name && (
            <button
              type="button"
              onClick={end}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-200 hover:bg-white/10"
            >
              <UserRound className="h-4 w-4" />
              <span className="max-w-32 truncate max-sm:sr-only">{name}</span>
              <span className="text-slate-400">Change</span>
            </button>
          )}
        </span>
      </header>
      <main id="page" className="mx-auto max-w-[1600px] p-3 sm:p-5 max-lg:pb-24!">
        {back ? (
          <Alert kind="ok" className="mb-3">
            <Wifi className="mr-1 inline h-4 w-4" />
            <b>The internet is back.</b> Finish the open sale, then{" "}
            {/* A real load of the page, not a click inside this one. */}
            <a
              href="/sell"
              className="font-semibold underline"
              onClick={(e) => {
                if (!me) return;
                // Maybe another worker is still logged in here. Then this person must log in with the own name. So ask
                // now: the news of the server can be late, and not knowing it opened the account of the other worker.
                e.preventDefault();
                void whoIsLoggedIn().then((id) =>
                  id === me.id ? location.assign("/sell") : logOut("/login?next=/sell"),
                );
              }}
            >
              open the whole system
            </a>
            .
          </Alert>
        ) : (
          !name && (
            <Alert kind="warn" className="mb-3">
              <CloudOff className="mr-1 inline h-4 w-4" />
              <b>No internet.</b> Only selling works now. Everything else opens again when the internet is back.
            </Alert>
          )
        )}
        {children}
      </main>
      {name && <LoginAgain />}
      {name && <IdleLogout minutes={start.settings.idle} onEnd={end} />}
    </div>
  );
}

function PinPage({ start }: { start: Start }) {
  const { people, waiting } = useSell();
  const list = useMemo(
    () =>
      Object.values(people)
        .filter((p) => p.sell || p.shifts)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [people],
  );
  const [who, setWho] = useState(() => (people[start.worker.id] ? start.worker.id : (list[0]?.id ?? "")));
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const p = people[who];
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await startWithPin(who, pin);
    } catch (e) {
      setError(errorText(e));
      setPin("");
      setBusy(false);
    }
  };
  return (
    <form onSubmit={go} className="card mx-auto mt-6 max-w-md space-y-4 p-6">
      <div>
        <h1 className="text-lg font-semibold">Sell without internet</h1>
        <p className="mt-1 text-sm text-slate-500">
          {start.branch.name} · Computer {start.register.letter}
          {waiting.length > 0 && ` · ${waiting.length} ${waiting.length === 1 ? "sale waits" : "sales wait"} here`}
        </p>
      </div>
      {error && <Alert kind="danger">{error}</Alert>}
      <Field label="Your name">
        <Select value={who} onChange={(e) => setWho(e.target.value)}>
          {list.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </Select>
      </Field>
      {p?.hasPin ? (
        <Field label="Your PIN" hint={p.pinCheck ? undefined : "The system checks your PIN when the internet is back."}>
          <Input
            autoFocus
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={8}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
          />
        </Field>
      ) : (
        <Alert kind="warn">
          {p ? `${p.name} has no PIN on this computer.` : "Nobody has a PIN on this computer."} Please wait for the
          internet, log in, and set a PIN.
        </Alert>
      )}
      <Button size="lg" type="submit" className="w-full" loading={busy} disabled={!p?.hasPin || !pin}>
        Start
      </Button>
      <p className="text-xs text-slate-500">You only see the names of people who used this computer before.</p>
    </form>
  );
}

/** The same data that every page has, as far as this computer knows it. Rights: only selling. */
function dataOf({ worker, branch, settings: s }: Start): AppData {
  return {
    user: {
      id: worker.id,
      name: worker.name,
      phone: worker.phone,
      roleName: worker.role,
      roleKeys: [],
      isSuperAdmin: false,
      allBranches: false,
      permissions: [worker.sell && "sales.sell", worker.shifts && "shifts.do"].filter((p) => p !== false),
      branchId: branch.id,
      branchName: branch.name,
      maxDiscount: worker.maxDiscount,
      timeZone: s.timeZone,
      prefs: {},
      sessionId: "",
    },
    features: { shortcuts: s.shortcuts },
    branding: { name: s.name, slogan: "", logoUrl: s.logoUrl, loginImageUrl: "", brandColor: s.color },
    calendar: s.calendar,
    idleLogoutMinutes: s.idle,
    mark: "",
    demo: false,
    money: s.money,
    tax: s.tax,
    receipt: s.receipt,
    payPlaces: s.places,
    counter: {
      scanner: s.scanner,
      blockExpired: s.blockExpired,
      expiryDays: s.expiryDays,
      returnDays: 0,
      offlineDays: s.offlineDays,
    },
  };
}
