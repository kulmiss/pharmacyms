// The Help guide: products, stock, expiry dates and buying. See content.ts for how it works.
import type { HelpTopic } from "./types";

export const STOCK_TOPICS: HelpTopic[] = [
  {
    id: "stock-now",
    part: "role",
    perm: ["stock.view"],
    title: "See the stock",
    sub: "What is in the shop, what is low and what is gone.",
    page: { href: "/stock", label: "Open Stock" },
    also: ["/stock/moves", "/stock/first"],
    blocks: [
      { p: "The stock is shown in full units. Example: 345 pills = 3 boxes, 4 strips and 5 pills." },
      {
        words: [
          ["Low", "There is the lowest stock or less. The lowest stock is on the page of the product."],
          ["Out of stock", "This branch had it, and now it is gone."],
          ["Below zero", "More was sold than the system knows. Please count this product."],
        ],
      },
      { p: 'Every change of the stock is in "Stock history": who, when, why and how much. Nobody can delete it.' },
    ],
  },
  {
    id: "stock-expiry",
    part: "role",
    perm: ["stock.view"],
    title: "Expiry dates",
    sub: "Find expired products before a customer does.",
    page: { href: "/stock/expiry", label: "Open Expiry dates" },
    blocks: [
      { p: "The lists show what is expired, and what expires in the next 30, 60 and 90 days." },
      { p: "The expiry date is the last good day. 03/2027 on the box means 31 March 2027." },
      { tip: "Look at this page every week. Put products that expire soon in front on the shelf." },
    ],
  },
  {
    id: "stock-receive",
    part: "role",
    perm: ["stock.receive"],
    title: "Receive products",
    sub: "Put a delivery in the stock.",
    page: { href: "/stock/receive", label: "Open Receive products" },
    also: ["/stock/deliveries"],
    blocks: [
      {
        steps: [
          'Open "Receive products".',
          "Scan or search a product. It is added to the list.",
          "Type how many came, the batch number and the expiry date from the box.",
          "Type the buying price, when you see that field.",
          "Did two batches of one product come? Add the product two times, one line for each batch.",
          'Press "Put in stock".',
        ],
      },
      { p: "Is a batch number or an expiry date wrong? Correct it on the page of the product." },
      { tip: 'A new pharmacy can bring in the whole shop at once with "First stock with Excel".' },
    ],
  },
  {
    id: "stock-remove",
    part: "role",
    perm: ["stock.remove"],
    title: "Take out broken, lost or expired products",
    sub: "Always with a reason.",
    page: { href: "/stock/expiry", label: "Open Expiry dates" },
    blocks: [
      {
        steps: [
          'Open "Expiry dates", or the page of the product.',
          'Press "Take out" next to the batch.',
          "Type how many and pick the reason.",
          'Press "Take out" again to save it.',
        ],
      },
      { p: "Your name and the reason are saved in the stock history." },
    ],
  },
  {
    id: "stock-count",
    part: "role",
    perm: ["stock.count"],
    title: "Count the stock",
    sub: "Compare the shelf with the system.",
    page: { href: "/stock/counts", label: "Open Stock count" },
    blocks: [
      {
        steps: [
          'Press "Start a count". Pick one group or one shelf. That is faster than the whole shop.',
          "Type how many you counted and press Enter. Each number is saved at once.",
          'Is a product on the shelf but not in the list? Press "Not in the list".',
          'Press "Send to the manager".',
          "The manager looks at the differences and says yes. Then the stock changes.",
        ],
      },
      {
        p: "You can sell while you count. The system saves the time of each number, so sales after that are no problem.",
      },
      { p: "A line that nobody counted stays the same. Type 0 when a product is not there." },
    ],
  },
  {
    id: "stock-transfer",
    part: "role",
    perm: ["stock.transfer"],
    title: "Send products to another branch",
    sub: "Sent, on the way, received.",
    page: { href: "/stock/transfers", label: "Open Between branches" },
    blocks: [
      {
        steps: [
          'Press "Send products" and pick the branch.',
          "Scan or search the products and type how many of each batch.",
          'Press "Send". The products leave your stock now and are on the way.',
          'The other branch opens the transfer, counts and presses "Receive".',
        ],
      },
      { p: 'Did less come? Press "Other number", type what came and write what happened.' },
      { p: "Not sent after all? The branch that sent it can stop the transfer. The products go back in its stock." },
    ],
  },
  {
    id: "stock-buy",
    part: "role",
    perm: ["buying.view", "stock.receive"],
    title: "What to buy",
    sub: "Products that are low or almost gone.",
    page: { href: "/stock/buy", label: "Open What to buy" },
    blocks: [
      { p: "The system looks at the sales of the last 30 days. It shows a product when it is low, or gone in 7 days." },
      { p: "The number is enough for about 30 days. Products that are on the way are counted too." },
      { tip: "It is only an idea. You decide what to buy." },
    ],
  },
  {
    id: "buying-look",
    part: "role",
    perm: ["buying.view"],
    title: "Look at orders and suppliers",
    sub: "What is on the way, and the phone of a supplier.",
    page: { href: "/buying/orders", label: "Open Orders" },
    also: ["/buying/suppliers", "/stock/deliveries"],
    blocks: [
      {
        list: [
          "Orders: an open order is still on the way. Open it to see what must come.",
          'Did it come? A worker who may receive products opens the order and presses "Receive". The list is filled in.',
          "Deliveries: what came already, on which day, and from whom.",
          "Suppliers: here you find the phone, the address, and the orders of each supplier.",
        ],
      },
    ],
  },
  {
    id: "buying-orders",
    part: "role",
    perm: ["buying.manage"],
    title: "Order from a supplier",
    sub: "Make an order, print it, and receive all or a part.",
    page: { href: "/buying/orders", label: "Open Orders" },
    blocks: [
      {
        steps: [
          'Open "What to buy" and put a tick on the products. Press "Make an order".',
          "Or open Orders, press New order and scan the products.",
          "Pick the supplier and check the numbers. Press Save order.",
          'Press "PDF for the supplier" to print or send the order. The system does not send it by itself.',
          'When the products come, open the order and press "Receive".',
        ],
      },
      { p: "Did only a part come? Receive that part. The order stays open, and the rest is still on the way." },
      { p: 'Does the rest not come any more? Press "The rest does not come".' },
    ],
  },
  {
    id: "buying-prices",
    part: "role",
    perm: ["buying.manage"],
    title: "Check buying prices",
    sub: "Stock workers do not see buying prices. A manager checks them.",
    page: { href: "/stock/deliveries", label: "Open Deliveries" },
    blocks: [
      {
        steps: [
          "Open the delivery. A yellow line says that the prices must be checked.",
          'Press "Correct" and type the prices from the paper bill.',
          'Press "Save". The stock value and the bill are right now.',
        ],
      },
      { p: "Sales from before the change keep the old buying price." },
      { p: 'On the page of a product, "Buying prices" shows every price you paid, and if it went up.' },
    ],
  },
  {
    id: "buying-return",
    part: "role",
    perm: ["buying.manage"],
    title: "Give products back to a supplier",
    sub: "Broken, expired or wrong products.",
    page: { href: "/buying/suppliers", label: "Open Suppliers" },
    also: ["/buying/returns"],
    blocks: [
      {
        steps: [
          'Open the delivery and press "Give back". Or open the supplier, Given back, and press "Give products back".',
          "Type how many of each batch go back and pick the reason.",
          "Check what the supplier gives you back in money.",
          'Press "Give back".',
        ],
      },
      { p: "The products leave your stock, and the money goes off the bills of this supplier." },
    ],
  },
  {
    id: "buying-pay",
    part: "role",
    perm: ["buying.pay"],
    title: "Bills and payments to suppliers",
    sub: "What you owe, and the last day to pay.",
    page: { href: "/buying/bills", label: "Open Bills to pay" },
    blocks: [
      { p: "A bill comes by itself when products come from a supplier. The bill to pay first is on top." },
      {
        steps: [
          'Press "Pay" next to a bill.',
          "Type how much and how you paid. For mobile money and bank, type the payment number.",
          'Press "Save payment".',
        ],
      },
      { p: "You can pay a part. On the page of the supplier you can pay more bills at once." },
      { p: 'Typed wrong? Open the supplier, Payments, and press "Take back". The line stays in the list.' },
      { tip: 'Bills from before this system: open the supplier and press "Add an old bill".' },
    ],
  },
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
    id: "price-changes",
    part: "role",
    perm: ["products.view"],
    title: "See who changed a price",
    sub: "The old price, the new price, the day and the name.",
    page: { href: "/products/prices", label: "Open Price changes" },
    blocks: [
      { p: "The system writes down every new price. Nobody can change or delete this list." },
      {
        steps: [
          'Open "Price changes" in the menu.',
          "Pick the days, if you look for one time only.",
          "One product only: open the product, and look at its history of prices.",
        ],
      },
      { tip: "Is a price wrong? Open the product and type the right price. Old sales keep their old price." },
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
