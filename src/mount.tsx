import React from "react";
import ReactDOM from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import "./index.css";
import { ThemeProvider } from "./context/ThemeContext";
import { UnifiedWalletProvider } from "./context/WalletContext";
import { App } from "./App";

const isProdBuild = Boolean((import.meta as unknown as { env?: { PROD?: boolean } }).env?.PROD);

const isLiveDeployment =
  isProdBuild &&
  typeof window !== "undefined" &&
  !/^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])$/i.test(window.location.hostname) &&
  !/\.github\.io$/i.test(window.location.hostname);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <UnifiedWalletProvider>
        <App />
        {isLiveDeployment && (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        )}
      </UnifiedWalletProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
