// navigator.clipboard.writeText is unavailable on an insecure origin (Crate is served over plain
// http), so on a phone the fallback below is the only path that ever runs. Both paths must be called
// straight from a tap handler: awaiting anything first loses the user-gesture window and iOS refuses
// the write.
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy paths below
  }
  // Two ways of handing execCommand a selection, because no single one works everywhere. Whichever
  // succeeds first wins; both clean up after themselves.
  return copyViaTextarea(text) || copyViaEditableNode(text);
}

// Kept in the viewport at 1px rather than parked off-screen: WebKit will not select a field it
// considers hidden. The text is invisible because it has no colour, not because the box is.
const HIDDEN = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;overflow:hidden;'
  + 'color:transparent;background:transparent;font-size:16px;';

/** The ordinary desktop path. */
function copyViaTextarea(text: string): boolean {
  let el: HTMLTextAreaElement | null = null;
  try {
    el = document.createElement('textarea');
    el.value = text;
    el.style.cssText = HIDDEN;
    document.body.appendChild(el);
    el.select();
    el.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    el?.remove();
  }
}

/**
 * The path iOS Safari actually takes. A textarea holds its text in the `value` property, not as child
 * nodes, so selecting "the contents" of one selects nothing - which is why copying did nothing on a
 * phone. An editable element holding the text as real DOM text can be selected through a Range, which
 * is the only selection WebKit honours here. `user-select` is forced on in case an ancestor rule
 * turned it off, and `white-space: pre` keeps the spaces around the dash.
 */
function copyViaEditableNode(text: string): boolean {
  let el: HTMLDivElement | null = null;
  const selection = window.getSelection();
  try {
    el = document.createElement('div');
    el.textContent = text;
    el.setAttribute('contenteditable', 'true');
    el.style.cssText = HIDDEN + 'white-space:pre;-webkit-user-select:text;user-select:text;';
    document.body.appendChild(el);

    const range = document.createRange();
    range.selectNodeContents(el);
    selection?.removeAllRanges();
    selection?.addRange(range);

    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    // Leaving the range behind would show the page as having an invisible selection
    selection?.removeAllRanges();
    el?.remove();
  }
}
