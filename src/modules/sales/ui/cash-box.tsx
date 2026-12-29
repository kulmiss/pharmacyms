"use client";
import { useEffect } from "react";
import useSWR from "swr";
import { useApp } from "@/components/app-context";
import { useBranches } from "@/components/branch-pick";
import { Field, Select } from "@/components/ui";
import type { ApiData } from "@/lib/api-types";
import { errorText, fetcher } from "@/lib/client";
import type { GET as BoxesGet } from "@/app/api/v1/shifts/boxes/route";

export type Box = ApiData<typeof BoxesGet>["boxes"][number];

export type PickedBox = string | null | undefined;

/**
 * From which cash box the money comes. The own open shift is picked at once.
 * value: null = no cash box. undefined = the list is not here yet: then nobody can save, or the money of a slow
 * computer would come from the wrong place.
 * must = the money surely comes from a cash box (a customer stands here).
 */
export function CashBox({
  branchId,
  value,
  onChange,
  must,
}: {
  branchId?: string;
  value: PickedBox;
  onChange: (id: PickedBox) => void;
  must?: boolean;
}) {
  const { user } = useApp();
  const { nameOf } = useBranches();
  const { data, error } = useSWR<ApiData<typeof BoxesGet>>(`/shifts/boxes?branchId=${branchId ?? ""}`, fetcher);
  const boxes = data?.boxes;
  const first = boxes?.find((b) => b.mine) ?? (must && boxes?.length === 1 ? boxes[0] : undefined);
  useEffect(() => {
    onChange(boxes ? (first?.id ?? null) : undefined);
  }, [!!boxes, branchId, first?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Field
      label="From which cash box?"
      error={error && !boxes ? errorText(error) : undefined}
      hint={must && boxes && !boxes.length ? "No shift is open. Please open a shift first." : undefined}
    >
      <Select
        disabled={!boxes}
        data-field="shiftId"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">
          {!boxes ? "Loading..." : must ? "Pick a cash box" : "Other money (not from a cash box)"}
        </option>
        {boxes?.map((b) => (
          <option key={b.id} value={b.id}>
            Computer {b.letter}, {b.userName}
            {user.allBranches && !branchId ? ` (${nameOf(b.branchId)})` : ""}
          </option>
        ))}
      </Select>
    </Field>
  );
}
