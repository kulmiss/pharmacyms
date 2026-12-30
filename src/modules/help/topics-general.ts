// The Help guide. For everyone. See content.ts for how it works.
import type { HelpTopic } from "./types";

export const GENERAL_TOPICS: HelpTopic[] = [
  {
    id: "what",
    part: "general",
    title: "What is {{company}}?",
    sub: "The idea in one minute, and the words we use.",
    blocks: [
      { p: "This system helps the pharmacy with selling, stock, expiry dates, buying and money." },
      { p: "Here are the words you will see:" },
      {
        words: [
          ["Product", "Everything we sell: medicine, creams, baby items and medical tools."],
          ["General medicine name", "The name of what is inside, like Paracetamol. Two brands can have the same one."],
          ["Box, strip, pill", "The ways we sell a product. The system counts all of them in the smallest one."],
          ["Batch", "Products that came together. They have the same batch number and the same expiry date."],
          ["Expiry date", "The last day that a product is good."],
          ["Stock", "The products we have now in a branch."],
          ["Shift", "The time you work at the counter. You count the cash at the start and at the end."],
          ["Branch", "One shop of the pharmacy. Each branch has its own stock and money."],
        ],
      },
      { warn: "This system gives no medical advice. Only the pharmacist decides about medicine." },
    ],
  },
  {
    id: "login",
    part: "general",
    title: "Log in and log out",
    sub: "Phone number, password, and what to do if you are locked.",
    blocks: [
      { steps: ["Open the {{company}} website.", "Type your phone number and your password.", 'Press "Log in".'] },
      { p: "To see the password you typed, press the eye button in the password box." },
      { p: 'To log out: press your name at the top right. Then press "Log out".' },
      {
        p: "If you do not use the system for a while, it logs you out by itself. This keeps your account safe. Just log in again.",
      },
      {
        warn: "If you type a wrong password too many times (normally 5), your account is locked for a while (normally 1 hour). Then it opens by itself. Your manager can also unlock it.",
      },
      { p: "Forgot your password?" },
      {
        steps: [
          'On the login page, press "Forgot password?".',
          'Type your phone number. Press "Send me a code".',
          "You get a code by SMS. It works for 15 minutes.",
          'Type the code and your new password. Press "Save new password".',
        ],
      },
      { warn: "Never tell your password to anyone. Not even to your manager. Every action is saved with your name." },
    ],
  },
  {
    id: "password",
    part: "general",
    title: "Change my password",
    sub: "Make a new password yourself.",
    blocks: [
      {
        steps: [
          "Press your name at the top right.",
          'Press "Change my password".',
          "Type your password now, then your new password (at least 6 letters or numbers).",
          'Press "Save".',
        ],
      },
      { p: "After this, your other phones and computers are logged out. The one you use now stays logged in." },
    ],
  },
  {
    id: "find-way",
    part: "general",
    title: "Find your way",
    sub: "The menu, search, alerts, and light or dark.",
    blocks: [
      {
        list: [
          'Menu: on the left side. On a phone, the pages you use most are at the bottom. "Menu" there opens a big button for every page. You only see the pages your role may use.',
          'Small menu: press the "Make the menu small or big" button to show icons only. Press it again to show the full menu.',
          "Search: press the search box at the top, or press Ctrl and K together. Type the name of a page or a worker.",
          'Bell: shows your alerts. An alert is a short warning or news, like "low stock". Red means danger, yellow means warning, blue means news.',
          "Sun or moon button: change the screen to light or dark.",
          "Home: the first page. It has a button for each page you can use.",
          "Lists: your search and filters stay when you press Back. Press the page name in the menu to start with a clean list.",
        ],
      },
    ],
  },
  {
    id: "phone-app",
    part: "general",
    title: "Put {{company}} on your phone",
    sub: "Open it like an app, with its own picture and the full screen.",
    blocks: [
      { p: "You do not need an app store. It is the same system, with the same login." },
      { p: "Android phone (Chrome):" },
      {
        steps: [
          "Open {{company}} and log in.",
          'Press "Menu". Go to the end.',
          'Press "Put {{company}} on this phone".',
        ],
      },
      { p: "iPhone (Safari):" },
      {
        steps: ["Open {{company}}.", "Press the Share button (a square with an arrow).", 'Press "Add to Home Screen".'],
      },
      {
        tip: 'You do not see the button on Android? Open the menu of Chrome (3 dots) and press "Add to Home screen" or "Install app".',
      },
      { warn: "It still needs the internet. Only the page Sell also works without it." },
    ],
  },
  {
    id: "lists",
    part: "general",
    title: "Lists and tables",
    sub: "Search, filters, pages and columns.",
    blocks: [
      { p: "Many pages show a list (a table). All lists work the same way:" },
      {
        list: [
          "Search box: type a name or a number. The list changes as you type. It looks in all pages of the list, not only the page you see.",
          'Filter: press "Filter" to show only some rows, for example only one branch or some dates. Press "Clear all filters" to see all again.',
          "Sort: press the name at the top of a column to sort by it. Press again to turn the order around.",
          'Pages: long lists come one page at a time. At the bottom you see, for example, "Showing 1 to 25 of 754". Press the Next arrow or a page number to see more.',
          "Rows: choose how many rows you see on one page.",
          'Columns: press "Columns" to hide or show columns.',
          "Click a row to open it and see all the details.",
        ],
      },
      {
        p: "On a phone, each row is short, so you see more of them. Tap a row to see everything. The small buttons next to the search box are Filter and Sort.",
      },
    ],
  },
  {
    id: "alerts",
    part: "general",
    title: "Alerts: the bell at the top",
    sub: "The system tells you when something needs you.",
    page: { href: "/alerts", label: "Open Alerts" },
    blocks: [
      { p: "The number on the bell shows how many alerts are new. Press the bell to see them." },
      {
        words: [
          ["Red", "Look at it now. For example: expired medicine in stock, or cash that is not right."],
          ["Yellow", "Look at it soon. For example: low stock, or medicine that expires in some weeks."],
          ["Blue", "News. You only have to know it."],
        ],
      },
      { p: 'Press "Open" to go to the page where you can repair it.' },
      { p: "You see only alerts of your own work and your own branch." },
      { tip: "An alert stays in the list after you read it. So you can find it again later." },
    ],
  },
  {
    id: "problems",
    part: "general",
    title: "When something goes wrong",
    sub: "Messages you may see, and who to ask.",
    blocks: [
      {
        list: [
          '"You are not allowed to open this page": your role cannot use this page. If you need it, ask your manager.',
          '"This part of the system is turned off": the super admin turned this part off. Ask them to turn it on.',
          "A red message after you press a button: read it. It tells you what to fix. Nothing was saved.",
          "The page does not load: check your internet. Then press the reload button of your browser.",
        ],
      },
      { tip: "Still stuck? Ask your manager. Tell them the page and the words of the message." },
    ],
  },

  // ------------------------------------------------------------------ TWO-STEP LOGIN
  {
    id: "two-step",
    part: "role",
    ownerOnly: true,
    title: "Two-step login",
    sub: "The owner, the super admin and every role that sees all branches need a second code to log in.",
    blocks: [
      {
        p: "Your account can do a lot, so it needs a second check. After your password, you type a 6-digit code from an app on your phone.",
      },
      { p: "The first time:" },
      {
        steps: [
          "On your phone, get a free authenticator app (for example Google Authenticator or Microsoft Authenticator).",
          "Log in with your phone number and password.",
          "In the app, add a new account and scan the picture on the screen.",
          'Type the 6-digit code that the app shows. Press "Continue".',
          'You see 10 backup codes. Write them on paper and keep them safe. Each one works only once. Press "I saved them. Continue".',
        ],
      },
      { p: "Every next time: type your password, then the 6-digit code from the app." },
      {
        warn: "Lost your phone? Log in with one of your backup codes. Then ask the super admin to reset your authenticator app on the Workers page.",
      },
    ],
  },
];
