import AsyncStorage from "@react-native-async-storage/async-storage";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

import { MANAGER_PIN as DEFAULT_PIN } from "@/constants/managerPin";

const PIN_STORAGE_KEY = "@ga_manager_pin";

interface PinContextValue {
  pin: string | null;
  isLoaded: boolean;
  changePin: (newPin: string) => Promise<void>;
  resetPin: () => Promise<void>;
}

const PinContext = createContext<PinContextValue | undefined>(undefined);

export function PinProvider({ children }: { children: React.ReactNode }) {
  const [pin, setPin] = useState<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(PIN_STORAGE_KEY)
      .then((stored) => {
        setPin(stored ?? DEFAULT_PIN);
      })
      .catch(() => {
        setPin(DEFAULT_PIN);
      })
      .finally(() => setIsLoaded(true));
  }, []);

  const changePin = useCallback(async (newPin: string) => {
    await AsyncStorage.setItem(PIN_STORAGE_KEY, newPin);
    setPin(newPin);
  }, []);

  const resetPin = useCallback(async () => {
    await AsyncStorage.removeItem(PIN_STORAGE_KEY);
    setPin(DEFAULT_PIN);
  }, []);

  return (
    <PinContext.Provider value={{ pin, isLoaded, changePin, resetPin }}>
      {children}
    </PinContext.Provider>
  );
}

export function usePin(): PinContextValue {
  const ctx = useContext(PinContext);
  if (!ctx) {
    throw new Error("usePin must be used within a PinProvider");
  }
  return ctx;
}
