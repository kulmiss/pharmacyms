import Link from "next/link";
import { Baby, Clock, MapPin, Navigation, Phone, Pill, Sparkles, Stethoscope } from "lucide-react";
import type { PublicBranch, PublicData } from "./data";
import { mapLink } from "./map-link";

// Pieces that more than one public page uses.

/** The colored top of a page. */
export function Head({ title, text }: { title: string; text?: string }) {
  return (
    <section className="head">
      <div>
        <h1>{title}</h1>
        {text && <p className="lead">{text}</p>}
      </div>
    </section>
  );
}

/** One branch: address, phone, opening hours, and a link to the map. */
export function BranchCard({ b }: { b: PublicBranch }) {
  return (
    <article className="branch">
      <h3>{b.name}</h3>
      <ul>
        {b.address && (
          <li>
            <MapPin className="ic" aria-hidden />
            {b.address}
          </li>
        )}
        {b.hours && (
          <li>
            <Clock className="ic" aria-hidden />
            <span className="lines">{b.hours}</span>
          </li>
        )}
      </ul>
      <div className="acts">
        {b.phone && (
          <a className="btn" href={`tel:${b.phone.replace(/\s/g, "")}`}>
            <Phone className="ic" aria-hidden />
            {b.phone}
          </a>
        )}
        <a className="btn line" href={mapLink(b)} target="_blank" rel="noopener noreferrer">
          <Navigation className="ic" aria-hidden />
          Map
        </a>
      </div>
    </article>
  );
}

const SERVICES = [
  { key: "s1", icon: Pill },
  { key: "s2", icon: Sparkles },
  { key: "s3", icon: Baby },
  { key: "s4", icon: Stethoscope },
] as const;
export function Services({ data: { t } }: { data: PublicData }) {
  return (
    <ul className="cards">
      {SERVICES.map(({ key, icon: Icon }) => (
        <li key={key}>
          <i>
            <Icon className="ic" aria-hidden />
          </i>
          <h3>{t(`services.${key}`)}</h3>
          <p>{t(`services.${key}text`)}</p>
        </li>
      ))}
    </ul>
  );
}

export function Why({ data: { t } }: { data: PublicData }) {
  return (
    <ol className="why">
      {(["w1", "w2", "w3"] as const).map((k) => (
        <li key={k}>
          <h3>{t(`why.${k}`)}</h3>
          <p>{t(`why.${k}text`)}</p>
        </li>
      ))}
    </ol>
  );
}

/** A button that is a link. */
export function Go({ href, line, children }: { href: string; line?: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} className={line ? "btn line" : "btn big"}>
      {children}
    </Link>
  );
}

/** The drawing at the top, when there is no photo: shelves with bottles and boxes, and a big cross. */
export function Shelf() {
  return (
    <svg className="shelf" viewBox="0 0 520 420" aria-hidden>
      <rect x="20" y="20" width="480" height="380" rx="28" className="back" />
      <g className="board">
        <rect x="52" y="180" width="416" height="10" rx="5" />
        <rect x="52" y="330" width="416" height="10" rx="5" />
      </g>
      <g className="light">
        <rect x="72" y="104" width="46" height="76" rx="8" />
        <rect x="80" y="86" width="30" height="18" rx="4" />
        <rect x="132" y="124" width="70" height="56" rx="6" />
        <rect x="396" y="112" width="52" height="68" rx="8" />
        <rect x="404" y="94" width="36" height="18" rx="4" />
        <rect x="76" y="262" width="82" height="68" rx="6" />
        <rect x="380" y="254" width="34" height="76" rx="8" />
        <rect x="424" y="274" width="32" height="56" rx="8" />
      </g>
      <g className="accent">
        <rect x="72" y="130" width="46" height="24" />
        <rect x="132" y="140" width="70" height="10" />
        <rect x="76" y="288" width="82" height="14" />
        <rect x="380" y="282" width="34" height="20" />
        <rect x="172" y="286" width="26" height="44" rx="13" />
      </g>
      <circle cx="290" cy="210" r="92" className="round" />
      <path className="cross" d="M268 150h44v38h38v44h-38v38h-44v-38h-38v-44h38z" />
    </svg>
  );
}
