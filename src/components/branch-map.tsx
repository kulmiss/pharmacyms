"use client";
import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

type Props = { branches: { id: string; name: string; lat: number | null; lng: number | null }[] };

/**
 * The label of a point on the map, as plain text. Leaflet reads a normal text as HTML: a branch named
 * "<img src=x onerror=...>" would run as code in the browser of everybody who opens the map.
 */
function label(text: string) {
  const el = document.createElement("span");
  el.textContent = text;
  return el;
}

/** All branches on a map (OpenStreetMap). */
export default function BranchMap({ branches }: Props) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let gone = false;
    // When the box changes size, tell the map, so it fills the whole box.
    const watch = new ResizeObserver(() => map?.invalidateSize());
    (async () => {
      const L = (await import("leaflet")).default;
      if (gone || !el.current) return;
      map = L.map(el.current, { scrollWheelZoom: false });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 18,
        attribution: "© OpenStreetMap",
      }).addTo(map);
      const points: [number, number][] = [];
      for (const b of branches) {
        if (b.lat == null || b.lng == null) continue;
        points.push([b.lat, b.lng]);
        L.circleMarker([b.lat, b.lng], { radius: 9, color: "#0f766e", fillOpacity: 0.9, weight: 2 })
          .addTo(map)
          .bindTooltip(label(b.name));
      }
      map.fitBounds(points, { padding: [40, 40], maxZoom: 15 });
      watch.observe(el.current);
    })();
    return () => {
      gone = true;
      watch.disconnect();
      map?.remove();
    };
  }, [branches]);
  return <div ref={el} className="map" role="region" aria-label="Map of our branches" />;
}
