"use client";
// After a product is added to a list, the cursor waits in "How many". A worker who scans one product after the other
// scans the next one into that box: "5901234123457 boxes" of the product before.
import { useCallback, useEffect, useRef } from "react";
import { useToast } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { api, errorText } from "@/lib/client";
import type { Product } from "./product-form";
import type { GET as ProductsGet } from "@/app/api/v1/products/route";

/** Nobody types so many numbers for "How many". */
export const looksScanned = (text: string) => /^\d{8,}$/.test(text.trim());

/** Give it what is in the box. It adds the scanned product, and "back" gets the number that was typed before. */
export function useScanInBox(add: (p: Product, code: string) => void) {
  const toast = useToast();
  const now = useRef(add);
  useEffect(() => {
    now.current = add;
  });
  return useCallback(
    async (text: string, back: (typed: string) => void) => {
      const t = text.trim();
      back("");
      try {
        // "3" and then a scan: the normal barcodes have 13, 12 or 8 numbers.
        for (const code of new Set([t, t.slice(-13), t.slice(-12), t.slice(-8)])) {
          const r = await api<ApiData<typeof ProductsGet>>(`/products?page=1&take=8&q=${code}`);
          const p = r.products.find((x) => x.units.some((u) => u.barcode === code));
          if (!p) continue;
          back(t.slice(0, t.length - code.length));
          return now.current(p, code);
        }
        toast.error(`No product has the barcode ${t}.`);
      } catch (e) {
        toast.error(errorText(e));
      }
    },
    [toast],
  );
}
export type ScanInBox = ReturnType<typeof useScanInBox>;
