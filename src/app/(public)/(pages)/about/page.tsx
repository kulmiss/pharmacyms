import { publicData } from "../../data";
import { About } from "./about";

export const metadata = { title: "About us" };

export default async function AboutPage() {
  return <About data={await publicData()} />;
}
