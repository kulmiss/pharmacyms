import { describe, expect, it } from "vitest";
import { HELP_TOPICS, topicsFor, topicText } from "@/modules/help/content";
import { READY_ROLES } from "@/lib/permissions";

const ALL_ON = () => true;
function viewer(key: string, features: (f: string) => boolean = ALL_ON) {
  const r = READY_ROLES.find((x) => x.key === key)!;
  return {
    can: (p: string) => r.isSuperAdmin || r.permissions.includes(p),
    on: features,
    isOwner: r.isSuperAdmin || r.key === "owner",
  };
}
const ids = (key: string, f?: (x: string) => boolean) => topicsFor(viewer(key, f)).map((t) => t.id);
const GENERAL = HELP_TOPICS.filter((t) => t.part === "general").map((t) => t.id);

describe("Help guide", () => {
  it("every role sees all general topics", () => {
    for (const r of READY_ROLES) for (const g of GENERAL) expect(ids(r.key)).toContain(g);
  });

  it("a cashier sees no owner work", () => {
    for (const no of ["workers-manage", "settings", "features", "two-step", "website"])
      expect(ids("cashier")).not.toContain(no);
  });

  it("owner sees owner work and two-step login, not feature switches", () => {
    const o = ids("owner");
    expect(o).toEqual(expect.arrayContaining(["two-step", "settings", "branches", "workers-manage", "roles"]));
    for (const only of ["features", "website", "update-and-backup", "email-setup"]) {
      expect(o).not.toContain(only);
      expect(ids("super_admin")).toContain(only);
    }
  });

  it("a feature that is OFF hides its help", () => {
    expect(ids("owner")).toContain("watchdog");
    expect(ids("owner", (f) => f !== "watchdog")).not.toContain("watchdog");
  });

  it("topic ids are unique and search text has the words", () => {
    expect(new Set(HELP_TOPICS.map((t) => t.id)).size).toBe(HELP_TOPICS.length);
    expect(topicText(HELP_TOPICS.find((t) => t.id === "login")!)).toContain("forgot password");
  });
});
