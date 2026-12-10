/**
 * Browser translators (Chrome / Safari "Translate this page", Yandex) and some
 * in-app browsers rewrite the page's text behind React's back. When React
 * later updates that part of the screen, it crashes with
 * "Failed to execute 'insertBefore' / 'removeChild' on 'Node'" (Safari:
 * "The object can not be found here."). This showed up on Learn and Add.
 *
 * index.html now asks translators not to touch the page (translate="no").
 * This guard is the safety net for anything that still does: instead of
 * crashing the whole screen, React's update of that one spot is skipped.
 * Deve's own code never moves React's nodes by hand, so nothing real is hidden.
 * Workaround from https://github.com/facebook/react/issues/11538
 */
export function installDomGuard(): void {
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
