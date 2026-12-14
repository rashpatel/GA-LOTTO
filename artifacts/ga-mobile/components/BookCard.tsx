import { Feather } from "@expo/vector-icons";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { BookEntry, calcSale } from "@/contexts/TicketContext";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";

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

export function BookCard({ book, onDelete }: { book: BookEntry; onDelete?: () => void }) {
  const colors = useColors();
  const { isTablet } = useIsTablet();
  const sale = calcSale(book);

  return (
    <View style={[styles.card, isTablet && tabletStyles.card, { backgroundColor: colors.card, borderColor: colors.primary, borderRadius: colors.radius }]}>
      <View style={[styles.statusBar, { backgroundColor: colors.primary }]} />
      <View style={styles.content}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, isTablet && tabletStyles.title, { color: colors.foreground }]} numberOfLines={1}>{book.displayName}</Text>
          <View style={[styles.badge, { backgroundColor: colors.secondary }]}>
            <Text style={[styles.badgeText, { color: colors.secondaryForeground }]}>S{book.shift}</Text>
          </View>
        </View>
        <Text style={[styles.meta, isTablet && tabletStyles.meta, { color: colors.mutedForeground }]}>
          Game {book.gameId} • ${book.lprice} • INSTid {book.instId}
        </Text>
        <Text style={[styles.meta, { color: colors.mutedForeground }]}>{formatTime(book.scannedAt)}</Text>

        <View style={[styles.serialRow, isTablet && tabletStyles.serialRow]}>
          <View style={styles.serialBlock}>
            <Text style={[styles.serialLabel, { color: colors.mutedForeground }]}>START</Text>
            <Text style={[styles.serialValue, isTablet && tabletStyles.serialValue, { color: colors.foreground }]}>{String(book.startSerial).padStart(3, "0")}</Text>
          </View>
          <Feather name="arrow-right" size={isTablet ? 20 : 14} color={colors.mutedForeground} />
          <View style={styles.serialBlock}>
            <Text style={[styles.serialLabel, { color: colors.mutedForeground }]}>END</Text>
            <Text style={[styles.serialValue, isTablet && tabletStyles.serialValue, { color: colors.foreground }]}>{String(book.endSerial).padStart(3, "0")}</Text>
          </View>
          <View style={[styles.saleBlock, isTablet && tabletStyles.saleBlock, { backgroundColor: colors.accent, borderRadius: colors.radius }]}>
            <Text style={[styles.saleQty, isTablet && tabletStyles.saleQty, { color: colors.accentForeground }]}>{sale.qtySold} sold</Text>
            <Text style={[styles.saleDollars, isTablet && tabletStyles.saleDollars, { color: colors.accentForeground }]}>${sale.dollars.toFixed(0)}</Text>
          </View>
        </View>
      </View>
      {onDelete ? (
        <Pressable
          accessibilityRole="button"
          testID={`delete-book-${book.id}`}
          onPress={onDelete}
          style={({ pressed }) => [styles.deleteButton, isTablet && tabletStyles.deleteButton, { opacity: pressed ? 0.55 : 1 }]}
        >
          <Feather name="trash-2" size={isTablet ? 20 : 16} color={colors.destructive} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, flexDirection: "row", overflow: "hidden" },
  statusBar: { width: 4 },
  content: { flex: 1, gap: 3, padding: 11 },
  titleRow: { alignItems: "center", flexDirection: "row", gap: 5, flexWrap: "wrap" },
  title: { flex: 1, fontFamily: "Inter_700Bold", fontSize: 14 },
  badge: { borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 },
  badgeText: { fontFamily: "Inter_700Bold", fontSize: 10 },
  meta: { fontFamily: "Inter_400Regular", fontSize: 11 },
  serialRow: { alignItems: "center", flexDirection: "row", gap: 6, marginTop: 4 },
  serialBlock: { alignItems: "center", minWidth: 44 },
  serialLabel: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 0.5, textTransform: "uppercase" },
  serialValue: { fontFamily: "Inter_700Bold", fontSize: 18 },
  saleBlock: { alignItems: "center", flex: 1, justifyContent: "center", marginLeft: 4, paddingVertical: 6 },
  saleQty: { fontFamily: "Inter_700Bold", fontSize: 12 },
  saleDollars: { fontFamily: "Inter_700Bold", fontSize: 16 },
  deleteButton: { padding: 12 },
});

const tabletStyles = StyleSheet.create({
  card: {},
  title: { fontSize: 17 },
  meta: { fontSize: 13 },
  serialRow: { gap: 10, marginTop: 6 },
  serialValue: { fontSize: 24 },
  saleBlock: { paddingVertical: 10 },
  saleQty: { fontSize: 14 },
  saleDollars: { fontSize: 20 },
  deleteButton: { padding: 16 },
});
