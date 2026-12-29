// Easy words for the Activity Log. The log saves short codes (like "settings.update"), and people see these words.

const ACTION: Record<string, string> = {
  "alert.test": "Test alert sent",
  "branch.create": "Branch added",
  "branch.turn_off": "Branch turned off",
  "branch.turn_on": "Branch turned on",
  "branch.update": "Branch changed",
  "feature.off": "Part turned off",
  "feature.on": "Part turned on",
  login: "Logged in",
  "login.locked": "Login locked",
  "login.wrong_password": "Wrong password",
  "login.wrong_code": "Wrong login code",
  logout: "Logged out",
  "message.test": "Test message sent",
  "password.change": "Password changed",
  "password.reset": "New password set",
  "password.reset_code": "Password code sent",
  "password.reset_code_failed": "Password code not sent",
  "product.create": "Product added",
  "product.export": "Products downloaded",
  "product.import": "Products from Excel",
  "product.turn_off": "Product turned off",
  "product.turn_on": "Product turned on",
  "product.update": "Product changed",
  "product.place": "Shelf or lowest stock changed",
  "delivery.create": "Products received",
  "stock.remove": "Taken out of the stock",
  "stock.batch": "Batch corrected",
  "count.create": "Stock count started",
  "count.send": "Stock count sent to the manager",
  "count.yes": "Stock count accepted",
  "count.again": "Must be counted again",
  "count.stop": "Stock count stopped",
  "transfer.send": "Sent to a branch",
  "transfer.receive": "Received from a branch",
  "transfer.receive_less": "Received less than was sent",
  "transfer.cancel": "Transfer stopped",
  "supplier.create": "Supplier added",
  "supplier.update": "Supplier changed",
  "supplier.on": "Supplier turned on",
  "supplier.off": "Supplier turned off",
  "supplier.pay": "Supplier paid",
  "supplier.pay_remove": "Payment to a supplier taken back",
  "supplier.return": "Given back to a supplier",
  "order.create": "Order made",
  "order.update": "Order changed",
  "order.stop": "Order stopped",
  "bill.old": "Old bill added",
  "bill.correct": "Bill corrected",
  "register.create": "New computer at the counter",
  "register.update": "Computer at the counter changed",
  "register.on": "Computer turned on",
  "register.off": "Computer turned off",
  "shift.open": "Shift opened",
  "shift.close": "Shift closed",
  "sale.expired": "Expired product sold",
  "sale.discount": "Big discount",
  "sale.problem": "Sale with a problem",
  "sale.seen": "Problem of a sale looked at",
  "pin.set": "New PIN",
  "sales.file": "Sales file added",
  "pin.wrong": "Wrong PIN",
  "report.download": "Report downloaded",
  "role.create": "Role added",
  "role.delete": "Role removed",
  "role.update": "Role changed",
  "settings.update": "Settings changed",
  "system.backup": "Backup file made",
  "system.backup_open": "Backup file downloaded",
  "system.backup_delete": "Backup file deleted",
  "system.update": "Update started",
  "user.email": "Email address or email choices changed",
  "user.2fa_reset": "Authenticator app reset",
  "user.create": "Worker added",
  "user.logout_all": "Logged out of all devices",
  "user.logout_device": "Logged out of one device",
  "user.set_password": "New password set",
  "user.turn_off": "Worker turned off",
  "user.turn_on": "Worker turned on",
  "user.unlock": "Account unlocked",
  "user.update": "Worker changed",
};

/** "settings.update" -> "Settings changed". A new code that is not in the list is still easy to read: "Sale: held". */
export function actionName(code: string): string {
  if (ACTION[code]) return ACTION[code];
  const [a, ...rest] = code.replace(/_/g, " ").split(".");
  const first = a.charAt(0).toUpperCase() + a.slice(1);
  return rest.length ? `${first}: ${rest.join(" ")}` : first;
}

/** "calendar" -> "How dates look". */
export const settingName = (key: string) => SETTING[key] ?? key;

const SETTING: Record<string, string> = {
  branding: "Name and look",
  pharmacy: "Country and money",
  receipt: "Receipt",
  payments: "Mobile money and banks",
  scanner: "Barcode scanner",
  blockExpired: "Block expired medicine",
  expiryDays: "Days to warn before expiry",
  returnDays: "Days to bring medicine back",
  offlineDays: "Days to sell without internet",
  bigDiscount: "Big discount alert",
  messageTexts: "Message texts",
  dailySummary: "Daily summary on Telegram",
  backupOnTelegram: "Backup messages on Telegram",
  telegram: "Telegram bot",
  twilio: "SMS account",
  email: "Email account",
  accountantEmail: "Email of the accountant",
  watchOnTelegram: "Watchdog alerts on Telegram",
  idleLogoutMinutes: "Auto logout",
  loginLimits: "Login safety",
  calendar: "How dates look",
  smsCost: "Price of an SMS",
  tax: "Tax",
  website: "Website",
};

/** Old lines in the log have the code name of the setting. Show the easy name for them too. Days like 2026-12-24 too. */
export function activityText(summary: string, dayText: (day: string) => string = (d) => d): string {
  return summary
    .replace(/^Changed setting: (\w+)$/, (_, key: string) => `Changed setting: ${settingName(key)}`)
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => dayText(d));
}
