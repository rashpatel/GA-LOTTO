import React, { createContext, useContext } from "react";

export type StateCode = "GA";

type StateContextValue = {
  stateCode: StateCode;
  stateName: string;
};

const StateContext = createContext<StateContextValue | undefined>(undefined);

export function StateProvider({ children }: { children: React.ReactNode }) {
  return (
    <StateContext.Provider value={{ stateCode: "GA", stateName: "Georgia" }}>
      {children}
    </StateContext.Provider>
  );
}

export function useStoreState() {
  const ctx = useContext(StateContext);
  if (!ctx) throw new Error("useStoreState must be used inside StateProvider");
  return ctx;
}
