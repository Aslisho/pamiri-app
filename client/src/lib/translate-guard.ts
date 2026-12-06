/**
 * Stops the app from crashing when the browser translates the page.
 *
 * Chrome's "Translate this page" (and similar tools) swap the page's text
 * nodes for their own. React still holds the old nodes, so its next update
 * fails with "Failed to execute 'insertBefore' on 'Node'" or "...'removeChild'
 * on 'Node'", and the user sees the error screen.
 *
 * This is the widely used workaround from the React issue tracker
 * (facebook/react#11538): when React asks to remove or insert next to a node
 * that is no longer where it expects, skip that one step instead of throwing.
 * The translated text may then stay a little out of date, but the app works.
 */
export function guardAgainstPageTranslation(): void {
  if (typeof Node !== "function" || !Node.prototype) return;

  const originalRemoveChild = Node.prototype.removeChild;
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) return child;
    return originalRemoveChild.call(this, child) as T;
  };

  const originalInsertBefore = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function <T extends Node>(this: Node, newNode: T, referenceNode: Node | null): T {
    if (referenceNode && referenceNode.parentNode !== this) return newNode;
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  };
}

/** The page's language, so browsers know the app is not in English */
export function setPageLanguage(uiLang: string): void {
  const map: Record<string, string> = { ru: "ru", tj: "tg", sgh: "sgh" };
  document.documentElement.lang = map[uiLang] ?? "ru";
}
