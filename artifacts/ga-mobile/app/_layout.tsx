import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  useFonts,
} from "@expo-google-fonts/inter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import React, { useEffect } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { TrialGate } from "@/components/TrialGate";
import { StateProvider } from "@/contexts/StateContext";
import { InventoryProvider } from "@/contexts/InventoryContext";
import { LogicGuardProvider } from "@/contexts/LogicGuardContext";
import { LockTimeoutProvider } from "@/contexts/LockTimeoutContext";
import { PinProvider } from "@/contexts/PinContext";
import { SettingsAuthProvider } from "@/contexts/SettingsAuthContext";
import { TicketProvider } from "@/contexts/TicketContext";
import { TrialProvider } from "@/contexts/TrialContext";
import { UserCatalogProvider } from "@/contexts/UserCatalogContext";
import { CashReconcProvider } from "@/contexts/CashReconcContext";

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync().catch(() => {});

const queryClient = new QueryClient();

function RootLayoutNav() {
  return (
    <Stack screenOptions={{ headerBackTitle: "Back" }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <SafeAreaProvider>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <GestureHandlerRootView style={{ flex: 1 }}>
              <TrialProvider>
                <PinProvider>
                <LockTimeoutProvider>
                <StateProvider>
                  <SettingsAuthProvider>
                    <UserCatalogProvider>
                      <InventoryProvider>
                        <TicketProvider>
                          <LogicGuardProvider>
                            <CashReconcProvider>
                            <TrialGate>
                              <RootLayoutNav />
                            </TrialGate>
                            </CashReconcProvider>
                          </LogicGuardProvider>
                        </TicketProvider>
                      </InventoryProvider>
                    </UserCatalogProvider>
                  </SettingsAuthProvider>
                </StateProvider>
                </LockTimeoutProvider>
                </PinProvider>
              </TrialProvider>
          </GestureHandlerRootView>
        </QueryClientProvider>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
