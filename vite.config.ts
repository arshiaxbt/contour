import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    "process.env": {},
    global: "globalThis",
  },
  resolve: {
    dedupe: [
      "@solana/web3.js",
      "@anchor-lang/core",
      "@solana/spl-token",
      "buffer",
      "react",
      "react-dom",
    ],
  },
  optimizeDeps: {
    include: ["buffer", "bs58", "@solana/web3.js", "@solana/spl-token", "@pm-amm/sdk"],
  },
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
