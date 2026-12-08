import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import { ThemeProvider } from "./context/ThemeContext";
import { UnifiedWalletProvider } from "./context/WalletContext";
import { App } from "./App";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ThemeProvider>
      <UnifiedWalletProvider>
        <App />
      </UnifiedWalletProvider>
    </ThemeProvider>
  </React.StrictMode>,
);
