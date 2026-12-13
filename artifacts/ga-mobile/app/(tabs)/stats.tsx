import { Feather } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useLogicGuard } from "@/contexts/LogicGuardContext";
import { useTickets } from "@/contexts/TicketContext";
import type { ShiftNumber } from "@/contexts/TicketContext";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";

export default function StatsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isTablet } = useIsTablet();
  const { shiftSummary, currentShift } = useTickets();
  const { guardRecords, todayStr } = useLogicGuard();
  const params = useLocalSearchParams<{ fromEndShift?: string; shift?: string }>();
  const [viewShift, setViewShift] = useState<ShiftNumber>(currentShift);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Show success banner when arriving from End Shift (mirrors VBA MsgBox "EndShift complete for...")
  useEffect(() => {
    if (params.fromEndShift === "1" && params.shift) {
      const shiftNum = Number(params.shift) as ShiftNumber;
      const today = new Date().toLocaleDateString("en-US", { month: "2-digit", day: "2-digit", year: "numeric" });
      setSuccessBanner(`EndShift complete for ${today}  Shift ${shiftNum}`);
      setViewShift(shiftNum);
      bannerTimer.current = setTimeout(() => setSuccessBanner(null), 5000);
    }
    return () => { if (bannerTimer.current) clearTimeout(bannerTimer.current); };
  }, [params.fromEndShift, params.shift]);

  const summary = shiftSummary(viewShift, todayStr);
  const s1 = shiftSummary(1, todayStr);
  const s2 = shiftSummary(2, todayStr);
  const dayTotal = {
    dollars: s1.totalDollars + s2.totalDollars,
    qty: s1.totalQtySold + s2.totalQtySold,
    books: s1.totalBooks + s2.totalBooks,
  };
  const fs: Partial<typeof tabletStyles> = isTablet ? tabletStyles : {};

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={[styles.content, fs.content, { paddingTop: Platform.OS === "web" ? 87 : 20, paddingBottom: 110 + insets.bottom }]}
    >
      <Text style={[styles.eyebrow, fs.eyebrow, { color: colors.primary }]}>Sales summary</Text>
      <Text style={[styles.title, fs.title, { color: colors.foreground }]}>Totals</Text>

      {/* EndShift complete banner — mirrors VBA MsgBox */}
      {successBanner && (
        <View style={[styles.successBanner, { backgroundColor: colors.success, borderRadius: colors.radius }]}>
          <Feather name="check-circle" size={16} color={colors.foreground} />
          <Text style={[styles.successBannerText, { color: colors.foreground }]}>{successBanner}</Text>
        </View>
      )}

      {/* Day Total — both shifts at a glance */}
      <View style={[styles.dayTotalCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.dayTotalLabel, { color: colors.primary }]}>TODAY'S TOTAL</Text>
        <View style={styles.dayTotalRow}>
          {/* Shift 1 */}
          <Pressable onPress={() => setViewShift(1)} style={[styles.dayShiftCol, { backgroundColor: viewShift === 1 ? colors.secondary : "transparent", borderRadius: colors.radius }]}>
            <Text style={[styles.dayShiftTitle, { color: colors.mutedForeground }]}>Shift 1</Text>
            <Text style={[styles.dayShiftDollar, { color: colors.foreground }]}>${s1.totalDollars.toFixed(0)}</Text>
            <Text style={[styles.dayShiftSub, { color: colors.mutedForeground }]}>Qty {s1.totalQtySold} · {s1.totalBooks} books</Text>
          </Pressable>

          <View style={[styles.dayDivider, { backgroundColor: colors.border }]} />

          {/* Shift 2 */}
          <Pressable onPress={() => setViewShift(2)} style={[styles.dayShiftCol, { backgroundColor: viewShift === 2 ? colors.secondary : "transparent", borderRadius: colors.radius }]}>
            <Text style={[styles.dayShiftTitle, { color: colors.mutedForeground }]}>Shift 2</Text>
            <Text style={[styles.dayShiftDollar, { color: colors.foreground }]}>${s2.totalDollars.toFixed(0)}</Text>
            <Text style={[styles.dayShiftSub, { color: colors.mutedForeground }]}>Qty {s2.totalQtySold} · {s2.totalBooks} books</Text>
          </Pressable>

          <View style={[styles.dayDivider, { backgroundColor: colors.border }]} />

          {/* Combined */}
          <View style={[styles.dayShiftCol, { backgroundColor: colors.primary, borderRadius: colors.radius }]}>
            <Text style={[styles.dayShiftTitle, { color: colors.primaryForeground }]}>Day Total</Text>
            <Text style={[styles.dayShiftDollar, { color: colors.primaryForeground }]}>${dayTotal.dollars.toFixed(0)}</Text>
            <Text style={[styles.dayShiftSub, { color: colors.primaryForeground }]}>Qty {dayTotal.qty} · {dayTotal.books} books</Text>
          </View>
        </View>
      </View>

      {/* Shift detail selector */}
      <View style={styles.segmentRow}>
        {([1, 2] as ShiftNumber[]).map((shift) => {
          const selected = viewShift === shift;
          return (
            <Pressable
              key={shift}
              onPress={() => setViewShift(shift)}
              style={({ pressed }) => [
                styles.segmentButton,
                fs.segmentButton,
                { backgroundColor: selected ? colors.primary : colors.secondary, borderRadius: colors.radius, opacity: pressed ? 0.75 : 1 },
              ]}
            >
              <Text style={[styles.segmentText, fs.segmentText, { color: selected ? colors.primaryForeground : colors.secondaryForeground }]}>Shift {shift} detail</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.summaryCard, { backgroundColor: colors.primary, borderRadius: colors.radius }]}>
        <View style={styles.summaryRow}>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryLabel, fs.summaryLabel, { color: colors.primaryForeground }]}>Total Sales</Text>
            <Text style={[styles.summaryBig, fs.summaryBig, { color: colors.primaryForeground }]}>${summary.totalDollars.toFixed(0)}</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.primaryForeground }]} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryLabel, fs.summaryLabel, { color: colors.primaryForeground }]}>Qty Sold</Text>
            <Text style={[styles.summaryBig, fs.summaryBig, { color: colors.primaryForeground }]}>{summary.totalQtySold}</Text>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.primaryForeground }]} />
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryLabel, fs.summaryLabel, { color: colors.primaryForeground }]}>Books</Text>
            <Text style={[styles.summaryBig, fs.summaryBig, { color: colors.primaryForeground }]}>{summary.totalBooks}</Text>
          </View>
        </View>
        <View style={[styles.summaryFooter, { borderTopColor: colors.primaryForeground }]}>
          <Text style={[styles.summaryFootnote, fs.summaryFootnote, { color: colors.primaryForeground }]}>
            {summary.totalBooks} {summary.totalBooks === 1 ? "book" : "books"} scanned this shift
          </Text>
        </View>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>By game</Text>
        <View style={[styles.badge, { backgroundColor: colors.secondary }]}>
          <Text style={[styles.badgeText, { color: colors.secondaryForeground }]}>{summary.byGame.length} games</Text>
        </View>
      </View>

      {summary.byGame.length === 0 ? (
        <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
          <Feather name="bar-chart-2" size={isTablet ? 40 : 28} color={colors.primary} />
          <Text style={[styles.emptyTitle, fs.emptyTitle, { color: colors.foreground }]}>No data yet for Shift {viewShift}</Text>
          <Text style={[styles.emptyText, fs.emptyText, { color: colors.mutedForeground }]}>Scan books on the Scan tab. Come back here to see your sales totals.</Text>
        </View>
      ) : (
        <View style={isTablet ? tabletStyles.gameGrid : undefined}>
          {summary.byGame.map((game) => (
            <View key={game.gameId} style={[styles.gameCard, isTablet && tabletStyles.gameCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
              <View style={styles.gameInfo}>
                <Text style={[styles.gameName, fs.gameName, { color: colors.foreground }]}>{game.displayName}</Text>
                <Text style={[styles.gameMeta, fs.gameMeta, { color: colors.mutedForeground }]}>
                  Game {game.gameId} • ${game.lprice}/ticket • {game.lbundle} per book
                </Text>
                <Text style={[styles.gameMeta, fs.gameMeta, { color: colors.mutedForeground }]}>
                  {game.books} {game.books === 1 ? "book" : "books"} scanned
                </Text>
              </View>
              <View style={styles.gameNumbers}>
                <View style={[styles.qtyBox, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}>
                  <Text style={[styles.qtyLabel, { color: colors.mutedForeground }]}>Qty</Text>
                  <Text style={[styles.qtyValue, fs.qtyValue, { color: colors.foreground }]}>{game.qtySold}</Text>
                </View>
                <View style={[styles.dollarBox, { backgroundColor: colors.accent, borderRadius: colors.radius }]}>
                  <Text style={[styles.dollarLabel, { color: colors.accentForeground }]}>Sales</Text>
                  <Text style={[styles.dollarValue, fs.dollarValue, { color: colors.accentForeground }]}>${game.dollars.toFixed(0)}</Text>
                </View>
              </View>
            </View>
          ))}
        </View>
      )}

      <View style={[styles.notice, { backgroundColor: colors.warning, borderRadius: colors.radius }]}>
        <Feather name="info" size={isTablet ? 22 : 18} color={colors.accentForeground} />
        <Text style={[styles.noticeText, fs.noticeText, { color: colors.accentForeground }]}>Sales = (end serial − start serial) × ticket price.</Text>
      </View>

      {/* Locked shift records from Logic Guard */}
      {guardRecords.length > 0 && (
        <>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>Locked shifts</Text>
            <View style={[styles.badge, { backgroundColor: colors.destructive }]}>
              <Text style={[styles.badgeText, { color: "#fff" }]}>{guardRecords.length} locked</Text>
            </View>
          </View>
          {guardRecords.map((rec) => (
            <View key={rec.id} style={[styles.guardCard, { backgroundColor: colors.card, borderColor: colors.destructive, borderRadius: colors.radius }]}>
              <View style={styles.guardHeader}>
                <View style={[styles.guardLockPill, { backgroundColor: colors.destructive }]}>
                  <Feather name="lock" size={11} color="#fff" />
                  <Text style={[styles.guardLockText, { color: "#fff" }]}>Shift {rec.shift}</Text>
                </View>
                <Text style={[styles.guardDate, { color: colors.mutedForeground }]}>{rec.date}  •  {(() => { const d = new Date(rec.lockedAt); return isNaN(d.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(d); })()}</Text>
              </View>
              <View style={styles.guardStats}>
                <View style={[styles.guardStat, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}>
                  <Text style={[styles.guardStatLabel, { color: colors.mutedForeground }]}>Date</Text>
                  <Text style={[styles.guardStatVal, { color: colors.foreground }]}>{rec.date}</Text>
                </View>
                <View style={[styles.guardStat, { backgroundColor: colors.accent, borderRadius: colors.radius }]}>
                  <Text style={[styles.guardStatLabel, { color: colors.accentForeground }]}>Locked</Text>
                  <Text style={[styles.guardStatVal, { color: colors.accentForeground }]}>{rec.lockedAt ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(rec.lockedAt)) : "—"}</Text>
                </View>
              </View>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 16, padding: 20 },
  eyebrow: { fontFamily: "Inter_700Bold", fontSize: 12, letterSpacing: 0.8, textTransform: "uppercase" },
  title: { fontFamily: "Inter_700Bold", fontSize: 34, marginTop: -6 },
  successBanner: { alignItems: "center", flexDirection: "row", gap: 8, padding: 12 },
  successBannerText: { fontFamily: "Inter_700Bold", fontSize: 13, flex: 1 },
  dayTotalCard: { borderWidth: 1, gap: 12, padding: 16 },
  dayTotalLabel: { fontFamily: "Inter_700Bold", fontSize: 11, letterSpacing: 0.8, textTransform: "uppercase" },
  dayTotalRow: { flexDirection: "row", alignItems: "stretch", gap: 0 },
  dayShiftCol: { flex: 1, alignItems: "center", gap: 4, padding: 12 },
  dayShiftTitle: { fontFamily: "Inter_600SemiBold", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 },
  dayShiftDollar: { fontFamily: "Inter_700Bold", fontSize: 20 },
  dayShiftSub: { fontFamily: "Inter_400Regular", fontSize: 11, textAlign: "center" },
  dayDivider: { width: 1, marginVertical: 8 },
  segmentRow: { flexDirection: "row", gap: 10 },
  segmentButton: { alignItems: "center", flex: 1, paddingVertical: 12 },
  segmentText: { fontFamily: "Inter_700Bold", fontSize: 14 },
  summaryCard: { gap: 0, overflow: "hidden" },
  summaryRow: { flexDirection: "row", padding: 20 },
  summaryItem: { flex: 1, alignItems: "center" },
  summaryLabel: { fontFamily: "Inter_600SemiBold", fontSize: 13, opacity: 0.85, textTransform: "uppercase", letterSpacing: 0.5 },
  summaryBig: { fontFamily: "Inter_700Bold", fontSize: 36, marginTop: 2 },
  divider: { opacity: 0.3, width: 1, marginHorizontal: 8 },
  summaryFooter: { borderTopWidth: 1, opacity: 0.75, padding: 12 },
  summaryFootnote: { fontFamily: "Inter_500Medium", fontSize: 13, textAlign: "center" },
  sectionHeader: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginTop: 4 },
  sectionTitle: { fontFamily: "Inter_700Bold", fontSize: 22 },
  badge: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  badgeText: { fontFamily: "Inter_700Bold", fontSize: 12 },
  gameCard: { borderWidth: 1, flexDirection: "row", gap: 12, padding: 14, alignItems: "center", marginBottom: 10 },
  gameInfo: { flex: 1, gap: 3 },
  gameName: { fontFamily: "Inter_700Bold", fontSize: 15 },
  gameMeta: { fontFamily: "Inter_400Regular", fontSize: 12 },
  gameNumbers: { flexDirection: "row", gap: 8 },
  qtyBox: { alignItems: "center", padding: 10, minWidth: 56 },
  qtyLabel: { fontFamily: "Inter_600SemiBold", fontSize: 11, textTransform: "uppercase" },
  qtyValue: { fontFamily: "Inter_700Bold", fontSize: 20 },
  dollarBox: { alignItems: "center", padding: 10, minWidth: 70 },
  dollarLabel: { fontFamily: "Inter_600SemiBold", fontSize: 11, textTransform: "uppercase" },
  dollarValue: { fontFamily: "Inter_700Bold", fontSize: 18 },
  empty: { alignItems: "center", borderWidth: 1, gap: 8, padding: 28 },
  emptyTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  emptyText: { fontFamily: "Inter_400Regular", fontSize: 14, textAlign: "center" },
  notice: { flexDirection: "row", gap: 10, padding: 14 },
  noticeText: { flex: 1, fontFamily: "Inter_500Medium", fontSize: 13, lineHeight: 18 },
  guardCard: { borderWidth: 1, gap: 10, padding: 14, marginBottom: 10 },
  guardHeader: { alignItems: "center", flexDirection: "row", gap: 10 },
  guardLockPill: { alignItems: "center", borderRadius: 999, flexDirection: "row", gap: 4, paddingHorizontal: 8, paddingVertical: 3 },
  guardLockText: { fontFamily: "Inter_700Bold", fontSize: 12 },
  guardDate: { fontFamily: "Inter_400Regular", fontSize: 12 },
  guardStats: { flexDirection: "row", gap: 8 },
  guardStat: { alignItems: "center", flex: 1, padding: 10 },
  guardStatLabel: { fontFamily: "Inter_600SemiBold", fontSize: 11, textTransform: "uppercase" },
  guardStatVal: { fontFamily: "Inter_700Bold", fontSize: 20 },
  guardStatValBig: { fontFamily: "Inter_700Bold", fontSize: 22 },
});

const tabletStyles = StyleSheet.create({
  content: { padding: 32, gap: 22 },
  eyebrow: { fontSize: 14 },
  title: { fontSize: 44 },
  segmentButton: { paddingVertical: 18 },
  segmentText: { fontSize: 18 },
  summaryLabel: { fontSize: 15 },
  summaryBig: { fontSize: 52 },
  summaryFootnote: { fontSize: 15 },
  sectionTitle: { fontSize: 26 },
  gameGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  gameCard: { width: "48%", marginBottom: 0 },
  gameName: { fontSize: 17 },
  gameMeta: { fontSize: 14 },
  qtyValue: { fontSize: 26 },
  dollarValue: { fontSize: 22 },
  emptyTitle: { fontSize: 22 },
  emptyText: { fontSize: 16 },
  noticeText: { fontSize: 15, lineHeight: 22 },
});
