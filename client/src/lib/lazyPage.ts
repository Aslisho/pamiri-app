import { lazy, type ComponentType } from "react";
import { recoverFromStaleVersion } from "./monitor";

/**
 * React.lazy() for a page, made safe for new releases.
 *
 * After a deploy, a tab (or a home-screen app) that was already open still
 * runs the old version and asks for old page files, like
 * /assets/profile-DAxm5yzy.js, that no longer exist. Plain lazy() then
 * crashes the screen. Here, a page that fails to load makes the app load the
 * new version instead, while "Загрузка…" stays on screen, so the user never
 * sees an error. If reloading does not help, the error goes to the error
 * screen and is reported, as before.
 */
export function lazyPage<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      // Typed as "maybe empty" on purpose: Vite can resolve a failed page
      // import with `undefined`, and React would crash reading `.default`
      const mod: { default?: T } | undefined = await load();
      if (mod?.default) return { default: mod.default };
      throw new Error("Failed to fetch dynamically imported module (empty module)");
    } catch (err) {
      if (recoverFromStaleVersion()) {
        // The page is reloading: wait for it, keep showing "Загрузка…"
        return new Promise<never>(() => {});
      }
      throw err;
    }
  });
}
