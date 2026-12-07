// Polyfill Buffer BEFORE any Solana / Anchor / pm-AMM module is statically imported
import "./polyfills";

void import("./mount");
