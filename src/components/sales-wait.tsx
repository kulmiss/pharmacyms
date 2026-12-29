"use client";
// On every page: sales that wait on this computer are never forgotten, and they are sent from here too.
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { CloudOff } from "lucide-react";
import { useApp } from "./app-context";
import { Alert } from "./ui";

const count = () => {
  try {
    return Number(localStorage.getItem("counter-waiting")) || 0; // WAITING_NOTE in modules/sell/engine.ts
  } catch {
    return 0;
  }
};

export function SalesWait() {
  const { can } = useApp();
  const [n, setN] = useState(0);
  const selling = usePathname() === "/sell"; // that page does it by itself
  const may = can("sales.sell") || can("shifts.do");
  useEffect(() => {
    if (selling) return setN(0);
    let off = false;
    const go = async () => {
      if (count() && may && !document.hidden) {
        const { loadAgain, sync } = await import("@/modules/sell/engine");
        await loadAgain().then(() => sync().catch(() => {}));
      }
      if (!off) setN(count());
    };
    setN(count());
    void go();
    const t = setInterval(go, 15_000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [selling, may]);
  if (!n) return null;
  return (
    <Alert kind="warn" className="no-print mb-3">
      <CloudOff className="mr-1 inline h-4 w-4" />
      <b>
        {n} {n === 1 ? "sale waits" : "sales wait"} on this computer.
      </b>{" "}
      {may ? "The system sends them when the internet works." : "A cashier must open the page Sell, so they are sent."}
    </Alert>
  );
}
