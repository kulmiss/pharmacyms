"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  CheckCircle2,
  CloudOff,
  Pause,
  Percent,
  Printer,
  ReceiptText,
  ScanBarcode,
  Search,
  ShoppingBasket,
  X,
} from "lucide-react";
import { useApp } from "@/components/app-context";
import { MyPin } from "@/components/my-pin";
import { askLogin, IDLE_END } from "@/components/login-again";
import { Alert, Button, Confirm, Empty, Modal, Skeleton, clsx, useToast } from "@/components/ui";
import { errorText } from "@/lib/client";
import { beep } from "@/lib/sound";
import type { CounterProduct } from "@/modules/sales/counter-types";
import { addToCart, changeLine, firstUnit } from "../cart";
import {
  clearCart,
  newId,
  offlineStop,
  sellState,
  setCart,
  sync,
  tryAgain,
  useSell,
  type LocalShift,
  type Start,
} from "../engine";
import type { SavedReceipt } from "../idb";
import { useKeepPage } from "../keep-page";
import { printReceipt } from "../print";
import { searchCounter } from "../search";
import { lookOf, useCart, useCounterNews, useOnlyWindow } from "../use-counter";
import { CartLines } from "./cart-lines";
import { DiscountWindow } from "./discount";
import { HeldWindow, HoldWindow } from "./held";
import { PayWindow, type Finished } from "./pay";
import { Results } from "./results";
import { SaveToStick } from "./stick";
import { SetupComputer } from "./setup";
import { CloseShift, OpenShift, ShiftClosed } from "./shift";

export function SellPage() {
  useCounterNews();
  const { start, register } = useSell();
  useKeepPage(!!register && !!start?.settings.offline);
  const { mine, here } = useOnlyWindow();
  useEffect(() => {
    const stay = (e: Event) => {
      const s = sellState();
      if (!s.online && !s.start?.worker.hasPin) e.preventDefault();
    };
    window.addEventListener(IDLE_END, stay);
    return () => window.removeEventListener(IDLE_END, stay);
  }, []);
  if (mine === null) return <Skeleton rows={8} />;
  if (!mine)
    return (
      <Empty
        title="Sell is open in another window"
        text="Only one window of this computer can sell. The open sale is not lost."
        action={<Button onClick={here}>Sell in this window</Button>}
      />
    );
  return (
    <>
      <Page />
      {start && <ShiftClosed start={start} />}
    </>
  );
}

function Page() {
  const s = useSell();
  const { user } = useApp();
  if (!s.ready) return <Skeleton rows={8} />;
  if (s.broken)
    return (
      <Empty
        title="This computer cannot save sales"
        text={`Please close private windows, make room on the disk, and open the page again. (${s.broken})`}
      />
    );
  if (!s.register) return <SetupComputer />;
  const { start } = s;
  // Another worker logged in: first we ask the server who this is and what they may do.
  if (!start || start.worker.id !== user.id)
    return s.online ? (
      <Skeleton rows={8} />
    ) : (
      <Empty title="No internet" text="The first time, this page needs the internet. Please try again soon." />
    );
  if (!start.register.active)
    return (
      <Empty title="This computer is turned off for selling" text="A manager can turn it on again: Sales, Computers." />
    );
  // A computer that did not ask the server since the update does not know it yet: that is not "closed".
  if (start.branchOpen === false)
    return (
      <Empty title={`The branch ${start.branch.name} is turned off`} text="The owner can turn it on again: Branches." />
    );
  if (!start.rightBranch)
    return (
      <Empty
        title={`This computer sells for ${start.branch.name}`}
        text="You work in another branch, so you cannot sell here."
      />
    );
  if (!s.shift)
    return (
      <>
        <CounterBar start={start} shift={null} />
        <OpenShift start={start} />
      </>
    );
  if (!start.worker.sell)
    return (
      <>
        <CounterBar start={start} shift={s.shift} />
        <Empty title="You are not allowed to sell" text="You can close the shift here." />
      </>
    );
  if (!s.hasProducts)
    return s.lastSync ? <Empty title="There are no products yet" text="Add products first." /> : <Skeleton rows={8} />;
  return <Counter start={start} shift={s.shift} />;
}

