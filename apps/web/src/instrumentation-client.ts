/**
 * Next calls this as a navigation begins, and tells nobody else. Until its page
 * shows, stepping through the history would cancel it (use-back-closes.ts).
 */
export function onRouterTransitionStart(url: string) {
  document.documentElement.dataset.navigatingTo = new URL(
    url,
    window.location.href
  ).pathname;
}
