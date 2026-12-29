import { CounterAlone } from "@/modules/sell/ui/counter-alone";

// The selling page for "no internet". The computer at the counter keeps a copy of this page (public/counter-sw.js), so
// it opens after a restart too. It has no data of anybody: products and names are only on the computer itself.
export const dynamic = "force-dynamic";
export const metadata = { title: "Sell", robots: { index: false } };

export default function Page() {
  return <CounterAlone />;
}
