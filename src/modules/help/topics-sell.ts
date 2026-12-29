// The Help guide: selling, payments, shifts and receipts. See content.ts for how it works.
import type { HelpTopic } from "./types";

export const SELL_TOPICS: HelpTopic[] = [
  {
    id: "sell",
    part: "role",
    perm: ["sales.sell"],
    title: "Sell",
    sub: "From the first letter to the receipt.",
    page: { href: "/sell", label: "Open Sell" },
    blocks: [
      {
        steps: [
          "Type a part of the name, or the general medicine name. Small typing mistakes are fine. Or scan the barcode.",
          "Press the unit: box, strip or pill. With the keyboard: the arrows pick, Enter adds.",
          "Change the number with + and -, or type it.",
          'Press "Pay". Type what the customer gives, and the system shows how much to give back.',
          'Press "Finish the sale". Print the receipt if the customer wants one.',
        ],
      },
      {
        words: [
          ["Red warning", "The product is expired. Look at the box. If you still sell it, your name is saved."],
          ["Orange paper", "This product needs a doctor's paper. Look at the paper before you sell."],
          ["Out of stock", "You see the same medicine from other makers. The pharmacist decides if it is right."],
        ],
      },
      { tip: "Fast keys: F2 number, F4 hold, F8 discount, F9 pay." },
    ],
  },
  {
    id: "sell-pay",
    part: "role",
    perm: ["sales.sell"],
    title: "Mobile money, bank, and two ways together",
    sub: "Customers can pay in parts.",
    page: { href: "/sell", label: "Open Sell" },
    blocks: [
      {
        steps: [
          'Press "Pay", then the name of the mobile money or the bank.',
          "Type the payment number from the message.",
          "Does the customer pay only a part of it this way? Change the money. The rest is cash.",
        ],
      },
      { p: "The system does not ask the mobile money service. Look at the message yourself before you finish." },
      { p: "Customers cannot pay later." },
    ],
  },
  {
    id: "sell-discount",
    part: "role",
    perm: ["sales.sell"],
    title: "Discounts",
    sub: "Your limit, and how a manager says yes.",
    page: { href: "/sell", label: "Open Sell" },
    blocks: [
      { p: 'Press "Discount" and type percent or money. Each role has a limit.' },
      { p: "For more, the manager picks the own name and types the own PIN. You stay logged in." },
      { p: "The yes is only for this sale. When you change the sale, the manager must say yes again." },
    ],
  },
  {
    id: "my-pin",
    part: "role",
    perm: ["approvals.give", "sales.sell"],
    title: "Your PIN for the counter",
    sub: "Open Sell without internet. Managers also say yes to big discounts.",
    blocks: [
      {
        steps: [
          "Press your name at the top right.",
          'Press "My PIN".',
          "Type your password and a new PIN with 4 to 8 numbers.",
        ],
      },
      { tip: "Nobody else should see you type it. After 5 wrong tries the PIN rests for some time." },
    ],
  },
  {
    id: "sell-hold",
    part: "role",
    perm: ["sales.sell"],
    title: "Hold a sale",
    sub: "The customer comes back in five minutes.",
    page: { href: "/sell", label: "Open Sell" },
    blocks: [
      { p: 'Press "Hold". The next customer can pay. Later, press "On hold" and open the sale again.' },
      { p: "Held sales stay on this computer. The products stay in stock until the sale is paid." },
    ],
  },
  {
    id: "sell-offline",
    part: "role",
    perm: ["sales.sell"],
    title: "Sell without internet",
    sub: "What works, and what you must do.",
    page: { href: "/sell", label: "Open Sell" },
    blocks: [
      { p: "The internet stops? Just go on. Searching, selling, printing and your shift work." },
      { p: "You see how many sales wait on this computer. They are sent by themselves when the internet is back." },
      {
        steps: [
          'Set your PIN one time: press your name on top, then "My PIN".',
          "Did you close the browser, or restart the computer? Open the same address as always.",
          "Pick your name and type your PIN. Now you can sell.",
        ],
      },
      {
        words: [
          ["Not without internet", "Buying, stock, reports, settings, and the first login on a computer."],
          ["Too many days", "After some days without internet, selling stops. The owner sets the number in Settings."],
          [
            "Save them in a file",
            'The internet stays away, or the computer has a problem? Save the waiting sales on a USB stick. A manager adds the file on another computer: Sales, "Add a sales file". The file is locked: only your system can read it.',
          ],
        ],
      },
      { tip: "Never empty the browser data, and do not use a private window. The waiting sales are there." },
    ],
  },
  {
    id: "shift",
    part: "role",
    perm: ["shifts.do"],
    title: "Your shift and the cash box",
    sub: "Open it, close it, count the money.",
    page: { href: "/shifts", label: "Open Shifts" },
    blocks: [
      {
        steps: [
          "Before the first sale: count the money in the cash box and open your shift.",
          'At the end: press "Close the shift" on the selling page.',
          "Count all the money in the cash box and type it.",
          "Now you see if the money is right.",
        ],
      },
      { p: "Only cash is counted. Mobile money and bank are not in the cash box." },
    ],
  },
  {
    id: "sales-list",
    part: "role",
    perm: ["sales.sell", "sales.view"],
    title: "Find an old sale and print it again",
    sub: "By receipt number, product, worker or payment number.",
    page: { href: "/sales", label: "Open Sales" },
    blocks: [
      { p: 'Press a sale to see everything. "Print again" makes a receipt with the words "Printed again".' },
      { p: "A sale is never deleted." },
      {
        words: [
          [
            "Please check",
            "Something was not normal, like more sold than there was in stock. A manager reads it and presses the button.",
          ],
          ["No internet", "This sale was made without internet and arrived later."],
        ],
      },
    ],
  },
  {
    id: "take-back",
    part: "role",
    perm: ["returns.do"],
    feature: "returns",
    title: "Take medicine back from a customer",
    sub: "Find the receipt, write why, give the money back.",
    page: { href: "/sales", label: "Open Sales" },
    also: ["/returns"],
    blocks: [
      {
        steps: [
          "Find the sale with the receipt number, and open it.",
          'Press "Take back". Type how many came back, and why.',
          "The system counts the money: the same way as the customer paid.",
          "A manager says yes with the PIN.",
          "Put the product aside. It is not on sale again.",
          'On the page Returns, press "Sell again" or "Throw away". The pharmacist decides this.',
        ],
      },
      { p: "The owner sets in Settings how many days a customer can bring medicine back." },
    ],
  },
  {
    id: "returns-list",
    part: "role",
    perm: ["returns.do", "sales.view"],
    feature: "returns",
    title: "See what customers brought back",
    sub: "All returns, the money given back, and what waits.",
    page: { href: "/returns", label: "Open Returns" },
    blocks: [
      {
        words: [
          ["Waits", "A pharmacist must still decide: sell it again, or throw it away."],
          ["On sale again", "It is good. The number is in the stock again."],
          ["Thrown away", "It is not in the stock. The buying price of it is a loss."],
        ],
      },
      { p: "Open a return to see the sale, the reason, the worker, and who said yes." },
    ],
  },
  {
    id: "cancel-sale",
    part: "role",
    perm: ["sales.sell", "sales.cancel"],
    title: "Cancel a sale that was a mistake",
    sub: "The products did not leave the pharmacy.",
    page: { href: "/sales", label: "Open Sales" },
    blocks: [
      {
        steps: [
          'Open the sale and press "Cancel the sale".',
          "Write why. A manager says yes with the PIN.",
          "The products go back in the stock. Give the money back if the customer paid.",
        ],
      },
      { p: "A cancelled sale stays in the list, with the reason and the name. Nobody can delete it." },
      { p: 'After the shift is closed you cannot cancel. Then use "Take back".' },
    ],
  },
  {
    id: "money-out",
    part: "role",
    perm: ["moneyout.add"],
    feature: "money_out",
    title: "Money out: small costs",
    sub: "Tea, transport, cash that goes to the bank.",
    page: { href: "/money-out", label: "Open Money out" },
    blocks: [
      { p: "Write down each time that money goes out: how much, what for, and from which cash box." },
      { p: "Then the cash box is right when the shift is closed." },
      { tip: "Typed it wrong? Take the line back and write a new one." },
    ],
  },
  {
    id: "shifts-all",
    part: "role",
    perm: ["shifts.view"],
    title: "Check the shifts of all workers",
    sub: "Who had too little or too much money.",
    page: { href: "/shifts", label: "Open Shifts" },
    blocks: [
      { p: 'Pick "With a difference" to see only the shifts where the cash was not right.' },
      { p: 'A cashier forgot to close the shift? Open it here and press "Close this shift".' },
    ],
  },
  {
    id: "computers",
    part: "role",
    perm: ["settings.manage"],
    title: "Computers at the counter",
    sub: "Each one has its own letter.",
    page: { href: "/computers", label: "Open Computers" },
    blocks: [
      { p: "The first time you open Sell on a computer, it asks for the branch and gives the computer a letter." },
      { p: "Receipts start with that letter: A-000001. So two computers never use the same number." },
      { p: "A computer is lost or stolen? Turn it off here. Then nobody can sell with it." },
      { tip: "Use Chrome on Windows. Do not empty the browser data: it holds sales that wait for the internet." },
    ],
  },
];
