// navigator.clipboard.writeText silently throws (or is simply undefined) in several real
// environments - an insecure origin, a permissions policy that blocks it (e.g. an iframe preview
// without "clipboard-write" allowed, as Codespaces' forwarded-port preview panel does), or a
// browser without focus. Rather than fail with no feedback, this tries the modern API first and
// falls back to the old execCommand trick, so copying still works somewhere it otherwise wouldn't.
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
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
