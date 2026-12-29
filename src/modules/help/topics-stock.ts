// The Help guide: products, stock, expiry dates and buying. See content.ts for how it works.
import type { HelpTopic } from "./types";

export const STOCK_TOPICS: HelpTopic[] = [
  {
    id: "products-find",
    part: "role",
    perm: ["products.view"],
    title: "Find a product",
    sub: "Search by name, medicine name or barcode.",
    page: { href: "/products", label: "Open Products" },
    blocks: [
      { p: "Type a part of the name, the general medicine name or the barcode. Small typing mistakes are no problem." },
      { list: ["Press a product to see its units, prices, shelf place and the price history."] },
    ],
  },
  {
    id: "products-add",
    part: "role",
    perm: ["products.manage"],
    title: "Add and change products",
    sub: "Box, strip and pill, prices, shelf place and photo.",
    page: { href: "/products", label: "Open Products" },
    blocks: [
      {
        steps: [
          'Open "Products" and press "Add product".',
          "Type the name. For a medicine, also type the general medicine name, like Paracetamol.",
          "Type the units from big to small. Example: 1 box has 10 strips, 1 strip has 10 pills.",
          "Type the price of each unit. Each unit has its own price.",
          'Take away the tick at "Customers can buy one ..." for a unit that you do not sell alone.',
          'Press "Save".',
        ],
      },
      {
        words: [
          ["Smallest unit", "The system counts the stock in this unit. After the first delivery it cannot change."],
          ["Lowest stock", "You get a warning when there is this much or less."],
          [
            "Doctor's paper",
            "The counter reminds the worker to ask for the paper. The system does not save the paper.",
          ],
          ["No price", "Nobody can sell a product that has no price yet."],
        ],
      },
      { tip: "Only people with the right to change prices can type a price. The owner can change this in Roles." },
      { p: "You do not sell a product any more? Turn it off. It is never deleted, because old sales need it." },
    ],
  },
  {
    id: "products-excel",
    part: "role",
    perm: ["products.manage"],
    title: "Many products with Excel",
    sub: "Add a full list, or change many prices at once.",
    page: { href: "/products/import", label: "Open Excel" },
    blocks: [
      {
        steps: [
          'Open "Products" and press "Excel".',
          'New products: press "Empty form". Change prices: press "My products".',
          "Fill in the file in Excel. One line is one product. Save the file.",
          'Press "Pick the Excel file". You see what is new, what changes and all mistakes.',
          'Correct the mistakes in Excel and pick the file again. Then press "Save".',
        ],
      },
      { tip: "Empty cells change nothing. So you can bring back only the name and the new price." },
      { warn: "Nothing is saved before you press Save." },
    ],
  },
];
