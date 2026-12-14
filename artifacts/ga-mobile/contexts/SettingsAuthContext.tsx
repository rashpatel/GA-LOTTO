import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState, AppStateStatus } from "react-native";

import { useLockTimeout } from "@/contexts/LockTimeoutContext";

interface SettingsAuthContextValue {
  isUnlocked: boolean;
  unlock: () => void;
  lock: () => void;
  lockExpiresAt: number | null;
}

const SettingsAuthContext = createContext<SettingsAuthContextValue | undefined>(
  undefined
);

export function SettingsAuthProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { timeoutMs } = useLockTimeout();
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [lockExpiresAt, setLockExpiresAt] = useState<number | null>(null);
  const backgroundedAtRef = useRef<number | null>(null);

  const unlock = useCallback(() => {
    setIsUnlocked(true);
  }, []);

  const lock = useCallback(() => {
    setIsUnlocked(false);
    setLockExpiresAt(null);
  }, []);

  useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === "background" || nextState === "inactive") {
        const now = Date.now();
        backgroundedAtRef.current = now;
        setLockExpiresAt(now + timeoutMs);
      } else if (nextState === "active") {
        if (backgroundedAtRef.current !== null) {
          const elapsed = Date.now() - backgroundedAtRef.current;
          if (elapsed >= timeoutMs) {
            setIsUnlocked(false);
          }
        }
        backgroundedAtRef.current = null;
        setLockExpiresAt(null);
      }
    };

    const subscription = AppState.addEventListener("change", handleAppStateChange);
    return () => subscription.remove();
  }, [timeoutMs]);

  return (
    <SettingsAuthContext.Provider value={{ isUnlocked, unlock, lock, lockExpiresAt }}>
      {children}
    </SettingsAuthContext.Provider>
  );
}

export function useSettingsAuth(): SettingsAuthContextValue {
  const ctx = useContext(SettingsAuthContext);
  if (!ctx) {
    throw new Error("useSettingsAuth must be used within a SettingsAuthProvider");
  }
  return ctx;
}
