/**
 * Puts the cursor in a box that comes on the screen a moment later. When the person went to another box in that moment,
 * the cursor stays there. Before, a fast person typed the price 60, and it came behind the number: 5 boxes became 560.
 */
export function cursorTo(selector: string) {
  const at = document.activeElement;
  setTimeout(() => {
    const now = document.activeElement;
    // The next product is typed or scanned already: half of its barcode would go in the other box.
    if (now instanceof HTMLInputElement && now.getAttribute("role") === "combobox" && now.value) return;
    if (now === at || now === document.body) document.querySelector<HTMLElement>(selector)?.focus();
  }, 50);
}

/**
 * For onFocus: marks what is in the box, so the next key replaces it. Safari (iPad, iPhone, Mac) takes the mark away
 * when the finger or the mouse goes up. Before, a tap on "1" and then "5" made 15 boxes there.
 */
export function markAll(e: { target: HTMLInputElement }) {
  const box = e.target;
  box.select();
  const keep = (up: Event) => up.preventDefault();
  box.addEventListener("mouseup", keep, { once: true });
  // Later clicks are normal again: they put the cursor where the person wants it.
  setTimeout(() => box.removeEventListener("mouseup", keep), 500);
}
