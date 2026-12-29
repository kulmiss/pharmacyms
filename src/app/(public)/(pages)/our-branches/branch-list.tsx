"use client";
import dynamic from "next/dynamic";
import { memo, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type { PublicBranch } from "../../data";
import { BranchCard } from "../../parts";

// The map loads only in the browser (it needs the window). "memo": typing in the search box must not draw it again.
const BranchMap = memo(
  dynamic(() => import("@/components/branch-map"), { ssr: false, loading: () => <div className="map" /> }),
);

const SEARCH_FROM = 4;

/** The list of branches, with a search box (when there are many) and a map (when a branch has a place on the map). */
export function BranchList({ branches, title, text }: { branches: PublicBranch[]; title: string; text: string }) {
  const [find, setFind] = useState("");
  const shown = useMemo(() => {
    const t = find.trim().toLowerCase();
    return branches.filter((b) => !t || `${b.name} ${b.address}`.toLowerCase().includes(t));
  }, [branches, find]);
  return (
    <>
      <section className="head">
        <div>
          <h1>{title}</h1>
          <p className="lead">{text}</p>
          {branches.length >= SEARCH_FROM && (
            <label className="find">
              <Search className="ic" aria-hidden />
              <input
                aria-label="Find a branch"
                placeholder="Name or street"
                autoComplete="off"
                value={find}
                onChange={(e) => setFind(e.target.value)}
              />
            </label>
          )}
        </div>
      </section>
      <section className="band">
        <div>
          <div className="branches first" aria-live="polite">
            {shown.map((b) => (
              <BranchCard key={b.id} b={b} />
            ))}
          </div>
          {!shown.length && (
            <p className="lead">
              {branches.length ? "We have no branch with this name." : "Our branches will show here soon."}
            </p>
          )}
          {branches.some((b) => b.lat != null && b.lng != null) && <BranchMap branches={branches} />}
        </div>
      </section>
    </>
  );
}
