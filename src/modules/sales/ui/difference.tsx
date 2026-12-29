"use client";
import { useApp } from "@/components/app-context";
import { Badge } from "@/components/ui";

/** Too little money in the cash box is red, too much is yellow. */
export function Difference({ n }: { n: number | null }) {
  const { cash } = useApp();
  if (n === null) return null;
  if (!n) return <Badge color="green">Right</Badge>;
  return <Badge color={n < 0 ? "red" : "amber"}>{`${cash(Math.abs(n))} ${n < 0 ? "too little" : "too much"}`}</Badge>;
}
