import React from "react";
import { Text, View } from "react-native";

import { useUserCatalog } from "@/contexts/UserCatalogContext";
import { useColors } from "@/hooks/useColors";
import { BUILD_LABEL } from "@/utils/catalogMerge";

export function CatalogStatusLine() {
  const colors = useColors();
  const { gameCount, lastSyncText, isLoading } = useUserCatalog();
  const games = isLoading ? "loading games" : `${gameCount} games`;

  return (
    <View style={{ paddingVertical: 8, paddingHorizontal: 4 }}>
      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.foreground }}>
        Build {BUILD_LABEL} · {games}
      </Text>
      <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}>
        {lastSyncText}
      </Text>
    </View>
  );
}
