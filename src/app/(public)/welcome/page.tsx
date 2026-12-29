import { getSettings } from "@/lib/settings";
import { publicData } from "../data";
import { Home } from "./home";

// The public website. People who are not logged in see it at "/".
export async function generateMetadata() {
  const { branding: b } = await getSettings();
  return { title: { absolute: b.slogan ? `${b.name}: ${b.slogan}` : b.name }, description: b.slogan || b.name };
}

export default async function Landing() {
  return <Home data={await publicData()} />;
}
