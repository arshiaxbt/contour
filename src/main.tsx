// Polyfill Buffer BEFORE any Solana / Anchor / pm-AMM chunk evaluates
import "./polyfills";

try {
  const pending = sessionStorage.getItem("__contour_spa_redirect");
  if (pending) {
    sessionStorage.removeItem("__contour_spa_redirect");
    const base = window.location.pathname.replace(/\/index\.html$/, "/").replace(/\/+$/, "");
    const nextUrl = `${base}${pending.startsWith("/") ? pending : `/${pending}`}`;
    const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextUrl && nextUrl !== currentUrl) {
      window.history.replaceState(null, "", nextUrl);
    }
  }
} catch {
  // ignore restricted storage contexts
}

void import("./mount");
