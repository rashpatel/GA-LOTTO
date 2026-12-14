import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

const TRIAL_START_KEY = "@ga_trial_start_date";
const TRIAL_UNLOCKED_KEY = "@ga_trial_unlocked";
const TRIAL_DAYS = 30;
const UNLOCK_CODE = "PATEL2025";

interface TrialContextValue {
  isLoading: boolean;
  isUnlocked: boolean;
  isExpired: boolean;
  daysRemaining: number;
  trialStartDate: string | null;
  unlock: (code: string) => Promise<boolean>;
}

const TrialContext = createContext<TrialContextValue>({
  isLoading: true,
  isUnlocked: false,
  isExpired: false,
  daysRemaining: TRIAL_DAYS,
  trialStartDate: null,
  unlock: async () => false,
});

export function TrialProvider({ children }: { children: React.ReactNode }) {
  const [isLoading, setIsLoading] = useState(true);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [trialStartDate, setTrialStartDate] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const [unlockedRaw, startRaw] = await Promise.all([
          AsyncStorage.getItem(TRIAL_UNLOCKED_KEY),
          AsyncStorage.getItem(TRIAL_START_KEY),
        ]);

        if (unlockedRaw === "true") {
          setIsUnlocked(true);
          setTrialStartDate(startRaw);
          return;
        }

        if (startRaw) {
          setTrialStartDate(startRaw);
        } else {
          const now = new Date().toISOString();
          await AsyncStorage.setItem(TRIAL_START_KEY, now);
          setTrialStartDate(now);
        }
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  const daysRemaining = useMemo(() => {
    if (isUnlocked || !trialStartDate) return TRIAL_DAYS;
    const start = new Date(trialStartDate).getTime();
    const now = Date.now();
    const elapsed = Math.floor((now - start) / (1000 * 60 * 60 * 24));
    return Math.max(0, TRIAL_DAYS - elapsed);
  }, [isUnlocked, trialStartDate]);

  const isExpired = !isUnlocked && daysRemaining <= 0;

  const unlock = useCallback(async (code: string): Promise<boolean> => {
    if (code.trim().toUpperCase() === UNLOCK_CODE) {
      await AsyncStorage.setItem(TRIAL_UNLOCKED_KEY, "true");
      setIsUnlocked(true);
      return true;
    }
    return false;
  }, []);

  const value = useMemo(
    () => ({ isLoading, isUnlocked, isExpired, daysRemaining, trialStartDate, unlock }),
    [isLoading, isUnlocked, isExpired, daysRemaining, trialStartDate, unlock],
  );

  return <TrialContext.Provider value={value}>{children}</TrialContext.Provider>;
}

export function useTrial() {
  return useContext(TrialContext);
}
