import { publicData } from "../../data";
import { Head } from "../../parts";
import { BranchList } from "./branch-list";

export const metadata = { title: "Our branches" };

export default async function PublicBranches() {
  const { list, branches, t } = await publicData();
  if (!list) return <Head title="This page is not open now" text="Please call your branch." />;
  return <BranchList branches={branches} title={t("branches.title")} text={t("branches.text")} />;
}
