// The Help guide. Very easy English: short sentences, common words.
// Each topic says who sees it. "General" topics are for everyone.
// The other topics show only if the worker's role has the permission (and the feature is ON).

import { companyName } from "@/lib/company";
import type { HelpBlock, HelpTopic } from "./types";
import { GENERAL_TOPICS } from "./topics-general";
import { SELL_TOPICS } from "./topics-sell";
import { STOCK_TOPICS } from "./topics-stock";
import { OWNER_TOPICS } from "./topics-owner";

export type { HelpBlock, HelpTopic, HelpWho } from "./types";

/** The order here is the order in the guide. */
export const HELP_TOPICS: HelpTopic[] = [...GENERAL_TOPICS, ...SELL_TOPICS, ...STOCK_TOPICS, ...OWNER_TOPICS];

export type HelpViewer = {
  can: (perm: string) => boolean;
  on: (feature: string) => boolean;
  isOwner: boolean;
  company?: string;
};

/** In the help texts, {{company}} is the company name from Settings > Branding. */
export const COMPANY_WORD = "{{company}}";

/** Puts the company name in place of {{company}} in every text of a topic. */
export function fillCompany(t: HelpTopic, company: string): HelpTopic {
  const f = (x: string) => x.split(COMPANY_WORD).join(company);
  const blocks = t.blocks.map((b): HelpBlock => {
    if ("p" in b) return { p: f(b.p) };
    if ("steps" in b) return { steps: b.steps.map(f) };
    if ("list" in b) return { list: b.list.map(f) };
    if ("words" in b) return { words: b.words.map(([w, m]) => [f(w), f(m)] as [string, string]) };
    if ("tip" in b) return { tip: f(b.tip) };
    return { warn: f(b.warn) };
  });
  return { ...t, title: f(t.title), sub: f(t.sub), blocks };
}

/** The topics this worker may see: all general topics, plus the topics for their role. */
export function topicsFor(v: HelpViewer, topics: HelpTopic[] = HELP_TOPICS): HelpTopic[] {
  return filterTopics(v, topics).map((t) => fillCompany(t, companyName(v.company)));
}

function filterTopics(v: HelpViewer, topics: HelpTopic[]): HelpTopic[] {
  return topics.filter((t) => {
    if (t.feature && !v.on(t.feature)) return false;
    if (t.ownerOnly && !v.isOwner) return false;
    if (t.perm && !t.perm.some(v.can)) return false;
    return true;
  });
}

/** The topics about one page, like "/stock/expiry". A page inside another one ("/products/abc") has the help of the outer one. */
export function topicsOfPage(path: string, topics: HelpTopic[]): HelpTopic[] {
  for (let at = path; at.length > 1; at = at.slice(0, at.lastIndexOf("/"))) {
    const found = topics.filter((t) => t.page?.href.split("?")[0] === at || t.also?.includes(at));
    if (found.length) return found;
  }
  return [];
}

/** All the words of a topic, for the search box. */
export function topicText(t: HelpTopic): string {
  const parts: string[] = [t.title, t.sub];
  for (const b of t.blocks) {
    if ("p" in b) parts.push(b.p);
    else if ("steps" in b) parts.push(...b.steps);
    else if ("list" in b) parts.push(...b.list);
    else if ("words" in b) parts.push(...b.words.flat());
    else if ("tip" in b) parts.push(b.tip);
    else parts.push(b.warn);
  }
  return parts.join(" ").toLowerCase();
}
