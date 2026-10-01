// navigator.clipboard.writeText silently throws (or is simply undefined) in several real
// environments - an insecure origin (Crate is served over plain http), a permissions policy that
// blocks it, or a browser without focus. Rather than fail with no feedback, this tries the modern
// API first and falls back to the old execCommand trick, so copying still works somewhere it
// otherwise wouldn't.
//
// Must be called straight from a tap handler: both paths need the user-gesture window, so awaiting
// anything before calling this loses the gesture on iOS and the copy is refused.
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    // iOS Safari refuses to select a field it considers off-screen or hidden, so this is a real
    // 1px element in the viewport rather than the usual left:-9999px - invisible, untappable, and
    // too small to shift the page. 16px type is what stops iOS zooming if it ever did show.
    textarea.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;pointer-events:none;font-size:16px;';
    document.body.appendChild(textarea);

    // iOS ignores textarea.select() unless the field is editable and selected through a Range,
    // so the selection is made both ways: the Range for iOS, setSelectionRange for everyone else.
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
    if (isIOS) {
      textarea.contentEditable = 'true';
      const range = document.createRange();
      range.selectNodeContents(textarea);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    } else {
      textarea.select();
    }
    textarea.setSelectionRange(0, text.length);

    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
