import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

const LOCK_TIMEOUT_STORAGE_KEY = "@ga_settings_lock_timeout_ms";

export const LOCK_TIMEOUT_OPTIONS: { label: string; value: number }[] = [
  { label: "30 minutes", value: 30 * 60 * 1000 },
  { label: "1 hour",    value: 1 * 60 * 60 * 1000 },
  { label: "4 hours",   value: 4 * 60 * 60 * 1000 },
  { label: "8 hours",   value: 8 * 60 * 60 * 1000 },
  { label: "Never",     value: 30 * 24 * 60 * 60 * 1000 },
];

const DEFAULT_TIMEOUT_MS = 4 * 60 * 60 * 1000;

interface LockTimeoutContextValue {
  timeoutMs: number;
  isLoaded: boolean;
  setTimeoutMs: (ms: number) => Promise<void>;
}

const LockTimeoutContext = createContext<LockTimeoutContextValue | undefined>(
  undefined
);

export function LockTimeoutProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [timeoutMs, setTimeoutMsState] = useState<number>(DEFAULT_TIMEOUT_MS);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(LOCK_TIMEOUT_STORAGE_KEY)
      .then((stored) => {
        if (stored !== null) {
          const parsed = parseInt(stored, 10);
          if (!isNaN(parsed)) {
            setTimeoutMsState(parsed);
          }
        }
      })
      .catch(() => {})
      .finally(() => setIsLoaded(true));
  }, []);

  const setTimeoutMs = useCallback(async (ms: number) => {
    await AsyncStorage.setItem(LOCK_TIMEOUT_STORAGE_KEY, String(ms));
    setTimeoutMsState(ms);
  }, []);

  return (
    <LockTimeoutContext.Provider value={{ timeoutMs, isLoaded, setTimeoutMs }}>
      {children}
    </LockTimeoutContext.Provider>
  );
}

export function useLockTimeout(): LockTimeoutContextValue {
  const ctx = useContext(LockTimeoutContext);
  if (!ctx) {
    throw new Error("useLockTimeout must be used within a LockTimeoutProvider");
  }
  return ctx;
}
