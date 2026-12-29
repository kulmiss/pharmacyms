// The Help guide. For the people who run the company. See content.ts for how it works.
import { ONLY_SUPER_ADMIN } from "@/lib/permissions";
import type { HelpTopic } from "./types";

export const OWNER_TOPICS: HelpTopic[] = [
  {
    id: "reports",
    part: "role",
    perm: ["reports.view"],
    feature: "reports",
    title: "Reports: sales, profit, stock, tax",
    sub: "20 reports, for any days and any branch.",
    page: { href: "/reports", label: "Open Reports" },
    blocks: [
      {
        steps: [
          "Pick a report on the left. On a phone, pick it in the list on top.",
          "Pick the dates, and the branch if you see all branches.",
          'Press "Excel" or "PDF" to save it. You see the buttons only if your role may download.',
        ],
      },
      {
        words: [
          ["Net sales", "What was sold, minus what customers brought back."],
          ["Profit", "Net sales without tax, minus the buying price of the products."],
          ["Returns", "They count on the day the customer came back, not on the day of the sale."],
          ["Cancelled sales", "They do not count in any total. They have an own report."],
          ["Slow products", "They take your money and do not sell. Buy less of them."],
        ],
      },
      { tip: "A computer without internet sends its sales later. Then the numbers of that day still change." },
      { warn: "The tax report shows your numbers. Ask a local expert how to send them to the tax office." },
    ],
  },
  {
    id: "emails",
    part: "role",
    perm: ["reports.view"],
    feature: "reports",
    title: "Reports by email",
    sub: "Every morning at 7:00: yesterday, with the problems first.",
    blocks: [
      {
        words: [
          ["Every morning", "The sales of yesterday, what needs you now, and the best products."],
          ["Every Monday", "The numbers of last week. For the owner and the accountant."],
          ["Day 1 of the month", "The money and the tax of last month. For the owner and the accountant."],
          ["At once", "When the cash of a shift is not right."],
        ],
      },
      {
        steps: ['Press your name on top, then "My emails".', "Type your email address, and pick what you want to get."],
      },
      {
        p: "A manager gets the numbers of the own branch. The Excel and PDF files come only if the role may download.",
      },
    ],
  },
  {
    id: "unlock",
    part: "role",
    perm: ["users.unlock", "users.view"],
    title: "Workers: see and unlock",
    sub: "Help a worker who cannot log in.",
    page: { href: "/workers", label: "Open Workers" },
    blocks: [
      { p: "The Workers page shows the people of your branch, their role, and their last login." },
      {
        p: "A worker typed the wrong password too many times (normally 5)? Their account is locked for a while (normally 1 hour). To open it now:",
      },
      { steps: ['Open "Workers".', 'Find the worker. Their status says "Locked".', 'Press "Unlock".'] },
      { p: "You cannot change an account that is stronger than yours." },
    ],
  },
  {
    id: "activity",
    part: "role",
    perm: ["activity.view"],
    feature: "activity",
    title: "Activity Log",
    sub: "See who did what, and when.",
    page: { href: "/activity", label: "Open Activity Log" },
    blocks: [
      {
        p: "Every important action is saved here: sales, stock changes, prices, cash counts, logins and more.",
      },
      {
        p: "Search by text or name. Use the filter for dates, branch or kind of action. Click a row to see the old and new values.",
      },
    ],
  },
  {
    id: "watchdog",
    part: "role",
    perm: ["watchdog.view"],
    feature: "watchdog",
    title: "Watchdog",
    sub: "The system watches for problems for you.",
    page: { href: "/watchdog", label: "Open Watchdog" },
    blocks: [
      {
        p: "Watchdog looks for strange activity, money differences and system health. System health means: is the system fast and working well?",
      },
      {
        list: [
          '"All good" means nothing strange was found.',
          '"Background work" shows jobs the system runs by itself, like the daily check of expiry dates.',
          '"SMS" shows if the system can send SMS.',
        ],
      },
    ],
  },
  {
    id: "workers-manage",
    part: "role",
    perm: ["users.manage"],
    title: "Add and change workers",
    sub: "Give a new worker an account.",
    page: { href: "/workers", label: "Open Workers" },
    blocks: [
      {
        steps: [
          'Open "Workers". Press "Add worker".',
          "Type the full name and phone number. The worker logs in with this phone.",
          "Tick one or more roles, and pick the branch.",
          "Type a first password (at least 6 letters or numbers). Tell it to the worker.",
          'Press "Save".',
        ],
      },
      { p: "Click a worker to change them. You can:" },
      {
        list: [
          '"Set new password": when they forgot it. They must log in again.',
          '"Turn off (left company)": they cannot log in any more. All their history stays saved. You can turn it on again later.',
          '"Log out of all devices": for example when a phone is lost.',
          '"Reset authenticator app": only for two-step login, when the phone is lost or changed.',
        ],
      },
      { warn: "Never share one account between two workers. Each worker needs their own account." },
    ],
  },
  {
    id: "online-now",
    part: "role",
    perm: ["users.online"],
    title: "See who is online now",
    sub: "Which workers are logged in at this moment.",
    page: { href: "/workers/online", label: "Open Online now" },
    blocks: [
      {
        steps: [
          'Open "Online now" in the menu (under Setup), or press "Online now" on the Workers page.',
          "You see one line for each phone or computer where a worker is logged in.",
        ],
      },
      {
        list: [
          'Green "Online now": they used the system in the last 5 minutes.',
          'Gray "Logged in": they are still logged in, but did nothing for a while. "Last seen" shows when.',
          "The list updates by itself every 30 seconds.",
          "On the Workers page, a green dot next to a name means the worker is online now.",
        ],
      },
      {
        p: 'Press "Log out" on a line to close that one device (for example a phone that was left open). The worker can log in again with their password. To stop a worker for good, turn off their account.',
      },
      { warn: "You cannot log out a worker whose role can do more than your own role." },
    ],
  },
  {
    id: "roles",
    part: "role",
    perm: ["roles.manage"],
    title: "Roles",
    sub: "Choose what each kind of worker may do.",
    page: { href: "/roles", label: "Open Roles" },
    blocks: [
      {
        p: "A role is a list of things a worker may do. There are ready-made roles: Super admin, Owner, Manager, Pharmacist, Cashier, Stock worker, Accountant. One worker can have more than one role.",
      },
      {
        steps: [
          'Open "Roles". Press "Make a role".',
          "Type the role name and what it is for.",
          "Tick what this role may do.",
          "Type the biggest discount this role may give alone. For more, a manager must say yes.",
          'Tick "Sees all branches" only if this role works for all branches. If not ticked, the worker sees only their own branch.',
          'Press "Save".',
        ],
      },
      { warn: "Give each role only what it needs. For example, a cashier does not need to change prices." },
    ],
  },
  {
    id: "branches",
    part: "role",
    perm: ["branches.manage"],
    title: "Branches",
    sub: "Add or change a branch.",
    page: { href: "/branches", label: "Open Branches" },
    blocks: [
      {
        steps: [
          'Open "Branches". Press "Add branch".',
          "Type the name, address, phone and opening hours. Customers see them on the website and on the receipt.",
          'Press "Save".',
        ],
      },
      { p: "Turn off a branch when it is closed for a longer time. Its workers can not sell there. Nothing is lost." },
    ],
  },
  {
    id: "settings",
    part: "role",
    perm: ["settings.manage"],
    title: "Settings",
    sub: "The look, the money and the rules of the pharmacy.",
    page: { href: "/settings", label: "Open Settings" },
    blocks: [
      {
        words: [
          ["Name and look", "The name, slogan, logo, color, and the picture on the login page."],
          [
            "Country and money",
            "The country, the kind of money, the time zone, how dates look, and the phone numbers.",
          ],
          ["Selling", "Barcode scanner, expired medicine, days for returns, and days to sell without internet."],
          ["Tax", "Tax on or off, its name and percent, and if it is in the prices already."],
          ["Payments", "The names of your mobile money services and banks."],
          ["Receipt", "The width of the paper, and the texts on it."],
          ["Rules", "Auto logout, the daily message, and the email of the accountant."],
        ],
      },
      { p: "Before you start to sell, ask a local expert about these things:" },
      {
        list: [
          "Tax: do you need it, how much is it, and which products have no tax?",
          "The receipt: which words and numbers must be on it?",
          "Medicine: which products need a paper from a doctor?",
          "Expired medicine: does the law say that the system must block it?",
          "How many years must you keep sales and stock history? The system never deletes them.",
        ],
      },
      { warn: "A new kind of money can not be picked after the first sale. The old numbers would be wrong." },
    ],
  },
  {
    id: "features",
    part: "role",
    perm: ["features.manage"],
    title: "Feature Switches",
    sub: "Turn parts of the system on or off.",
    page: { href: "/features", label: "Open Feature Switches" },
    blocks: [
      { p: "Turn a part of the system ON or OFF for the whole pharmacy. The change works at once." },
      { p: "When a part is OFF, its page and buttons are hidden, and its help is hidden here too." },
      { p: '"Change history" shows who changed what, and when.' },
    ],
  },
  {
    id: "website",
    part: "role",
    perm: [ONLY_SUPER_ADMIN],
    title: "Change the website",
    sub: "The page that customers see first.",
    page: { href: "/website", label: "Open Website" },
    blocks: [
      { p: "You can change the 2 colors, the texts, the pictures and the parts of the page." },
      {
        steps: [
          'Open "Website" in the menu.',
          "Press a part in the preview, or in the list. Its boxes open.",
          "Change what you want. It is saved by itself. Customers do not see it yet.",
          "Look at the preview, for a computer and for a phone.",
          'Press "Publish". Now customers see it.',
        ],
      },
      {
        list: [
          'Hide a part: turn off "Customers see this part". "Move up" and "Move down" change its place.',
          '"Add your own part" makes a new part with a title, a text and a picture.',
          "An empty box brings the first text back.",
          "Words like {company} are filled in by the system. Do not change them.",
        ],
      },
      {
        p: 'Did you make a mistake? Open "Go back" at the end of the list. You can go back to the last version, or start again with the first design.',
      },
      { p: "The branches, phones and opening hours come from the page Branches." },
    ],
  },
  {
    id: "email-setup",
    part: "role",
    perm: [ONLY_SUPER_ADMIN],
    title: "Set up the emails",
    sub: "The account that sends reports and alerts to the team.",
    page: { href: "/settings?tab=email", label: "Open Settings > Email" },
    blocks: [
      {
        steps: [
          "Pick who sends your emails. Gmail is a good start.",
          "Type the email address and its password. For Gmail this is an App password (16 letters), not your normal password. You make it in your Google account, under 2-Step Verification.",
          'Press "Save email account".',
          'Type your own address under "Test it" and press "Send a test".',
          'Type the email address of each owner and manager in "Workers".',
        ],
      },
      {
        list: [
          "You get an email when the backup or the system has a problem, and when a new version is ready. The owner does not get these.",
          'The list shows sent and failed emails. Press "Send again" on a failed one.',
          "The password is locked, and never shown again.",
          "You have your own domain name later? Change the account here. Nothing else is needed.",
        ],
      },
      { warn: "Check each address well. The emails hold money numbers." },
    ],
  },
  {
    id: "update-and-backup",
    part: "role",
    perm: [ONLY_SUPER_ADMIN],
    title: "Update and backup",
    sub: "Get the new version, and keep a copy of everything.",
    page: { href: "/system", label: "Open Update and backup" },
    blocks: [
      {
        steps: [
          'Press "Look for a new version". You see what is new.',
          'Press "Update now" and type your login password.',
          "The system makes a backup and builds the new version. Everybody can keep working.",
          'Then it closes for 1 to 3 minutes. Workers see "Updating, please wait". A half-filled form stays on the screen.',
          "The new version is tested, and the system opens again.",
        ],
      },
      {
        p: "If something goes wrong, the old version and the old data come back by themselves. Nothing is lost.",
      },
      {
        p: '"Make a backup file" makes one zip file with everything: the database, photos, code, secret keys and Excel lists.',
      },
      {
        list: [
          "Choose a password for the file, and write it on paper. If it is lost, nobody can open the file.",
          "Keep the file in a safe place. It holds all data and all keys. Do not send it to anybody.",
          "To open it on Windows, use the free program 7-Zip.",
          "The file is deleted from the server after 24 hours, so download it soon.",
        ],
      },
    ],
  },
];
