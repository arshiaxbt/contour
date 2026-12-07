import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  base: "./",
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
    cssCodeSplit: true,
    modulePreload: {
      polyfill: false,
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("lightweight-charts") || id.includes("fancy-canvas")) {
            return "vendor-charts";
          }
          if (
            id.includes("/cmdk/") ||
            id.includes("@radix-ui") ||
            id.includes("/sonner/") ||
            id.includes("lucide-react")
          ) {
            return "vendor-ui";
          }
          if (
            id.includes("@solana/wallet-adapter") ||
            id.includes("@solana/wallet-standard") ||
            id.includes("@wallet-standard") ||
            id.includes("@solana-mobile") ||
            id.includes("/qrcode/")
          ) {
            return "vendor-wallet";
          }
          if (
            id.includes("@pm-amm/sdk") ||
            id.includes("@anchor-lang") ||
            id.includes("/pako/") ||
            id.includes("/node_modules/buffer-layout/")
          ) {
            return "vendor-pmamm";
          }
          if (
            id.includes("@solana/web3.js") ||
            id.includes("@solana/spl-token") ||
            id.includes("@solana/buffer-layout") ||
            id.includes("@noble/") ||
            id.includes("/bn.js/") ||
            id.includes("/borsh/") ||
            id.includes("/bs58/") ||
            id.includes("/base-x/") ||
            id.includes("/rpc-websockets/") ||
            id.includes("/superstruct/") ||
            id.includes("/jayson/") ||
            id.includes("/uuid/") ||
            id.includes("/eventemitter3/")
          ) {
            return "vendor-solana";
          }
          if (
            id.includes("/react-dom/") ||
            id.includes("/react/") ||
            id.includes("/scheduler/")
          ) {
            return "vendor-react";
          }
          return undefined;
        },
      },
    },
  },
});
