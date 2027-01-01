// The customer website: what the super admin can change on the "Website" screen (colors, texts, picture).
// They are only for the customer website. The staff pages keep the brand color (Settings > Branding).

// ---------- Texts ----------
type Field = { label: string; text: string; max: number; hint?: string };
type Part = { name: string; fields: Record<string, Field> };

const title = (text: string, label = "Title"): Field => ({ label, text, max: 80 });
const words = (text: string, label = "Text", hint?: string): Field => ({ label, text, max: 300, hint });

/** The parts of Home, from top to bottom, with every text and its first words. {company} is filled in. */
export const PARTS = {
  top: {
    name: "Top of the page",
    fields: {
      title: title("Your pharmacy, close to you."),
      text: words("Welcome to {company}. Come in, ask us, and find what you need for you and your family."),
      button: { label: "Button", text: "Find a branch", max: 24, hint: "It opens the page with all branches." },
    },
  },
  services: {
    name: "What we have",
    fields: {
      title: title("What we have"),
      text: words("We have medicine and many other things for your health and your home."),
      s1: title("Medicine", "Point 1"),
      s1text: words("With and without a doctor's paper.", "Point 1, text"),
      s2: title("Skin and hair care", "Point 2"),
      s2text: words("Creams, soaps and other care products.", "Point 2, text"),
      s3: title("Mother and baby", "Point 3"),
      s3text: words("Things for babies and their mothers.", "Point 3, text"),
      s4: title("Medical tools", "Point 4"),
      s4text: words("Like thermometers and blood pressure monitors.", "Point 4, text"),
    },
  },
  why: {
    name: "Why people come to us",
    fields: {
      title: title("Why people come to us"),
      w1: title("Ask our pharmacist", "Point 1"),
      w1text: words("A pharmacist is here to answer your questions.", "Point 1, text"),
      w2: title("We check the dates", "Point 2"),
      w2text: words("We look at the expiry dates of our medicine again and again.", "Point 2, text"),
      w3: title("Fast service", "Point 3"),
      w3text: words("We find your product fast, so you do not wait long.", "Point 3, text"),
    },
  },
  branches: {
    name: "Our branches",
    fields: {
      title: title("Our branches"),
      text: words(
        "Come to the branch that is close to you.",
        "Text",
        "The address, phone and opening hours come from Branches.",
      ),
    },
  },
  reviews: {
    name: "What people say",
    fields: { title: title("What people say") },
  },
  help: {
    name: "Common questions",
    fields: {
      title: title("Common questions"),
      text: words("Do you have another question? Call your nearest branch."),
    },
  },
  end: {
    name: "End of the page",
    fields: {
      title: title("We are happy to see you"),
      text: words("Come to your nearest branch, or call us."),
    },
  },
  about: {
    name: "About us (its own page)",
    fields: {
      title: title("About us"),
      text: {
        label: "Text",
        text: "{company} is a pharmacy for the whole family. Our team helps you to find the right product.",
        max: 1500,
      },
    },
  },
} satisfies Record<string, Part>;

export type PartKey = keyof typeof PARTS;
export type TextKey = { [P in PartKey]: `${P}.${keyof (typeof PARTS)[P]["fields"] & string}` }[PartKey];

/** Every text by its key, like "top.title". */
export const TEXTS = Object.fromEntries(
  Object.entries<Part>(PARTS).flatMap(([part, p]) =>
    Object.entries(p.fields).map(([field, f]) => [`${part}.${field}`, f]),
  ),
) as Record<TextKey, Field>;

export type Question = { q: string; a: string };
export type Review = { name: string; city: string; text: string };
/** A part that the super admin made. id = "own-" and some letters. */
export type OwnPart = { id: string; title: string; text: string; image: string };
/** The parts that can be moved and hidden: all but the top, which is always the first, and the page About us. */
export type MovePart = Exclude<PartKey, "top" | "about">;
export const MOVE_PARTS = (Object.keys(PARTS) as PartKey[]).filter((p): p is MovePart => p !== "top" && p !== "about");

export const FIRST_QUESTIONS: Question[] = [
  { q: "When are you open?", a: "Each branch has its own opening hours. You see them on the page Branches." },
  {
    q: "Do I need a paper from a doctor?",
    a: "For some medicine, yes. Please bring the paper with you. Our staff can tell you more.",
  },
  { q: "How do I know if you have my medicine?", a: "Please call your branch. We look for you." },
  { q: "How can I pay?", a: "You can pay with cash. Ask your branch about other ways to pay." },
];

/** The most letters in a box, and the most lines in a list. */
export const WEBSITE_LIMITS = {
  questions: 12,
  question: 120,
  answer: 400,
  reviews: 6,
  review: 300,
  name: 40,
  own: 6,
  ownTitle: 80,
  ownText: 800,
};

export type WebsiteSettings = {
  mainColor: string;
  accentColor: string;
  /** The photo at the top. Empty = the drawing. */
  topImage: string;
  /** The photo on the page About us. Empty = no photo. */
  aboutImage: string;
  /** Only the texts that are changed. A text that is not here has its first words. */
  texts: Partial<Record<TextKey, string>>;
  /** null = the first questions. */
  questions: Question[] | null;
  /** Real words of customers. No words = this part does not show. */
  reviews: Review[];
  own: OwnPart[];
  /** The parts from top to bottom, own parts too. Empty = the first order. Read it with partOrder(). */
  order: string[];
  /** Parts that customers do not see. */
  hidden: string[];
};

