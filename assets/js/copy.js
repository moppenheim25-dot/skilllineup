// Copy text: the clipboard API first, a hidden text box for browsers that refuse it.
function copyWithTextBox(text, doc) {
  if (!doc?.body) return false;
  const box = doc.createElement("textarea");
  box.value = text;
  box.setAttribute("readonly", "");
  box.style.position = "fixed";
  box.style.opacity = "0";
  doc.body.append(box);
  try {
    box.select();
    return doc.execCommand("copy") === true;
  } catch {
    return false;
  } finally {
    box.remove();
  }
}

export async function copyText(text, { clipboard, doc } = {}) {
  if (clipboard?.writeText) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Permission refused: try the older way below.
    }
  }
  return copyWithTextBox(text, doc);
}
