import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import {
  ConnectionProvider,
  WalletProvider,
  useWallet,
} from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import seededManifestRaw from "../config/seeded-markets.json";
import {
  BURNER_STORAGE_KEY,
  DEVNET_PROGRAM_ID,
  DEVNET_USDC_MINT,
  getActiveRpcUrl,
  setActiveRpcUrl,
} from "../lib/constants";
import {
  createKeypairPmAmmClient,
  ensureBurnerFunded,
  exportBurner,
  getWalletBalances,
  importBurner,
  loadOrCreateBurner,
  requestBurnerFaucet,
  resetBurner,
  type WalletBalances,
} from "../lib/burner";
import { deriveWsEndpoint } from "../lib/pyth-onchain";

interface SeededManifestLike {
  collateralMint?: string | null;
  collateralSymbol?: string | null;
  demoPlayerSecretBase58?: string | null;
}

const seededManifest = seededManifestRaw as SeededManifestLike;
const SEEDED_CUSDC_MINT = seededManifest.collateralMint
  ? new PublicKey(seededManifest.collateralMint)
  : null;
const DEMO_PLAYER_SECRET = seededManifest.demoPlayerSecretBase58 || null;

// Native Wallet Standard auto-detects Phantom, Solflare, Backpack, OKX, Coinbase with 0 legacy adapter bloat
const EMPTY_WALLETS: never[] = [];

export type WalletMode = "burner" | "adapter";
export type BurnerStatus = "loading" | "funding" | "ready" | "error";

export interface UnifiedWalletState {
  mode: WalletMode;
  setMode: (mode: WalletMode) => void;
  rpcUrl: string;
  updateRpcUrl: (url: string | null) => void;
  activeCollateralMint: PublicKey;
  activeCollateralSymbol: string;
  setActiveCollateral: (mint: PublicKey, symbol: string) => void;
  cusdcMint: PublicKey | null;
  connection: Connection;
  readClient: PmAmmClient;
  client: PmAmmClient | null;
  clientForMint: (mint: PublicKey) => PmAmmClient | null;
  publicKey: PublicKey | null;
  balances: WalletBalances | null;
  burnerStatus: BurnerStatus;
  burnerError: string | null;
  burnerPubkey: PublicKey | null;
  adapterConnected: boolean;
  refreshBalances: () => Promise<void>;
  requestFaucetTopup: () => Promise<{ funded: boolean; reason?: string; signature?: string }>;
  signAllTransactions: (txs: Transaction[]) => Promise<Transaction[]>;
  exportBurnerKey: () => string | null;
  importBurnerKey: (secret: string) => void;
  loadFundedDemoWallet: () => void;
  resetBurnerKey: () => void;
}

const UnifiedWalletContext = createContext<UnifiedWalletState | null>(null);

