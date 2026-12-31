// Jobs page: each job's entries sit in a closed <details>; open the one the address points at.

export function detailsFor(doc, hash) {
  let id;
  try {
    id = decodeURIComponent(String(hash).slice(1));
  } catch {
    return null; // a badly formed address
  }
  const target = id ? doc.getElementById(id) : null;
  if (!target) return null;
  return target.closest("details") ?? target.querySelector(":scope > details");
}

function open(hash) {
  const box = detailsFor(document, hash);
  if (box) box.open = true;
}

export function initJobs() {
  if (document.body.dataset.page !== "jobs") return;
  window.addEventListener("hashchange", () => open(location.hash));
  // Pressing the same job link again does not change the hash, so listen for the press too.
  document.addEventListener("click", (event) => {
    const link = event.target.closest?.('a[href^="#"]');
    if (link) open(link.getAttribute("href"));
  });
  open(location.hash);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
