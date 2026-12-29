import { Badge } from "@/components/ui";

const STATES: Record<string, [string, "amber" | "green" | "gray"]> = {
  WAITING: ["Waits", "amber"],
  BACK: ["On sale again", "green"],
  GONE: ["Thrown away", "gray"],
};
export function ReturnState({ state }: { state: string }) {
  const [text, color] = STATES[state] ?? [state, "gray"];
  return <Badge color={color}>{text}</Badge>;
}