function UnifiedWalletInner({
  rpcUrl,
  updateRpcUrl,
  children,
}: {
  rpcUrl: string;
  updateRpcUrl: (url: string | null) => void;
  children: React.ReactNode;
}) {
  const adapter = useWallet();
  const [mode, setMode] = useState<WalletMode>("burner");
  const [activeCollateralMint, setActiveCollateralMint] = useState<PublicKey>(
    () => SEEDED_CUSDC_MINT ?? DEVNET_USDC_MINT,
  );
  const [activeCollateralSymbol, setActiveCollateralSymbol] = useState<string>(
    () => seededManifest.collateralSymbol || "mUSDC",
  );
  const [burnerKp, setBurnerKp] = useState<Keypair | null>(null);
  const [burnerStatus, setBurnerStatus] = useState<BurnerStatus>("loading");
  const [burnerError, setBurnerError] = useState<string | null>(null);
  const [balances, setBalances] = useState<WalletBalances | null>(null);

  const setActiveCollateral = useCallback((mint: PublicKey, symbol: string) => {
    setActiveCollateralMint((prev) => (prev.equals(mint) ? prev : mint));
    setActiveCollateralSymbol(symbol);
  }, []);

  const connection = useMemo(
    () =>
      new Connection(rpcUrl, {
        commitment: "confirmed",
        wsEndpoint: deriveWsEndpoint(rpcUrl),
      }),
    [rpcUrl],
  );
  const readClient = useMemo(
    () => PmAmmClient.readOnly(connection, DEVNET_PROGRAM_ID, activeCollateralMint),
    [connection, activeCollateralMint],
  );

  useEffect(() => {
    setBurnerKp(loadOrCreateBurner(BURNER_STORAGE_KEY, DEMO_PLAYER_SECRET));
  }, []);

  useEffect(() => {
    if (adapter.connected && adapter.publicKey) {
      setMode("adapter");
    } else if (!adapter.connected && mode === "adapter") {
      setMode("burner");
    }
  }, [adapter.connected, adapter.publicKey, mode]);

  const burnerPubkey = useMemo(() => burnerKp?.publicKey ?? null, [burnerKp]);

  const clientForMint = useCallback(
    (mint: PublicKey): PmAmmClient | null => {
      if (mode === "adapter") {
        if (
          !adapter.connected ||
          !adapter.publicKey ||
          !adapter.signTransaction ||
          !adapter.signAllTransactions
        ) {
          return null;
        }
        const anchorWallet = {
          publicKey: adapter.publicKey,
          signTransaction: adapter.signTransaction.bind(adapter) as <
            T extends Transaction | VersionedTransaction,
          >(
            tx: T,
          ) => Promise<T>,
          signAllTransactions: adapter.signAllTransactions.bind(adapter) as <
            T extends Transaction | VersionedTransaction,
          >(
            txs: T[],
          ) => Promise<T[]>,
        };
        const provider = new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" });
        return PmAmmClient.fromProvider(provider, DEVNET_PROGRAM_ID, mint);
      }
      if (!burnerKp) return null;
      return createKeypairPmAmmClient(connection, burnerKp, mint);
    },
    [mode, adapter, connection, burnerKp],
  );

  const activeClient = useMemo(
    () => clientForMint(activeCollateralMint),
    [clientForMint, activeCollateralMint],
  );
  const activePubkey = mode === "adapter" && adapter.publicKey ? adapter.publicKey : burnerPubkey;

  // Single mount balance & faucet check for burner mode (deduplicates startup RPCs)
  useEffect(() => {
    if (!burnerKp) return;
    let cancelled = false;
    setBurnerStatus("funding");
    ensureBurnerFunded(connection, burnerKp.publicKey, activeCollateralMint, SEEDED_CUSDC_MINT)
      .then(({ balances: b, fund }) => {
        if (cancelled) return;
        const empty = b.sol < 0.002 && b.usdc === 0 && b.cusdc === 0;
        if (empty && DEMO_PLAYER_SECRET) {
          const demoKp = importBurner(DEMO_PLAYER_SECRET, BURNER_STORAGE_KEY);
          if (!demoKp.publicKey.equals(burnerKp.publicKey)) {
            setBurnerKp(demoKp);
            return;
          }
        }
        if (mode === "burner") setBalances(b);
        if (fund && !fund.funded && empty) {
          setBurnerError(fund.reason ?? "Faucet unavailable");
          setBurnerStatus("error");
        } else {
          setBurnerError(null);
          setBurnerStatus("ready");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setBurnerError(err instanceof Error ? err.message : String(err));
        setBurnerStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [connection, burnerKp, activeCollateralMint, mode]);

  const refreshBalances = useCallback(async () => {
    if (!activePubkey) return;
    try {
      const b = await getWalletBalances(
        connection,
        activePubkey,
        activeCollateralMint,
        SEEDED_CUSDC_MINT,
      );
      setBalances(b);
    } catch {
      // swallow transient RPC 429
    }
  }, [connection, activePubkey, activeCollateralMint]);

  // Only fetch separately for adapter mode; burner mode already fetches in ensureBurnerFunded above
  useEffect(() => {
    if (mode === "adapter") {
      void refreshBalances();
    }
  }, [refreshBalances, mode]);

  const requestFaucetTopup = useCallback(async () => {
    if (!activePubkey) return { funded: false, reason: "No active wallet" };
    const res = await requestBurnerFaucet(connection, activePubkey);
    if (res.funded) {
      await refreshBalances();
      if (mode === "burner") {
        setBurnerError(null);
        setBurnerStatus("ready");
      }
    }
    return res;
  }, [activePubkey, connection, mode, refreshBalances]);

  const signAllTransactions = useCallback(
    async (txs: Transaction[]): Promise<Transaction[]> => {
      if (mode === "adapter") {
        if (!adapter.signAllTransactions) {
          throw new Error("Connected wallet does not support batch signing.");
        }
        return adapter.signAllTransactions(txs);
      }
      if (!burnerKp) throw new Error("Burner wallet not initialized.");
      return txs.map((tx) => {
        tx.partialSign(burnerKp);
        return tx;
      });
    },
    [mode, adapter, burnerKp],
  );

  const value: UnifiedWalletState = {
    mode,
    setMode,
    rpcUrl,
    updateRpcUrl,
    activeCollateralMint,
    activeCollateralSymbol,
    setActiveCollateral,
    cusdcMint: SEEDED_CUSDC_MINT,
    connection,
    readClient,
    client: activeClient,
    clientForMint,
    publicKey: activePubkey,
    balances,
    burnerStatus,
    burnerError,
    burnerPubkey,
    adapterConnected: adapter.connected,
    refreshBalances,
    requestFaucetTopup,
    signAllTransactions,
    exportBurnerKey: () => exportBurner(),
    importBurnerKey: (secret: string) => {
      const kp = importBurner(secret);
      setBurnerKp(kp);
      setMode("burner");
    },
    loadFundedDemoWallet: () => {
      if (DEMO_PLAYER_SECRET) {
        const kp = importBurner(DEMO_PLAYER_SECRET);
        setBurnerKp(kp);
        setMode("burner");
      }
    },
    resetBurnerKey: () => {
      resetBurner();
      setBurnerKp(loadOrCreateBurner(BURNER_STORAGE_KEY, null));
      setMode("burner");
    },
  };

  return (
    <UnifiedWalletContext.Provider value={value}>
      {children}
    </UnifiedWalletContext.Provider>
  );
}

export function UnifiedWalletProvider({ children }: { children: React.ReactNode }) {
  const [rpcUrl, setRpcUrlState] = useState<string>(() => getActiveRpcUrl());

  const updateRpcUrl = useCallback((url: string | null) => {
    setActiveRpcUrl(url);
    setRpcUrlState(getActiveRpcUrl());
  }, []);

  return (
    <ConnectionProvider endpoint={rpcUrl}>
      <WalletProvider wallets={EMPTY_WALLETS} autoConnect={false}>
        <WalletModalProvider>
          <UnifiedWalletInner rpcUrl={rpcUrl} updateRpcUrl={updateRpcUrl}>
            {children}
          </UnifiedWalletInner>
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}

export function useUnifiedWallet(): UnifiedWalletState {
  const ctx = useContext(UnifiedWalletContext);
  if (!ctx) throw new Error("useUnifiedWallet must be used inside UnifiedWalletProvider");
  return ctx;
}
