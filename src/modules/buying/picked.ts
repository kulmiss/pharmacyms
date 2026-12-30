// The products that were picked in "What to buy", for the new order. They were in the address of the page before: with
// more than 600 products the address was too long, and only an empty page with "431" came.
const KEY = "picked-to-buy";

export const keepPicked = (ids: Iterable<string>) => sessionStorage.setItem(KEY, JSON.stringify([...ids]));

export function readPicked(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}