/** Which computer, which shift, and if the internet works. */
function CounterBar({
  start,
  shift,
  children,
}: {
  start: Start;
  shift: LocalShift | null;
  children?: React.ReactNode;
}) {
  const { online, waiting, held, register, loggedOut } = useSell();
  const { when } = useApp();
  const [close, setClose] = useState(false);
  const [pin, setPin] = useState(false);
  const stop = offlineStop(useSell());
  const stuck = waiting.filter((w) => w.error);
  const waits = waiting.length - stuck.length;
  return (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <span className="font-semibold">
          {start.branch.name} · {start.register.name || "Computer"} ({register!.letter})
        </span>
        {shift && (
          <span className="text-slate-500">
            Shift of {shift.userName}: {when(shift.openedAt)}
          </span>
        )}
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {children}
          {shift && start.worker.shifts && (
            <Button size="sm" variant="secondary" onClick={() => setClose(true)}>
              Close the shift
            </Button>
          )}
        </span>
      </div>
      {(!online || waits > 0) && (
        <Alert kind="warn">
          <CloudOff className="mr-1 inline h-4 w-4" />
          <b>{online ? "Sending the sales now." : "No internet. Sales are saved here."}</b>{" "}
          {waits > 0 && `${waits} ${waits === 1 ? "waits" : "wait"} on this computer.`}
          {!online && waits > 0 && (
            <>
              {" "}
              <SaveToStick />
            </>
          )}
        </Alert>
      )}
      {stop && (
        <Alert kind="danger">
          <b>{stop}</b>
        </Alert>
      )}
      {online && start.settings.offline && !start.worker.hasPin && (
        <Alert>
          <b>You have no PIN yet.</b> With a PIN you can also open this page when there is no internet.{" "}
          <button type="button" className="font-semibold underline" onClick={() => setPin(true)}>
            Set my PIN
          </button>
        </Alert>
      )}
      {pin && (
        <MyPin
          onClose={() => {
            setPin(false);
            void sync().catch(() => {});
          }}
        />
      )}
      {loggedOut && (
        <Alert kind="danger">
          <b>Your login has ended.</b> Nothing is lost.{" "}
          <button type="button" className="font-semibold underline" onClick={askLogin}>
            Log in again
          </button>
        </Alert>
      )}
      {stuck.length > 0 && (
        <Alert kind="danger">
          <b>
            {stuck.length} {stuck.length === 1 ? "thing" : "things"} could not be sent:
          </b>{" "}
          {stuck[0].error} Nothing is lost. Please tell a manager.{" "}
          <button type="button" className="font-semibold underline" onClick={() => void tryAgain().catch(() => {})}>
            Try again
          </button>{" "}
          <SaveToStick />
        </Alert>
      )}
      {shift && shift.userId !== start.worker.id && (
        <Alert>
          This shift belongs to {shift.userName}. Your sales go in the same cash box. For an own shift, close this one
          first.
        </Alert>
      )}
      {close && shift && <CloseShift start={start} shift={shift} held={held.length} onClose={() => setClose(false)} />}
    </div>
  );
}

type Window = "pay" | "discount" | "discount-pay" | "hold" | "held" | "receipts" | "clear" | null;
const OFTEN = 12;

