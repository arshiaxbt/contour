import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Connection, Keypair, PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import {
  ConnectionProvider,
  WalletProvider,
  useWallet,
} from "@solana/wallet-adapter-react";
import seededManifestRaw from "../config/seeded-markets.json";
import {
  BURNER_STORAGE_KEY,
  DEFAULT_DEVNET_RPC,
  DEVNET_PROGRAM_ID,
  DEVNET_USDC_MINT,
  PUBLIC_DEVNET_RPC,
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
import {
  createHedgedConnection,
  fetchGlobalPmAmmTape,
  hedgedFetch,
  probeAllProviders,
  redactRpcSecrets,
  rpcRouter,
  type PmAmmTapeEntry,
  type RpcOverrides,
  type RpcRouterSnapshot,
} from "../lib/rpc-router";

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

// Native Wallet Standard auto-detects Phantom, Solflare, Backpack, OKX, Coinbase with 0 legacy UI/CSS bloat
const EMPTY_WALLETS: never[] = [];

const ADAPTER_PROVIDER_CONFIG = {
  commitment: "confirmed" as const,
  fetch: hedgedFetch,
  disableRetryOnRateLimit: true,
};

interface InternalSolanaRpcWebSocket {
  close?: () => void;
  once?: (event: string, listener: () => void) => void;
  underlyingSocket?: WebSocket;
  socket?: WebSocket | { socket?: WebSocket; readyState?: number };
}

function safeCloseConnectionWebSocket(conn: Connection): void {
  const internalWs = (
    conn as unknown as { _rpcWebSocket?: InternalSolanaRpcWebSocket }
  )._rpcWebSocket;
  if (!internalWs || typeof internalWs.close !== "function") return;

  const rawSocket =
    internalWs.underlyingSocket ??
    (internalWs.socket && "socket" in internalWs.socket
      ? internalWs.socket.socket
      : (internalWs.socket as WebSocket | undefined));

  // If no socket was ever opened, nothing to close
  if (!rawSocket) return;

  if (rawSocket.readyState === 0 /* WebSocket.CONNECTING */) {
    // Defer close until handshake completes to prevent Chromium mid-handshake error Event ("ws error: undefined")
    const closeAfterOpen = () => {
      try {
        internalWs.close?.();
      } catch {
        // ignore
      }
    };
    if (typeof rawSocket.addEventListener === "function") {
      rawSocket.addEventListener("open", closeAfterOpen, { once: true });
    } else if (typeof internalWs.once === "function") {
      internalWs.once("open", closeAfterOpen);
    }
    return;
  }

  if (rawSocket.readyState === 1 /* WebSocket.OPEN */) {
    try {
      internalWs.close();
    } catch {
      // ignore
    }
  }
}

export type WalletMode = "burner" | "adapter";
export type BurnerStatus = "loading" | "funding" | "ready" | "error";

export interface UnifiedWalletContextValue {
  mode: WalletMode;
  setMode: (mode: WalletMode) => void;
  /** Key-scrubbed display endpoint (backward-compatible) */
  rpcUrl: string;
  /** Backward-compatible custom RPC setter */
  setRpcUrl: (url: string | null) => void;
  /** Backward-compatible alias for setRpcUrl */
  updateRpcUrl: (url: string | null) => void;
  /** Live dual-provider (OrbitFlare + Helius + Public) telemetry snapshot (zero raw keys) */
  rpcSnapshot: RpcRouterSnapshot;
  /** Explicit user runtime overrides (never contains env keys) */
  rpcOverrides: RpcOverrides;
  /** Trigger an immediate parallel slot-height & latency race across configured providers */
  refreshRpcTelemetry: () => Promise<void>;
  /** Update runtime API key / custom RPC / preferred provider overrides */
  updateRpcOverrides: (patch: Partial<RpcOverrides>) => void;
  /** Clear runtime overrides and revert to environment / hedged-auto defaults */
  resetRpcOverrides: () => Promise<void>;
  /** Decoded live global pm-AMM on-chain trade tape */
  globalTape: PmAmmTapeEntry[];
  /** Refresh global pm-AMM trade tape immediately */
  refreshGlobalTape: () => Promise<void>;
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

export type UnifiedWalletState = UnifiedWalletContextValue;

const UnifiedWalletContext = createContext<UnifiedWalletContextValue | null>(null);

function UnifiedWalletInner({ children }: { children: React.ReactNode }) {
  const adapter = useWallet();
  const rpcSnapshot = useSyncExternalStore(
    rpcRouter.subscribe,
    rpcRouter.getSnapshot,
    rpcRouter.getSnapshot,
  );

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
  const [globalTape, setGlobalTape] = useState<PmAmmTapeEntry[]>([]);

  const setActiveCollateral = useCallback((mint: PublicKey, symbol: string) => {
    setActiveCollateralMint((prev) => (prev.equals(mint) ? prev : mint));
    setActiveCollateralSymbol(symbol);
  }, []);

  // Re-create hedged Connection only when the active WebSocket provider endpoint changes
  const activeWsProviderSnap = rpcSnapshot.providers[rpcSnapshot.activeWsProviderId];
  const wsConnectionKey = `${rpcSnapshot.activeWsProviderId}:${activeWsProviderSnap.keySource}:${activeWsProviderSnap.maskedEndpoint}`;

  const connection = useMemo(() => {
    void wsConnectionKey;
    return createHedgedConnection("confirmed");
  }, [wsConnectionKey]);

  // Close stale internal WebSocket if connection instance genuinely swaps or unmounts
  // (deferred by a macrotask so React <StrictMode> double-mount does not close an active Connection)
  const activeConnRef = useRef<Connection | null>(connection);
  activeConnRef.current = connection;
  useEffect(() => {
    activeConnRef.current = connection;
    return () => {
      if (activeConnRef.current === connection) {
        activeConnRef.current = null;
      }
      setTimeout(() => {
        if (activeConnRef.current !== connection) {
          safeCloseConnectionWebSocket(connection);
        }
      }, 0);
    };
  }, [connection]);

  const readClient = useMemo(
    () => PmAmmClient.readOnly(connection, DEVNET_PROGRAM_ID, activeCollateralMint),
    [connection, activeCollateralMint],
  );

  // Start background 25s provider slot/latency probe loop
  useEffect(() => {
    const stopProbe = rpcRouter.startAutoProbe(25_000);
    return () => {
      stopProbe();
    };
  }, []);

  // Initialize local Devnet burner keypair once on mount
  useEffect(() => {
    setBurnerKp(loadOrCreateBurner(BURNER_STORAGE_KEY, DEMO_PLAYER_SECRET));
  }, []);

  // Fix Bug 1: Only auto-switch mode on adapter connection state transitions (false -> true or true -> false)
  const isAdapterReady = Boolean(adapter.connected && adapter.publicKey);
  const prevConnectedRef = useRef<boolean>(isAdapterReady);
  useEffect(() => {
    const wasConnected = prevConnectedRef.current;
    prevConnectedRef.current = isAdapterReady;
    if (!wasConnected && isAdapterReady) {
      setMode("adapter");
    } else if (wasConnected && !isAdapterReady) {
      setMode((curr) => (curr === "adapter" ? "burner" : curr));
    }
  }, [isAdapterReady]);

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

  const connectionRef = useRef<Connection>(connection);
  connectionRef.current = connection;
  const activeCollateralMintRef = useRef<PublicKey>(activeCollateralMint);
  activeCollateralMintRef.current = activeCollateralMint;
  const modeRef = useRef<WalletMode>(mode);
  modeRef.current = mode;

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
      // swallow transient RPC error
    }
  }, [connection, activePubkey, activeCollateralMint]);

  // Fix Bug 2: Run ensureBurnerFunded strictly ONCE per burnerKp (never re-trigger faucet on strip/mint switch!)
  const fundedBurnerPubkeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!burnerKp) return;
    const pubkeyBase58 = burnerKp.publicKey.toBase58();
    if (fundedBurnerPubkeyRef.current === pubkeyBase58) {
      return;
    }

    let cancelled = false;
    setBurnerStatus("funding");
    const mintAtStart = activeCollateralMintRef.current;

    ensureBurnerFunded(
      connectionRef.current,
      burnerKp.publicKey,
      mintAtStart,
      SEEDED_CUSDC_MINT,
    )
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
        fundedBurnerPubkeyRef.current = pubkeyBase58;
        if (modeRef.current === "burner") {
          setBalances(b);
          if (!activeCollateralMintRef.current.equals(mintAtStart)) {
            void getWalletBalances(
              connectionRef.current,
              burnerKp.publicKey,
              activeCollateralMintRef.current,
              SEEDED_CUSDC_MINT,
            )
              .then((fresh) => {
                if (!cancelled && modeRef.current === "burner") setBalances(fresh);
              })
              .catch(() => {});
          }
        }
        if (fund && !fund.funded && empty) {
          setBurnerError(redactRpcSecrets(fund.reason ?? "Faucet unavailable"));
          setBurnerStatus("error");
        } else {
          setBurnerError(null);
          setBurnerStatus("ready");
        }
      })
      .catch((err) => {
        if (cancelled) return;
        fundedBurnerPubkeyRef.current = pubkeyBase58;
        setBurnerError(redactRpcSecrets(err instanceof Error ? err.message : String(err)));
        setBurnerStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [burnerKp]);

  // Refresh balances cleanly on activeCollateralMint, mode, or connection switch without touching faucet
  useEffect(() => {
    if (mode === "adapter") {
      void refreshBalances();
      return;
    }
    if (
      mode === "burner" &&
      burnerKp &&
      fundedBurnerPubkeyRef.current === burnerKp.publicKey.toBase58()
    ) {
      void refreshBalances();
    }
  }, [refreshBalances, mode, burnerKp]);

  // Global pm-AMM On-Chain Trade Tape polling & manual refresh
  const tapeReqIdRef = useRef(0);
  const refreshGlobalTape = useCallback(async () => {
    const reqId = ++tapeReqIdRef.current;
    try {
      const items = await fetchGlobalPmAmmTape(16, {
        connection: connectionRef.current,
      });
      if (reqId === tapeReqIdRef.current && items.length > 0) {
        setGlobalTape(items);
      }
    } catch {
      // retain previous tape on transient error
    }
  }, []);

  useEffect(() => {
    void refreshGlobalTape();
    const timer = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshGlobalTape();
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [refreshGlobalTape]);

  const refreshRpcTelemetry = useCallback(async () => {
    await probeAllProviders();
  }, []);

  const handleUpdateRpcOverrides = useCallback((patch: Partial<RpcOverrides>) => {
    rpcRouter.updateRpcOverrides(patch);
  }, []);

  const handleResetRpcOverrides = useCallback(async () => {
    setActiveRpcUrl(null);
    await rpcRouter.clearRuntimeOverrides();
  }, []);

  const setRpcUrl = useCallback((url: string | null) => {
    const trimmed = url?.trim() || "";
    if (!trimmed || trimmed === DEFAULT_DEVNET_RPC || trimmed === PUBLIC_DEVNET_RPC) {
      setActiveRpcUrl(null);
      rpcRouter.updateRpcOverrides({
        customRpcUrl: undefined,
        preferredProvider: "hedged-auto",
      });
      return;
    }
    setActiveRpcUrl(trimmed);
    rpcRouter.updateRpcOverrides({
      customRpcUrl: trimmed,
      preferredProvider: "custom",
    });
  }, []);

  const safeDisplayRpcUrl =
    rpcSnapshot.providers[rpcSnapshot.activePrimaryId]?.maskedEndpoint || DEFAULT_DEVNET_RPC;

  const rpcOverrides = useMemo(
    () => rpcRouter.getRuntimeOverrides(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rpcSnapshot],
  );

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

  const value: UnifiedWalletContextValue = {
    mode,
    setMode,
    rpcUrl: safeDisplayRpcUrl,
    setRpcUrl,
    updateRpcUrl: setRpcUrl,
    rpcSnapshot,
    rpcOverrides,
    refreshRpcTelemetry,
    updateRpcOverrides: handleUpdateRpcOverrides,
    resetRpcOverrides: handleResetRpcOverrides,
    globalTape,
    refreshGlobalTape,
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
      fundedBurnerPubkeyRef.current = null;
      const kp = importBurner(secret);
      setBurnerKp(kp);
      setMode("burner");
    },
    loadFundedDemoWallet: () => {
      if (DEMO_PLAYER_SECRET) {
        fundedBurnerPubkeyRef.current = null;
        const kp = importBurner(DEMO_PLAYER_SECRET);
        setBurnerKp(kp);
        setMode("burner");
      }
    },
    resetBurnerKey: () => {
      fundedBurnerPubkeyRef.current = null;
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
  return (
    <ConnectionProvider endpoint={PUBLIC_DEVNET_RPC} config={ADAPTER_PROVIDER_CONFIG}>
      <WalletProvider wallets={EMPTY_WALLETS} autoConnect={false}>
        <UnifiedWalletInner>{children}</UnifiedWalletInner>
      </WalletProvider>
    </ConnectionProvider>
  );
}

export function useUnifiedWallet(): UnifiedWalletContextValue {
  const ctx = useContext(UnifiedWalletContext);
  if (!ctx) throw new Error("useUnifiedWallet must be used inside UnifiedWalletProvider");
  return ctx;
}
