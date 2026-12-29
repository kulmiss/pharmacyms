import type { PublicData } from "../../data";
import { Head, Services, Why } from "../../parts";

/** The page About us. Also used by the preview of the super admin. */
export function About({ data }: { data: PublicData }) {
  const { t, parts, settings } = data;
  const photo = settings.website.aboutImage;
  const words = <p className="lead lines first">{t("about.text")}</p>;
  return (
    <div data-part="about">
      <Head title={t("about.title")} />
      <section className="band">
        {photo ? (
          <div className="split">
            <div>{words}</div>
            <img className="photo" src={photo} alt="" />
          </div>
        ) : (
          <div>{words}</div>
        )}
      </section>
      {/* A part that is hidden on Home is hidden here too. */}
      {parts.includes("services") && (
        <section className="band tint">
          <div>
            <h2>{t("services.title")}</h2>
            <Services data={data} />
          </div>
        </section>
      )}
      {parts.includes("why") && (
        <section className="band">
          <div>
            <h2>{t("why.title")}</h2>
            <Why data={data} />
          </div>
        </section>
      )}
    </div>
  );
}
