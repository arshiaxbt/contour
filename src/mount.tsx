import React from "react";
import ReactDOM from "react-dom/client";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./index.css";
import { UnifiedWalletProvider } from "./context/WalletContext";
import { App } from "./App";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <UnifiedWalletProvider>
      <App />
    </UnifiedWalletProvider>
  </React.StrictMode>,
);
