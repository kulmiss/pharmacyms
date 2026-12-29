"use client";
import { useToast } from "@/components/ui";
import { errorText } from "@/lib/client";
import { waitingFile } from "../engine";

/** The internet stays away, or this computer is broken soon: take the sales to another computer. */
export function SaveToStick() {
  const toast = useToast();
  const go = async () => {
    try {
      const f = await waitingFile();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([f.text], { type: "application/octet-stream" }));
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      toast.ok(`The file is saved. A manager can add it on another computer: Sales, "Add a sales file".`);
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  return (
    <button type="button" className="font-semibold underline" onClick={() => void go()}>
      Save them in a file
    </button>
  );
}
