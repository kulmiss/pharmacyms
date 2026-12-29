"use client";
import { useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { Button, useToast } from "@/components/ui";
import { errorText, upload } from "@/lib/client";

/** The photo of a product: take one with the phone, or pick a file. */
export function PhotoBox({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      onChange(await upload(file, "products"));
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-3">
      <ProductPhoto url={value} className="h-20 w-20" />
      <div className="space-y-1">
        <input
          ref={input}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label="Photo of the product"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = ""; // the same photo can be picked again after a problem
            void pick(file);
          }}
        />
        <Button variant="secondary" size="sm" loading={busy} onClick={() => input.current?.click()}>
          {value ? "Other photo" : "Add photo"}
        </Button>
        {value && (
          <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={() => onChange("")}>
            Remove
          </Button>
        )}
      </div>
    </div>
  );
}

export function ProductPhoto({ url, className = "h-10 w-10" }: { url: string; className?: string }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" loading="lazy" className={`${className} shrink-0 rounded-lg bg-white object-contain`} />
  ) : (
    <span
      className={`${className} grid shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800`}
    >
      <Camera className="h-1/3 w-1/3" aria-hidden />
    </span>
  );
}
