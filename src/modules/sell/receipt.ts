// The receipt for a small printer (80 or 58 mm). A plain text -> page function, so it also works without internet.
import { formatDate, type Calendar } from "@/lib/dates";
import { formatAmount, formatMoney, type Money } from "@/lib/money";

export type ReceiptData = {
  number: string;
  at: string;
  worker: string;
  pharmacy: string;
  branch: { name: string; address: string; phone: string };
  /** what = own words in place of "2 strip x 11.00". */
  lines: { name: string; unitName: string; qty: number; price: number; gross: number; what?: string }[];
  subtotal: number;
  discount: number;
  tax: number;
  taxName: string;
  taxInside: boolean;
  total: number;
  payments: { name: string; amount: number; given: number; number: string }[];
  /** Money goes back to the customer. */
  isReturn?: boolean;
  /** Printed again, cancelled: a word on top. */
  mark?: string;
};
export type ReceiptLook = {
  money: Money;
  timeZone: string;
  calendar: Calendar;
  /** The tax number of the pharmacy. */
  taxNumber: string;
  taxOn: boolean;
  receipt: { paper: 80 | 58; top: string; bottom: string; showLogo: boolean; showWorker: boolean };
  /** The picture itself (data:...) or an address of our own system. */
  logo: string;
};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const block = (s: string) => esc(s.trim()).replace(/\r?\n/g, "<br>");

export function receiptHtml(d: ReceiptData, look: ReceiptLook) {
  const { receipt: r, money } = look;
  const n = (v: number) => formatAmount(v, money.decimals);
  const wide = r.paper === 80 ? 72 : 48; // what the printer can print on this paper
  const row = (a: string, b: string, cls = "") => `<div class="row ${cls}"><span>${a}</span><span>${b}</span></div>`;
  const change = d.payments.reduce((sum, p) => sum + Math.max(0, p.given - p.amount), 0);
  const lines = d.lines
    .map(
      (l) =>
        `<div class="item"><div>${esc(l.name)}</div>${row(l.what === undefined ? `${l.qty} ${esc(l.unitName)} x ${n(l.price)}` : esc(l.what), n(l.gross))}</div>`,
    )
    .join("");
  const pays = d.payments
    .map((p) =>
      p.given
        ? row("Cash", n(p.given))
        : row(`${esc(p.name)}${p.number ? `<br><small>${esc(p.number)}</small>` : ""}`, n(p.amount)),
    )
    .join("");
  const taxRow =
    d.tax > 0
      ? row(`${d.taxInside ? "With" : "Plus"} ${esc(d.taxName || "tax")}`, n(d.tax), d.taxInside ? "small" : "")
      : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Receipt ${esc(d.number)}</title><style>
*{box-sizing:border-box;margin:0}
body{width:${wide}mm;padding:2mm 1mm 6mm;font:${r.paper === 80 ? 12 : 11}px/1.35 Arial,Helvetica,sans-serif;color:#000;background:#fff;overflow-wrap:anywhere}
.c{text-align:center}.logo{max-width:${wide / 2}mm;max-height:18mm;margin:0 auto 1.5mm;display:block;filter:grayscale(1)}
h1{font-size:1.3em}.line{border-top:1px dashed #000;margin:2mm 0}
.row{display:flex;justify-content:space-between;gap:2mm}.row span:last-child{white-space:nowrap;text-align:right}
.item{margin-bottom:1mm}.total{font-size:1.35em;font-weight:700;margin:1mm 0}.small,small{font-size:.9em}
.mark{border:1.5px solid #000;font-weight:700;padding:1mm;margin:1.5mm 0}
</style></head><body>
<div class="c">${r.showLogo && look.logo ? `<img class="logo" src="${esc(look.logo)}" alt="">` : ""}
<h1>${esc(d.pharmacy)}</h1>
<div>${esc(d.branch.name)}</div>${d.branch.address ? `<div>${block(d.branch.address)}</div>` : ""}${d.branch.phone ? `<div>${esc(d.branch.phone)}</div>` : ""}
${look.taxOn && look.taxNumber ? `<div>${esc(d.taxName || "Tax")} number: ${esc(look.taxNumber)}</div>` : ""}
${r.top.trim() ? `<div style="margin-top:1mm">${block(r.top)}</div>` : ""}${d.mark ? `<div class="mark">${esc(d.mark)}</div>` : ""}</div>
<div class="line"></div>
${row(d.isReturn ? "Return" : "Receipt", `<b>${esc(d.number)}</b>`)}
${row("Date", esc(formatDate(d.at, { calendar: look.calendar, timeZone: look.timeZone, time: true })))}
${r.showWorker ? row("Served by", esc(d.worker)) : ""}
<div class="line"></div>
${lines}
<div class="line"></div>
${d.discount > 0 || (d.tax > 0 && !d.taxInside) ? row("Sum", n(d.subtotal)) : ""}
${d.discount > 0 ? row("Discount", `-${n(d.discount)}`) : ""}
${d.taxInside ? "" : taxRow}
${row(d.isReturn ? "Given back" : "Total", esc(formatMoney(d.total, money)), "total")}
${d.taxInside ? taxRow : ""}
${pays}${change > 0 ? row("Change", n(change)) : ""}
${r.bottom.trim() ? `<div class="line"></div><div class="c">${block(r.bottom)}</div>` : ""}
</body></html>`;
}
