"use client";
import { useEffect, useId, useRef, useState } from "react";
import { ScanLine } from "lucide-react";
import { clsx, Input, Spinner, useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText } from "@/lib/client";
import { fullName } from "../rules";
import type { Product } from "./product-form";
import type { GET as ProductsGet } from "@/app/api/v1/products/route";

/** Type a name or scan a barcode, and press Enter: the first product is picked. */
export function ProductPick({
  onPick,
  autoFocus,
  placeholder = "Type a name or scan a barcode",
}: {
  onPick: (p: Product) => void;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const toast = useToast();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [found, setFound] = useState<{ q: string; list: Product[] } | null>(null);
  const [sel, setSel] = useState(0);
  const [open, setOpen] = useState(false);
  // Enter came before the answer (a scanner is fast, the internet is slow). Each of these texts is searched by itself,
  // one after the other, and the box is empty for the next scan. Before, the next scan came behind the first one.
  const [waiting, setWaiting] = useState<string[]>([]);
  const queue = useRef(Promise.resolve());
  const latest = useRef(onPick);
  useEffect(() => {
    latest.current = onPick;
  });
  const [failed, setFailed] = useState(""); // the text that got no answer
  const q = text.trim();
  const pick = (p: Product) => {
    setText("");
    setFound(null);
    setOpen(false);
    onPick(p);
  };
  const search = async (q: string) =>
    (await api<ApiData<typeof ProductsGet>>(`/products?page=1&take=8&q=${encodeURIComponent(q)}`)).products;
  const pickLater = (q: string) => {
    setText("");
    setFound(null);
    setWaiting((all) => [...all, q]);
    queue.current = queue.current.then(async () => {
      try {
        const [p] = await search(q);
        if (p) latest.current(p);
        else toast.error(`Nothing found for "${q}".`);
        if (!p) setText((now) => now || q); // to correct it
      } catch (e) {
        toast.error(errorText(e));
        setText((now) => now || q);
      }
      setWaiting((all) => all.slice(1));
    });
  };
  useEffect(() => {
    setFailed("");
    if (q.length < 2) return setFound(null);
    let stop = false;
    const t = setTimeout(async () => {
      try {
        const list = await search(q);
        if (stop) return;
        setFound({ q, list });
        setSel(0);
      } catch (e) {
        if (stop) return;
        setFailed(q);
        toast.error(errorText(e));
      }
    }, 150);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = found?.q === q ? found.list : null;
  const show = open && q.length >= 2;
  return (
    <div className="relative" data-now>
      <ScanLine className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" aria-hidden />
      <Input
        ref={input}
        className="input pl-9"
        role="combobox"
        aria-label="Find a product"
        aria-expanded={show}
        aria-controls={id}
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const n = list?.length ?? 0;
            if (n) setSel((s) => (s + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
          }
          if (e.key === "Escape" && show) {
            e.stopPropagation();
            setOpen(false);
          }
          if (e.key !== "Enter" || !q) return;
          e.preventDefault();
          if (list?.[sel]) pick(list[sel]);
          else if (list) toast.error(`Nothing found for "${q}".`);
          else pickLater(q);
        }}
      />
      {waiting.length > 0 && (
        <p role="status" className="mt-1 flex items-center gap-2 text-sm text-slate-500">
          <Spinner /> Searching {waiting.join(", ")}
        </p>
      )}
      {show && (
        <ul
          id={id}
          role="listbox"
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          {!list && failed && (
            <li className="px-3 py-2 text-sm text-slate-500">No answer. Press Enter to try again.</li>
          )}
          {!list && !failed && (
            <li className="flex items-center gap-2 px-3 py-2 text-sm text-slate-500">
              <Spinner /> Searching
            </li>
          )}
          {list?.length === 0 && <li className="px-3 py-2 text-sm text-slate-500">Nothing found.</li>}
          {list?.map((p, i) => (
            <li
              key={p.id}
              role="option"
              aria-selected={i === sel}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
              onMouseEnter={() => setSel(i)}
              className={clsx("cursor-pointer px-3 py-2 text-sm", i === sel && "bg-slate-100 dark:bg-slate-800")}
            >
              <span className="block font-medium">{fullName(p)}</span>
              <span className="block text-xs text-slate-500">
                {[p.generic, p.form, p.maker].filter(Boolean).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
