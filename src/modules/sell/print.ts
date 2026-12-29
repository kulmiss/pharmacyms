"use client";
// Prints one receipt. The page itself does not change: the receipt is in a small hidden page.
import { receiptHtml, type ReceiptData, type ReceiptLook } from "./receipt";

const MM = 96 / 25.4;
let old: HTMLIFrameElement | null = null;

export async function printReceipt(data: ReceiptData, look: ReceiptLook) {
  old?.remove();
  const f = document.createElement("iframe");
  old = f;
  f.title = "Receipt";
  f.setAttribute("aria-hidden", "true");
  f.dataset.receipt = data.number;
  f.style.cssText = `position:fixed;left:-9999px;top:0;width:${look.receipt.paper}mm;height:10px;border:0`;
  const ready = new Promise((ok) => (f.onload = ok));
  f.srcdoc = receiptHtml(data, look);
  document.body.append(f);
  await ready;
  const doc = f.contentDocument!;
  await Promise.all(
    [...doc.images].map((i) => (i.complete ? null : new Promise((ok) => (i.onload = i.onerror = () => ok(null))))),
  );
  // The paper is exactly as long as the receipt. Else the printer pushes out a long empty piece.
  const high = Math.ceil(doc.body.getBoundingClientRect().height / MM) + 2;
  const style = doc.createElement("style");
  style.textContent = `@page{size:${look.receipt.paper}mm ${Math.max(high, look.receipt.paper + 1)}mm;margin:0}`;
  doc.head.append(style);
  f.contentWindow!.focus();
  f.contentWindow!.print();
}
