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
import { PhantomWalletAdapter, SolflareWalletAdapter } from "@solana/wallet-adapter-wallets";
import {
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

export type WalletMode = "burner" | "adapter";
export type BurnerStatus = "loading" | "funding" | "ready" | "error";

export interface UnifiedWalletState {
  mode: WalletMode;
  setMode: (mode: WalletMode) => void;
  rpcUrl: string;
  updateRpcUrl: (url: string | null) => void;
  connection: Connection;
  readClient: PmAmmClient;
  client: PmAmmClient | null;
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
  const [burnerKp, setBurnerKp] = useState<Keypair | null>(null);
  const [burnerStatus, setBurnerStatus] = useState<BurnerStatus>("loading");
  const [burnerError, setBurnerError] = useState<string | null>(null);
  const [balances, setBalances] = useState<WalletBalances | null>(null);

  const connection = useMemo(() => new Connection(rpcUrl, "confirmed"), [rpcUrl]);
  const readClient = useMemo(
    () => PmAmmClient.readOnly(connection, DEVNET_PROGRAM_ID, DEVNET_USDC_MINT),
    [connection],
  );

  // Load or generate browser Devnet burner on mount
  useEffect(() => {
    setBurnerKp(loadOrCreateBurner());
  }, []);

  // Switch automatically when user explicitly connects Solflare/Phantom
  useEffect(() => {
    if (adapter.connected && adapter.publicKey) {
      setMode("adapter");
    } else if (!adapter.connected && mode === "adapter") {
      setMode("burner");
    }
  }, [adapter.connected, adapter.publicKey, mode]);

  const burnerPubkey = useMemo(() => burnerKp?.publicKey ?? null, [burnerKp]);

  const burnerClient = useMemo(
    () => (burnerKp ? createKeypairPmAmmClient(connection, burnerKp) : null),
    [connection, burnerKp],
  );

  const adapterClient = useMemo(() => {
    if (!adapter.connected || !adapter.publicKey || !adapter.signTransaction || !adapter.signAllTransactions) {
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
    return PmAmmClient.fromProvider(provider, DEVNET_PROGRAM_ID, DEVNET_USDC_MINT);
  }, [adapter, connection]);

  const activePubkey = mode === "adapter" && adapter.publicKey ? adapter.publicKey : burnerPubkey;
  const activeClient = mode === "adapter" && adapterClient ? adapterClient : burnerClient;

  // Auto-fund burner on first load if low
  useEffect(() => {
    if (!burnerKp) return;
    let cancelled = false;
    setBurnerStatus("funding");
    ensureBurnerFunded(connection, burnerKp.publicKey)
      .then(({ balances: b, fund }) => {
        if (cancelled) return;
        if (mode === "burner") setBalances(b);
        const empty = b.sol === 0 || b.usdc === 0;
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
  }, [connection, burnerKp]);

  const refreshBalances = useCallback(async () => {
    if (!activePubkey) return;
    try {
      const b = await getWalletBalances(connection, activePubkey);
      setBalances(b);
    } catch {
      // swallow transient RPC 429
    }
  }, [connection, activePubkey]);

  useEffect(() => {
    void refreshBalances();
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
    connection,
    readClient,
    client: activeClient,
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
    resetBurnerKey: () => {
      resetBurner();
      setBurnerKp(loadOrCreateBurner());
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

  const wallets = useMemo(
    () => [new SolflareWalletAdapter(), new PhantomWalletAdapter()],
    [],
  );

  return (
    <ConnectionProvider endpoint={rpcUrl}>
      <WalletProvider wallets={wallets} autoConnect={false}>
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
