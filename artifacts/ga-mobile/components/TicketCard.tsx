import { Feather } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { BookEntry as TicketScan } from "@/contexts/TicketContext";
import { useColors } from "@/hooks/useColors";

function formatTime(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
}

export function TicketCard({ scan, onDelete }: { scan: TicketScan; onDelete?: () => void }) {
  const colors = useColors();
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
      <View style={[styles.iconWrap, { backgroundColor: colors.secondary }]}>
        <Feather name="tag" size={18} color={colors.primary} />
      </View>
      <View style={styles.content}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.foreground }]}>{scan.displayName}</Text>
          <Text style={[styles.shiftBadge, { backgroundColor: colors.secondary, color: colors.secondaryForeground }]}>S{scan.shift}</Text>
        </View>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>Game {scan.gameId} • ${scan.lprice} • Book {scan.lbundle}</Text>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>INSTid {scan.instId} • Serial {String(scan.startSerial).padStart(3, "0")}–{String(scan.endSerial).padStart(3, "0")}</Text>
        <Text style={[styles.time, { color: colors.mutedForeground }]}>{formatTime(scan.scannedAt)}</Text>
      </View>
      {onDelete ? (
        <Pressable
          accessibilityRole="button"
          testID={`delete-scan-${scan.id}`}
          onPress={onDelete}
          style={({ pressed }) => [styles.deleteButton, { opacity: pressed ? 0.55 : 1 }]}
        >
          <Feather name="trash-2" size={18} color={colors.destructive} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: "center",
    borderWidth: 1,
    flexDirection: "row",
    gap: 12,
    padding: 14,
  },
  iconWrap: {
    alignItems: "center",
    borderRadius: 16,
    height: 42,
    justifyContent: "center",
    width: 42,
  },
  content: {
    flex: 1,
    gap: 3,
  },
  titleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  title: {
    fontFamily: "Inter_700Bold",
    fontSize: 15,
  },
  shiftBadge: {
    borderRadius: 999,
    fontFamily: "Inter_700Bold",
    fontSize: 11,
    overflow: "hidden",
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  meta: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
  },
  code: {
    fontFamily: "Inter_500Medium",
    fontSize: 12,
  },
  time: {
    fontFamily: "Inter_400Regular",
    fontSize: 12,
  },
  deleteButton: {
    padding: 10,
  },
});
