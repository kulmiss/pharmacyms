// On a slow phone a page shows before its code is there. People (and scanners) type at once, and when the code came,
// React emptied the box: the code of the first customer was lost. This keeps what was typed and types it again.

type Box = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
type Typed = { value: string; enter: boolean; first: string | null };
type Early = { boxes: Map<Box, Typed>; knows: (box: Box) => boolean; stop: () => void };
declare global {
  interface Window {
    typedEarly?: Early;
  }
}

/**
 * Runs in the page before any other code. Only texts and lists: a tick or a press shows by itself that nothing happened.
 *
 * "props" is what React knows about a box. It is there a moment before the box works, so we look at the text in it:
 * when React knows another text than the box shows, the box does not work yet, and React will empty it.
 * This can happen in the middle of a scan (we see an empty box at the next key), and the rest of the scan comes into
 * the empty box. Then the text is the first part and the rest, and the Enter waits for it.
 */
export const typedEarlyScript = `(function(){var m=new Map();
function props(t){var k=Object.keys(t).find(function(k){return k.indexOf("__reactProps")===0});return k&&t[k]}
function knows(t){var p=props(t);return !!p&&(p.value==null||String(p.value)===t.value)}
function text(t){return t instanceof HTMLInputElement?!/^(checkbox|radio|file)$/.test(t.type):t instanceof HTMLTextAreaElement||t instanceof HTMLSelectElement}
function typed(e){var t=e.target,k=m.get(t);if(!text(t))return;
if(k&&k.first!==null)k.value=k.first+t.value;else m.set(t,{value:t.value,enter:false,first:null})}
function key(e){var t=e.target,k=m.get(t);if(!text(t))return;
if(k&&k.first===null&&!t.value&&props(t)&&t.tagName!=="SELECT")k.first=k.value;
if(e.key!=="Enter"||t.tagName!=="INPUT"||!k&&!t.value)return;
if(props(t)&&(t.form||knows(t)&&(!k||k.first===null))){m.delete(t);return}
if(!k)m.set(t,k={value:t.value,enter:true,first:null});k.enter=true;
if(props(t)){e.preventDefault();e.stopPropagation()}}
document.addEventListener("input",typed,true);document.addEventListener("keydown",key,true);
window.typedEarly={boxes:m,knows:knows,stop:function(){document.removeEventListener("input",typed,true);document.removeEventListener("keydown",key,true)}}})()`;

/** The same as a person who types it: React has its own "value" on the box, so we use the one of the browser. */
function type(box: Box, value: string) {
  const kind =
    box instanceof HTMLInputElement
      ? HTMLInputElement
      : box instanceof HTMLSelectElement
        ? HTMLSelectElement
        : HTMLTextAreaElement;
  Object.getOwnPropertyDescriptor(kind.prototype, "value")!.set!.call(box, value);
  box.dispatchEvent(new Event(kind === HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

const marked = (box: Box) => Object.keys(box).some((k) => k.startsWith("__reactProps"));

/** Some pages start in two steps: the menu works, and the boxes are still only a picture. A scan then was lost. */
const pictures = () =>
  [...document.querySelectorAll<Box>("input:not([type=checkbox],[type=radio],[type=file]),select,textarea")].some(
    (box) => !marked(box),
  );
/** After the last box has its mark, it can still be emptied for a moment. */
const MORE_MS = 1000;

/** The menu works now: wait for the boxes of the page (at most 15 seconds), and type the text again. */
export function typeAgain() {
  const early = window.typedEarly;
  if (!early) return;
  delete window.typedEarly;
  const end = Date.now() + 15_000;
  let last = Date.now(); // when a box was still only a picture
  const again = new Set<Box>(); // these got their text one more time
  const look = () => {
    for (const [box, typed] of early.boxes) {
      const { value, enter } = typed;
      if (box.isConnected && !marked(box)) continue;
      if (box.isConnected && value && !(early.knows(box) && (box.value === value || again.has(box)))) {
        // React does not know this text. Before, we waited 1 second for React to empty the box. But it does that only
        // when the page changes: with a slow list that was later, and then nobody typed the text again.
        // First nothing and then the text: for React, the same text again is no change.
        if (!(box instanceof HTMLSelectElement)) type(box, "");
        type(box, value);
        again.add(box);
        early.boxes.delete(box);
        early.boxes.set(box, { value, enter, first: null }); // look again in a moment if React has it now
        // One box at a time. From and To together: the page saw the old From again when To came.
        break;
      }
      early.boxes.delete(box);
      // After React has taken the text.
      if (enter && value && box.isConnected)
        setTimeout(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    }
    if (pictures()) last = Date.now();
    if ((early.boxes.size || Date.now() - last < MORE_MS) && Date.now() < end) setTimeout(look, 30);
    else early.stop();
  };
  look();
}
