// Types of settings that pages in the browser use too. No database here.
import type { Settings } from "./settings";

export type TaxSettings = Settings["tax"];
export type ReceiptSettings = Settings["receipt"];
export type PaymentSettings = Settings["payments"];
