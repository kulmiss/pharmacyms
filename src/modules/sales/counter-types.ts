// The products as the selling page keeps them. No database here.
export type CounterUnit = { name: string; size: number; price: number; sell: boolean; barcode: string | null };
export type CounterBatch = { id: string; no: string; expiry: string | null; qty: number };
export type CounterProduct = {
  id: string;
  /** With the strength: "Painex 500 mg". */
  name: string;
  generic: string;
  brand: string;
  form: string;
  group: string;
  shelf: string;
  /** Needs a doctor's paper. */
  paper: boolean;
  /** null = the normal tax. */
  tax: number | null;
  units: CounterUnit[];
  /** All names in small letters, for the search. */
  text: string;
  batches: CounterBatch[];
};
