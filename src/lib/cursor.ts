/**
 * Puts the cursor in a box that comes on the screen a moment later. When the person went to another box in that moment,
 * the cursor stays there. Before, a fast person typed the price 60, and it came behind the number: 5 boxes became 560.
 */
export function cursorTo(selector: string) {
  const at = document.activeElement;
  setTimeout(() => {
    const now = document.activeElement;
    if (now === at || now === document.body) document.querySelector<HTMLElement>(selector)?.focus();
  }, 50);
}
