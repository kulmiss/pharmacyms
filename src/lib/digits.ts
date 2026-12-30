// Phones and tablets in Arabic, Persian, Urdu, Hindi, Bengali and other languages type their own numbers: ٥٠, ۵۰, ५०.
// The system counts with 0 to 9.
/** Where the 0 of each kind of numbers is. The 1 to 9 come right after it. */
const ZEROS = [
  0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xe50, 0xed0, 0xf20, 0x1040,
  0x17e0, 0x1810, 0xff10,
];

/** "٥٠" becomes "50", and "١٢٫٥" becomes "12.5". Other letters stay. */
export function latinDigits(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  return text
    .replace(/\p{Nd}/gu, (c) => {
      const n = c.codePointAt(0)!;
      const zero = ZEROS.find((z) => n >= z && n <= z + 9);
      return zero === undefined ? c : String(n - zero);
    })
    .replace(/٫/g, ".") // the Arabic dot
    .replace(/٬/g, ","); // the Arabic comma for thousands
}
