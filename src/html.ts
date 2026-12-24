/** The text of a note kept as HTML, with its lines, lists and links as Markdown has them. */
export function textOf(html: string): string {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const e of body.querySelectorAll("style, script")) e.remove();
  const texts = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let n; (n = texts.nextNode() as Text | null); ) n.data = n.data.replace(/\s+/g, " ");
  for (const a of body.querySelectorAll<HTMLAnchorElement>('a[href^="http"]')) {
    const said = a.textContent.trim();
    a.replaceWith(said && said !== a.getAttribute("href") ? `[${said}](<${a.href}>)` : a.href);
  }
  for (const li of body.querySelectorAll("li")) li.prepend(li.parentElement!.localName === "ol" ? "1. " : "- ");
  for (const br of body.querySelectorAll("br")) br.replaceWith("\n");
  for (const block of body.querySelectorAll("p, div, li, tr, h1, h2, h3, h4, h5, h6")) block.append("\n");
  // A line right after a list would go on its last item.
  for (const list of body.querySelectorAll("ul, ol")) list.append("\n");
  return body.textContent
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}
