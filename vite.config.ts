import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const isVercel = process.env.VERCEL === "1";

function resolvePublicSiteOrigin(): string {
  const explicit = (process.env.VITE_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (explicit.startsWith("https://") || explicit.startsWith("http://")) {
    return explicit;
  }
  const prodHost = (process.env.VERCEL_PROJECT_PRODUCTION_URL || "").trim().replace(/\/+$/, "");
  if (prodHost) {
    return prodHost.startsWith("http") ? prodHost : `https://${prodHost}`;
  }
  const deployHost = (process.env.VERCEL_URL || "").trim().replace(/\/+$/, "");
  if (deployHost) {
    return deployHost.startsWith("http") ? deployHost : `https://${deployHost}`;
  }
  return "";
}

function vercelAbsoluteSocialMetaPlugin(): Plugin {
  return {
    name: "contour-vercel-social-meta",
    transformIndexHtml(html) {
      const origin = resolvePublicSiteOrigin();
      if (!origin) return html;
      const absOgImage = `${origin}/og-card.png`;
      let next = html
        .replace(/content="\.\/og-card\.png"/g, `content="${absOgImage}"`)
        .replace(/href="\.\/favicon\.svg"/g, `href="/favicon.svg"`)
        .replace(/href="\.\/apple-touch-icon\.png"/g, `href="/apple-touch-icon.png"`)
        .replace(/href="\.\/manifest\.webmanifest"/g, `href="/manifest.webmanifest"`);
      if (!next.includes('property="og:url"')) {
        next = next.replace(
          '<meta property="og:type" content="website" />',
          `<link rel="canonical" href="${origin}/" />\n    <meta property="og:url" content="${origin}/" />\n    <meta property="og:type" content="website" />`,
        );
      }
      return next;
    },
  };
}

export default defineConfig({
  base: isVercel ? "/" : "./",
  envPrefix: isVercel ? "VITE_PUBLIC_" : "VITE_",
  plugins: [react(), tailwindcss(), vercelAbsoluteSocialMetaPlugin()],
  define: {
    "process.env": {},
    global: "globalThis",
    __CONTOUR_VERCEL_RPC_PROXY__: JSON.stringify(isVercel),
  },
  resolve: {
    dedupe: [
      "@solana/web3.js",
      "@anchor-lang/core",
      "@solana/spl-token",
      "@noble/hashes",
      "buffer",
      "react",
      "react-dom",
    ],
  },
  optimizeDeps: {
    include: ["buffer", "bs58", "@solana/web3.js", "@solana/spl-token", "@pm-amm/sdk"],
  },
  esbuild: {
    legalComments: "none",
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
            id.includes("/motion/") ||
            id.includes("/framer-motion/") ||
            id.includes("/motion-dom/") ||
            id.includes("/motion-utils/")
          ) {
            return "vendor-motion";
          }
          if (
            id.includes("/cmdk/") ||
            id.includes("@radix-ui") ||
            id.includes("/sonner/") ||
            id.includes("/vaul/") ||
            id.includes("/react-remove-scroll") ||
            id.includes("/react-style-singleton/") ||
            id.includes("/use-callback-ref/") ||
            id.includes("/use-sidecar/") ||
            id.includes("/aria-hidden/") ||
            id.includes("/get-nonce/")
          ) {
            return "vendor-overlays";
          }
          if (
            id.includes("lucide-react") ||
            id.includes("/react-resizable-panels/") ||
            id.includes("/@number-flow/") ||
            id.includes("/number-flow/") ||
            id.includes("/esm-env/") ||
            id.includes("/@vercel/analytics/") ||
            id.includes("/@vercel/speed-insights/")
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
