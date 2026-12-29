import { publicData } from "../../data";
import { Head, Services, Why } from "../../parts";

export const metadata = { title: "About us" };

export default async function About() {
  const data = await publicData();
  const { t, parts } = data;
  return (
    <>
      <Head title={t("about.title")} />
      <section className="band">
        <div>
          <p className="lead lines first">{t("about.text")}</p>
        </div>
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
    </>
  );
}
