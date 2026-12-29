import type { MovePart, OwnPart } from "@/lib/website";
import type { PublicData } from "../data";
import { BranchCard, Go, Services, Shelf, Why } from "../parts";

// The home page of the website. Each part is one function below. A part with nothing to show returns null.
// data-part = the name of the part in PARTS (src/lib/website.ts). The "Website" screen uses it to find the part.
export function Home({ data }: { data: PublicData }) {
  return (
    <>
      <Top data={data} />
      {data.parts.map((key) => {
        const own = data.own.find((o) => o.id === key);
        if (own) return <Own key={key} part={own} />;
        const View = VIEWS[key as MovePart];
        return <View key={key} data={data} />;
      })}
    </>
  );
}

type Part = { data: PublicData };

const VIEWS: Record<MovePart, (p: Part) => React.ReactNode> = {
  services: WhatWeHave,
  why: WhyUs,
  branches: Branches,
  reviews: Reviews,
  help: Help,
  end: End,
};

/** A part that the super admin made: a title, a text and a picture. An empty part does not show. */
function Own({ part: { id, title, text, image } }: { part: OwnPart }) {
  if (!title && !text && !image) return null;
  const words = (
    <div>
      {title && <h2>{title}</h2>}
      {text && <p className="lead lines">{text}</p>}
    </div>
  );
  return (
    <section className="band" data-part={id}>
      {image ? (
        <div className={title || text ? "split" : undefined}>
          {(title || text) && words}
          <img className="photo" src={image} alt="" loading="lazy" />
        </div>
      ) : (
        words
      )}
    </section>
  );
}

function Top({ data: { settings, list, branches, t } }: Part) {
  const phone = branches.length === 1 && branches[0].phone;
  return (
    <section className="hero" data-part="top">
      <div className="split">
        <div>
          <h1>{t("top.title")}</h1>
          <p className="lead">{t("top.text")}</p>
          <div className="acts">
            <Go href={list ? "/our-branches" : "/about"}>{list ? t("top.button") : "About us"}</Go>
            {phone && (
              <a className="btn line" href={`tel:${phone.replace(/\s/g, "")}`}>
                {phone}
              </a>
            )}
          </div>
        </div>
        {settings.website.topImage ? <img className="photo" src={settings.website.topImage} alt="" /> : <Shelf />}
      </div>
    </section>
  );
}

function WhatWeHave({ data }: Part) {
  return (
    <section className="band" data-part="services">
      <div>
        <h2>{data.t("services.title")}</h2>
        <p className="lead">{data.t("services.text")}</p>
        <Services data={data} />
      </div>
    </section>
  );
}

function WhyUs({ data }: Part) {
  return (
    <section className="band tint" data-part="why">
      <div>
        <h2>{data.t("why.title")}</h2>
        <Why data={data} />
      </div>
    </section>
  );
}

const ON_HOME = 3;
function Branches({ data: { list, branches, t } }: Part) {
  if (!list || !branches.length) return null;
  return (
    <section className="band" data-part="branches">
      <div>
        <h2>{t("branches.title")}</h2>
        <p className="lead">{t("branches.text")}</p>
        <div className="branches">
          {branches.slice(0, ON_HOME).map((b) => (
            <BranchCard key={b.id} b={b} />
          ))}
        </div>
        {branches.length > ON_HOME && (
          <div className="acts">
            <Go href="/our-branches">{`See all ${branches.length} branches`}</Go>
          </div>
        )}
      </div>
    </section>
  );
}

// Real customer words, typed by the super admin. No words, no section.
function Reviews({ data: { reviews, t } }: Part) {
  if (!reviews.length) return null;
  return (
    <section className="band tint" data-part="reviews">
      <div>
        <h2>{t("reviews.title")}</h2>
        <div className="says">
          {reviews.map((r, i) => (
            <figure key={i}>
              <blockquote>{r.text}</blockquote>
              <figcaption>{[r.name, r.city].filter(Boolean).join(", ")}</figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function Help({ data: { t, questions } }: Part) {
  if (!questions.length) return null;
  return (
    <section className="band" data-part="help">
      <div className="split top">
        <div>
          <h2>{t("help.title")}</h2>
          <p className="lead">{t("help.text")}</p>
        </div>
        <div className="faq">
          {questions.map((x, i) => (
            <details key={i} open={!i}>
              <summary>{x.q}</summary>
              <p>{x.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function End({ data: { t, list } }: Part) {
  return (
    <section className="end" data-part="end">
      <div>
        <div>
          <h2>{t("end.title")}</h2>
          <p className="lead">{t("end.text")}</p>
        </div>
        {list && <Go href="/our-branches">Find a branch</Go>}
      </div>
    </section>
  );
}