export const DEFAULT_WEBSITE: WebsiteSettings = {
  mainColor: "#0f766e",
  accentColor: "#f59e0b",
  topImage: "",
  aboutImage: "",
  texts: {},
  questions: null,
  reviews: [],
  own: [],
  order: [],
  hidden: [],
};

/**
 * All parts from top to bottom. A part that is not in the saved order gets a place too: a part that came with an update
 * goes after the part before it, and an own part goes above the end of the page.
 */
export function partOrder({ order, own }: Pick<WebsiteSettings, "order" | "own">): string[] {
  const all = [...MOVE_PARTS, ...own.map((o) => o.id)];
  const out = [...new Set(order)].filter((p) => all.includes(p));
  MOVE_PARTS.forEach((p, i) => {
    if (!out.includes(p)) out.splice(i ? out.indexOf(MOVE_PARTS[i - 1]) + 1 : 0, 0, p);
  });
  for (const o of own) if (!out.includes(o.id)) out.splice(out.at(-1) === "end" ? out.length - 1 : out.length, 0, o.id);
  return out;
}

/** The name of a part in easy words. */
export const partName = (key: string, own: OwnPart[]) =>
  Object.hasOwn(PARTS, key) ? PARTS[key as PartKey].name : own.find((o) => o.id === key)?.title.trim() || "New part";

/** Words the system fills in. */
export const FILL_WORDS = { company: "the name of the pharmacy" };

/** A wrong word like {compani} in a text, or null. It would leave a hole in the text. */
export const wrongWord = (text: string) =>
  text.match(/\{\w*\}/g)?.find((w) => !Object.hasOwn(FILL_WORDS, w.slice(1, -1))) ?? null;
export const wrongWordText = (w: string) =>
  `The system does not know ${w}. You can use ${Object.keys(FILL_WORDS)
    .map((k) => `{${k}}`)
    .join(", ")}.`;

/** Gives the text for a key: the changed one, or the first one. */
export function siteTexts(site: WebsiteSettings, fill: Record<keyof typeof FILL_WORDS, string>) {
  const full = (text: string) =>
    text.replace(/\{(\w+)\}/g, (all, k) => (Object.hasOwn(fill, k) ? fill[k as keyof typeof fill] : all));
  return {
    t: (key: TextKey) => full(site.texts[key] || TEXTS[key].text),
    // A line with an empty box is not ready, so it does not show.
    questions: (site.questions ?? FIRST_QUESTIONS)
      .filter((x) => x.q.trim() && x.a.trim())
      .map((x) => ({ q: full(x.q), a: full(x.a) })),
    // The box under "What they say" promises that {company} is filled in. Before, customers saw "{company}".
    reviews: site.reviews
      .filter((r) => r.text.trim())
      .map((r) => ({ name: full(r.name), city: full(r.city), text: full(r.text) })),
    own: site.own.map((o) => ({ ...o, title: full(o.title), text: full(o.text) })),
    /** The parts that show, from top to bottom. */
    parts: partOrder(site).filter((p) => !site.hidden.includes(p)),
  };
}

// ---------- Colors ----------
// Big parts, titles and signs use the main color, the most important buttons use the accent color.
export const COLORS: Record<"mainColor" | "accentColor", { name: string; color: string }[]> = {
  mainColor: [
    { name: "Green", color: "#0f766e" },
    { name: "Dark green", color: "#166534" },
    { name: "Blue", color: "#1d4ed8" },
    { name: "Purple", color: "#6d28d9" },
    { name: "Dark red", color: "#9f1239" },
  ],
  accentColor: [
    { name: "Orange", color: "#f59e0b" },
    { name: "Yellow", color: "#facc15" },
    { name: "Light green", color: "#86efac" },
    { name: "Light blue", color: "#7dd3fc" },
    { name: "White", color: "#ffffff" },
  ],
};

const BLACK = "#0f172a";
const WHITE = "#ffffff";

/** How bright a color like #0f766e is, from 0 (black) to 1 (white). */
function brightness(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** How easy it is to read one color on the other: 1 (not at all) to 21 (black on white). 4.5 is good for normal text. */
export function contrast(a: string, b: string) {
  const [low, high] = [brightness(a), brightness(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Black or white: the one that is easier to read on this color. */
export const textOn = (color: string) => (contrast(color, BLACK) >= contrast(color, WHITE) ? BLACK : WHITE);

/** Problems of the 2 colors in easy words. The person can still use them. */
export function colorWarnings({ mainColor, accentColor }: Pick<WebsiteSettings, "mainColor" | "accentColor">) {
  const out: string[] = [];
  for (const [name, c] of [
    ["main", mainColor],
    ["accent", accentColor],
  ])
    if (contrast(c, textOn(c)) < 4.5)
      out.push(`Text on the ${name} color is hard to read. Pick a lighter or a darker color.`);
  // Titles and signs in the main color are on white.
  if (contrast(mainColor, WHITE) < 4.5) out.push("The main color is hard to see on white. Pick a darker color.");
  const apart = [1, 3, 5].map(
    (i) => parseInt(mainColor.slice(i, i + 2), 16) - parseInt(accentColor.slice(i, i + 2), 16),
  );
  if (Math.hypot(...apart) < 90) out.push("The 2 colors are almost the same. The buttons will not stand out.");
  return out;
}

/** The colors as CSS variables, for the box around the public website. */
export function websiteColors({ mainColor, accentColor }: Pick<WebsiteSettings, "mainColor" | "accentColor">) {
  return {
    "--main": mainColor,
    "--on-main": textOn(mainColor),
    "--accent": accentColor,
    "--on-accent": textOn(accentColor),
  } as Record<string, string>;
}