function Counter({ start, shift }: { start: Start; shift: LocalShift }) {
  const { index, held, receipts, often, logo } = useSell();
  const { on } = useApp();
  const toast = useToast();
  const { cart, view, today, cash } = useCart(start);
  const s = start.settings;
  const box = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [size, setSize] = useState<number | null>(null);
  const [win, setWin] = useState<Window>(null);
  const [last, setLast] = useState<Finished | null>(null);
  const [wrongCode, setWrongCode] = useState("");
  const keys = on("shortcuts");

  const favorites = useMemo(
    () =>
      Object.entries(often)
        .sort((a, b) => b[1].n - a[1].n)
        .flatMap(([id]) => index.byId.get(id) ?? [])
        .slice(0, OFTEN),
    [often, index],
  );
  const list = useMemo(() => (q.trim() ? searchCounter(index, q) : favorites), [index, q, favorites]);
  const pick = list[Math.min(at, list.length - 1)];
  const unitOf = useCallback((p: CounterProduct | undefined) => (p ? firstUnit(p, often[p.id]?.size) : null), [often]);
  const marked = size ?? unitOf(pick)?.size ?? null;

  /** Back to the search box. Not on a phone: there the keyboard would jump up after each tap. */
  const focus = useCallback(() => {
    if (window.matchMedia("(pointer: fine)").matches) box.current?.focus({ preventScroll: true });
  }, []);
  const add = useCallback(
    (p: CounterProduct, unit: number) => {
      setCart((c) => addToCart(c, p.id, unit, newId()));
      setQ("");
      setAt(0);
      setSize(null);
      setLast(null);
      setWrongCode("");
      focus();
    },
    [focus],
  );
  // The window opens before the next key arrives. Else the first number of a fast typer went into the box behind it:
  // "4" pills and then "50" in cash became 45 pills.
  const openWindow = useCallback((w: Window) => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    flushSync(() => setWin(w));
  }, []);
  const closeWindow = useCallback(() => {
    setWin(null);
    setTimeout(focus, 0);
  }, [focus]);

  // What stops this sale, in easy words.
  const { online } = useSell();
  const away = offlineStop(useSell());
  const stop = away
    ? away
    : view.lines.some((l) => l.stop === "gone" || l.stop === "price")
      ? "Please take out the product that cannot be sold."
      : view.lines.some((l) => l.stop === "blocked")
        ? "Please take out the expired product."
        : view.lines.some((l) => l.stop === "expired")
          ? "Please look at the red warning first."
          : online && view.lines.some((l) => l.missing)
            ? "There is not enough in stock. Please change the number."
            : view.badDiscount
              ? "Please look at the discount."
              : null;
  const pay = useCallback(() => {
    if (!cart.lines.length) return;
    if (stop) {
      beep("error");
      return toast.error(stop);
    }
    openWindow(view.needsManager ? "discount-pay" : "pay");
  }, [cart.lines.length, stop, view.needsManager, toast, openWindow]);

  // The owner turned "Hold a sale" off: a sale that is on hold already can still be opened.
  const showHeld = s.hold || held.length > 0;
  // Fast keys. While a window is open, the keys belong to the window.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || document.querySelector("[role=dialog]")) return;
      const some = !!sellState().cart.lines.length;
      const go: Record<string, () => void> = {
        F2: () => document.querySelector<HTMLInputElement>("[data-qty]")?.focus(),
        F4: () => (some ? s.hold && openWindow("hold") : showHeld && openWindow("held")),
        F8: () => some && s.discounts && openWindow("discount"),
        F9: pay,
      };
      if (keys && go[e.key] && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        return go[e.key]();
      }
      // Typing (or scanning) anywhere goes to the search box.
      const t = e.target as HTMLElement;
      const inBox = t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
      if (!inBox && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey)
        box.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [keys, pay, openWindow, showHeld, s.hold, s.discounts]);
  useEffect(focus, [focus]);

  const scan = (code: string) => {
    const hit = index.byBarcode.get(code);
    if (hit) {
      const unit = hit.product.units.find((u) => u.size === hit.size && u.sell && u.price > 0);
      add(hit.product, (unit ?? unitOf(hit.product))?.size ?? hit.size);
      if (s.scanner) beep("ok");
    } else {
      beep("error");
      setWrongCode(code);
      setQ("");
      focus();
    }
  };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const text = e.currentTarget.value;
    const units = pick ? pick.units.filter((u) => u.sell && u.price > 0).sort((a, b) => b.size - a.size) : [];
    const move = (step: number) => {
      const i = units.findIndex((u) => u.size === marked) + step;
      if (units[i]) setSize(units[i].size);
    };
    const end = e.currentTarget.selectionStart === text.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      setAt((i) => Math.max(0, Math.min(list.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
      setSize(null);
    } else if (e.key === "ArrowRight" && end && pick) move(1);
    else if (e.key === "ArrowLeft" && end && pick && (size !== null || !text)) move(-1);
    else if ((e.key === "+" || e.key === "-") && !text && cart.lines.length) {
      const l = cart.lines[0];
      if (e.key === "+" || l.qty > 1) setCart((c) => changeLine(c, l.key, { qty: l.qty + (e.key === "+" ? 1 : -1) }));
    } else if (e.key === "Escape" && text) setQ("");
    else if (e.key === "Enter") {
      if (!text.trim()) return;
      if (index.byBarcode.has(text.trim()) || (s.scanner && /^\d{6,}$/.test(text.trim()))) scan(text.trim());
      else if (pick && marked) add(pick, marked);
    } else return;
    e.preventDefault();
  };
  useEffect(() => {
    document.querySelector("[data-testid=result][aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [at, q]);

  const empty = !cart.lines.length;
  const print = (r: SavedReceipt, again = false) =>
    void printReceipt(again ? { ...r, mark: "Printed again" } : r, lookOf(s, logo)).catch((e) =>
      toast.error(errorText(e)),
    );
  const { money } = view;
  return (
    <div data-own-bar={empty ? undefined : true}>
      <CounterBar start={start} shift={shift}>
        {showHeld && (
          <Button size="sm" variant="secondary" icon={<Pause className="h-4 w-4" />} onClick={() => openWindow("held")}>
            On hold{held.length ? ` (${held.length})` : ""}
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          icon={<ReceiptText className="h-4 w-4" />}
          onClick={() => openWindow("receipts")}
        >
          Last receipts
        </Button>
      </CounterBar>
      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)]">
        <section className="card overflow-hidden" aria-label="Find products">
          <div className="border-b border-slate-200 p-2 dark:border-slate-800">
            <div className="relative" data-search>
              {s.scanner ? (
                <ScanBarcode className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-slate-400" />
              ) : (
                <Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-slate-400" />
              )}
              <input
                ref={box}
                data-testid="find"
                className="input h-12! pl-11! pr-10! text-base!"
                placeholder={s.scanner ? "Scan, or type a name or medicine" : "Type a name or medicine"}
                aria-label="Find a product"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="search"
                maxLength={100}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setAt(0);
                  setSize(null);
                  setWrongCode("");
                }}
                onKeyDown={onKey}
              />
              {q && (
                <button
                  type="button"
                  aria-label="Empty the search box"
                  className="absolute right-1.5 top-1.5 rounded p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  onClick={() => {
                    setQ("");
                    box.current?.focus();
                  }}
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>
            {wrongCode && (
              <Alert kind="danger" className="mt-2">
                No product has the barcode {wrongCode}. Type the name, or add the barcode to the product.
              </Alert>
            )}
          </div>
          <div className="lg:max-h-[calc(100dvh-var(--head)-11rem)] lg:overflow-y-auto">
            {!q.trim() && list.length > 0 && (
              <h2 className="px-3 pb-1 pt-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Often sold here
              </h2>
            )}
            {list.length > 0 ? (
              <Results
                list={list}
                at={q.trim() ? Math.min(at, list.length - 1) : -1}
                size={marked}
                today={today}
                settings={s}
                onAdd={add}
                onHover={(i) => {
                  setAt(i);
                  setSize(null);
                }}
              />
            ) : q.trim() ? (
              <Empty title="Nothing found" text="Try the general medicine name, or fewer letters." />
            ) : (
              <div className={empty ? "" : "max-lg:hidden"}>
                <Empty title="Find a product" text="Type a part of the name. Products that you sell often come here." />
              </div>
            )}
          </div>
        </section>

        <section className="card overflow-hidden lg:sticky lg:top-[calc(var(--head)+0.75rem)]" aria-label="This sale">
          {last && empty ? (
            <Done f={last} cash={cash} onPrint={() => print(last.receipt)} />
          ) : empty ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
              <ShoppingBasket className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
              Products of this sale come here.
              {keys && (
                <div className="mx-auto mt-4 hidden max-w-64 space-y-1.5 text-left text-xs lg:block">
                  {[
                    ["Enter", "Add the marked product"],
                    ["+  -", "One more, one less"],
                    ["F2", "Type the number"],
                    ["F4", "Hold"],
                    ["F8", "Discount"],
                    ["F9", "Pay"],
                  ].map(([k, t]) => (
                    <div key={k} className="flex items-center gap-2">
                      <span className="kbd min-w-11 text-center">{k}</span> {t}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="lg:max-h-[calc(100dvh-var(--head)-21rem)] lg:overflow-y-auto">
                <CartLines lines={view.lines} today={today} settings={s} onScan={scan} onReady={focus} />
              </div>
              <div className="space-y-1 border-t border-slate-200 px-3 py-2.5 text-sm dark:border-slate-800">
                {(money.discount > 0 || (money.tax > 0 && !s.tax.inside)) && <Sum a="Sum" b={cash(money.subtotal)} />}
                {money.discount > 0 && (
                  <Sum
                    a={`Discount${view.approved ? ` (${cart.approval!.name} said yes)` : ""}`}
                    b={`-${cash(money.discount)}`}
                  />
                )}
                {money.tax > 0 && (
                  <Sum a={`${s.tax.inside ? "With" : "Plus"} ${s.tax.name}`} b={cash(money.tax)} small />
                )}
                <div className="flex flex-wrap gap-2 pt-1.5">
                  {s.discounts && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Percent className="h-4 w-4" />}
                      onClick={() => openWindow("discount")}
                    >
                      Discount
                    </Button>
                  )}
                  {s.hold && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Pause className="h-4 w-4" />}
                      onClick={() => openWindow("hold")}
                    >
                      Hold
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => openWindow("clear")}>
                    Empty
                  </Button>
                </div>
              </div>
              <div className="border-t border-slate-200 p-3 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:bg-white dark:border-slate-800 dark:max-lg:bg-slate-900">
                <div className="mx-auto flex max-w-2xl items-center gap-3 lg:block">
                  <div className="flex-1 lg:mb-2.5 lg:flex lg:items-baseline lg:justify-between">
                    <div className="text-xs text-slate-500 lg:text-sm">To pay</div>
                    <div className="text-xl font-bold tabular-nums lg:text-3xl" data-testid="total">
                      {cash(money.total)}
                    </div>
                  </div>
                  <Button size="lg" className="shrink-0 px-8 lg:w-full" onClick={pay} data-testid="pay">
                    Pay{keys && <span className="hidden text-xs font-normal opacity-80 lg:inline"> F9</span>}
                  </Button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {win === "pay" && !empty && (
        <PayWindow
          view={view}
          start={start}
          stop={stop}
          onClose={closeWindow}
          onDone={(f) => {
            setLast(f);
            closeWindow();
          }}
        />
      )}
      {(win === "discount" || win === "discount-pay") && !empty && (
        <DiscountWindow
          view={view}
          cart={cart}
          start={start}
          onClose={closeWindow}
          // The person pressed Pay before: after the yes of the manager we go on there.
          onOk={() => (win === "discount-pay" ? openWindow("pay") : closeWindow())}
        />
      )}
      {win === "hold" && !empty && <HoldWindow total={money.total} onClose={closeWindow} />}
      {win === "held" && <HeldWindow start={start} total={money.total} onClose={closeWindow} />}
      {win === "receipts" && (
        <LastReceipts list={receipts} onPrint={(r) => print(r, true)} money={cash} onClose={closeWindow} />
      )}
      <Confirm
        open={win === "clear"}
        title="Empty this sale?"
        text="All products are taken out of this sale. Nothing is sold."
        yes="Empty"
        danger
        onNo={closeWindow}
        onYes={() => {
          clearCart();
          closeWindow();
        }}
      />
    </div>
  );
}

const Sum = ({ a, b, small }: { a: string; b: string; small?: boolean }) => (
  <div className={clsx("flex justify-between gap-3", small && "text-xs text-slate-500")}>
    <span>{a}</span>
    <span className="tabular-nums">{b}</span>
  </div>
);

/** The sale is saved. The next one can start at once: just type. */
function Done({ f, cash, onPrint }: { f: Finished; cash: (n: number) => string; onPrint: () => void }) {
  const waits = useSell().waiting.some((w) => w.event.data.id === f.receipt.id);
  return (
    <div className="space-y-3 p-4 text-center" role="status">
      <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
      <div>
        <div className="font-semibold">Sale {f.receipt.number} is saved</div>
        <div className="text-sm text-slate-500">
          {cash(f.receipt.total)}
          {waits && ". It waits on this computer until the internet is back."}
        </div>
      </div>
      {f.change > 0 && (
        <div className="rounded-xl border-2 border-emerald-500 px-4 py-3">
          <div className="text-sm">Give back</div>
          <div className="text-3xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400" data-testid="change">
            {cash(f.change)}
          </div>
        </div>
      )}
      <Button size="lg" variant="secondary" className="w-full" icon={<Printer className="h-5 w-5" />} onClick={onPrint}>
        Print the receipt
      </Button>
      <p className="text-xs text-slate-500">For the next customer, just type or scan.</p>
    </div>
  );
}

function LastReceipts({
  list,
  onPrint,
  money,
  onClose,
}: {
  list: SavedReceipt[];
  onPrint: (r: SavedReceipt) => void;
  money: (n: number) => string;
  onClose: () => void;
}) {
  const { when } = useApp();
  return (
    <Modal open onClose={onClose} title="Last receipts of this computer" cancel="Close">
      {list.length ? (
        <ul className="space-y-2">
          {list.slice(0, 30).map((r) => (
            <li
              key={r.id}
              className="flex items-center gap-3 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700"
            >
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-medium">
                  {r.number} · {money(r.total)}
                </div>
                <div className="truncate text-xs text-slate-500">
                  {when(r.at)} · {r.lines.map((l) => l.name).join(", ")}
                </div>
              </div>
              <Button size="sm" variant="secondary" icon={<Printer className="h-4 w-4" />} onClick={() => onPrint(r)}>
                Print
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No sales yet" text="The receipts of this computer come here." />
      )}
    </Modal>
  );
}
