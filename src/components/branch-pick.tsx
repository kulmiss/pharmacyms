"use client";
import { useEffect, useState } from "react";
import useSWR from "swr";
import { useApp } from "./app-context";
import { Field, Select } from "./ui";
import type { ApiData } from "@/lib/api-types";
import { fetcher } from "@/lib/client";
import type { GET as BranchesGet } from "@/app/api/v1/branches/route";

export function useBranches() {
  const { data } = useSWR<ApiData<typeof BranchesGet>>("/branches", fetcher);
  const branches = data?.branches ?? [];
  return {
    branches,
    open: branches.filter((b) => b.active),
    nameOf: (id: string) => branches.find((b) => b.id === id)?.name ?? "",
  };
}

/** A filter for lists. Only people who see all branches get it. "" = all branches. */
export function BranchFilter({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { user } = useApp();
  const { branches } = useBranches();
  if (!user.allBranches || branches.length < 2) return null;
  return (
    <Field label="Branch">
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All branches</option>
        {branches.map((b) => (
          <option key={b.id} value={b.id}>
            {b.name}
          </option>
        ))}
      </Select>
    </Field>
  );
}

const KEY = "pms-work-branch";
/**
 * The branch where the work happens. A worker of one branch has no choice. The owner picks one, and the computer
 * remembers it. "" = not known yet.
 */
export function useWorkBranch() {
  const { user } = useApp();
  const { open } = useBranches();
  const [picked, setPicked] = useState("");
  useEffect(() => {
    if (!user.allBranches) return;
    try {
      setPicked(localStorage.getItem(KEY) ?? "");
    } catch {} // the browser keeps nothing: pick it each time
  }, [user.allBranches]);
  const pick = (id: string) => {
    setPicked(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {}
  };
  if (!user.allBranches) return { branchId: user.branchId ?? "", box: null };
  const branchId =
    open.find((b) => b.id === picked)?.id ?? open.find((b) => b.id === user.branchId)?.id ?? open[0]?.id ?? "";
  return {
    branchId,
    box:
      open.length > 1 ? (
        <Field label="Branch">
          <Select value={branchId} onChange={(e) => pick(e.target.value)}>
            {open.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null,
  };
}
