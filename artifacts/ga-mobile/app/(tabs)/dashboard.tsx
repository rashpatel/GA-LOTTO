import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import * as Print from "expo-print";
import { getPrinterIp } from "@/utils/managerPrinter";
import React, { useMemo, useRef, useState, useEffect } from "react";
import { ActivityIndicator, Keyboard, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";
import { useInventory } from "@/contexts/InventoryContext";
import { useStoreState } from "@/contexts/StateContext";
import { useTickets, calcSale } from "@/contexts/TicketContext";
import { useLogicGuard } from "@/contexts/LogicGuardContext";
import { useTrial } from "@/contexts/TrialContext";
import { usePin } from "@/contexts/PinContext";
import { localDateStr } from "@/utils/dateUtils";
import { buildShiftReport, buildShiftEmailBody, buildBundleReport, buildBundleEmailBody } from "@/utils/reportGenerator";
import type { BundleBook } from "@/utils/reportGenerator";
import { getEmailConfig } from "@/utils/managerEmail";
import { sendEmailJS } from "@/utils/emailjsClient";
import { runOTACheck, getUpdateLog, type UpdateLogEntry } from "@/utils/updateLog";
import { useCashReconc } from "@/contexts/CashReconcContext";
import { clearInvoiceHistory } from "@/utils/invoiceHistory";

type TableRow = {
  id: string;
  idx: number;
  lid: string;
  lname: string;
  instId: string;
  lp: number;
  lbundle: number;
  timestamp: string;
  active: boolean;
  onTheFly: boolean;
  sold: boolean;
};

export default function DashboardScreen() {
  const colors = useColors();
  const { isTablet } = useIsTablet();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const { stateName } = useStoreState();
  const { inventory, floorBooks, stockroomBooks, soldBooks, clearInventory } = useInventory();
  const { books, currentShift, setCurrentShift, shiftSummary, updateBook, deleteBook, clearBooks } = useTickets();
  const { guardRecords, todayStr, isShiftLocked, clearGuard } = useLogicGuard();
  const { clearAll: clearCash } = useCashReconc();
  const { isUnlocked, daysRemaining } = useTrial();
  const [salesEdit, setSalesEdit] = useState<typeof books[0] | null>(null);
  const [seShift, setSeShift] = useState<1|2>(1);
  const [seLastNo, setSeLastNo] = useState("");
  const [seNewNo, setSeNewNo] = useState("");
  const [seSaving, setSeSaving] = useState(false);
  const [seConfirmDelete, setSeConfirmDelete] = useState(false);

  const [dashStatus, setDashStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [sendingEmail, setSendingEmail] = useState<1|2|null>(null);
  const [printing, setPrinting] = useState<1|2|null>(null);

  const [previewShift, setPreviewShift] = useState<1|2|null>(null);
  const [bundlePrinting, setBundlePrinting] = useState(false);
  const [bundleEmailing, setBundleEmailing] = useState(false);
  const { pin: managerPin } = usePin();
  const [resetting, setResetting] = useState(false);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [resetPinEntry, setResetPinEntry] = useState(false);
  const [resetPinValue, setResetPinValue] = useState("");
  const [resetPinError, setResetPinError] = useState(false);
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── OTA Update card state ──
  const [otaLog, setOtaLog] = useState<UpdateLogEntry[]>([]);
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaPhase, setOtaPhase] = useState<"checking" | "downloading">("checking");
  const [otaStatus, setOtaStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { getUpdateLog().then(setOtaLog); }, []);

  const doOTACheck = async () => {
    setOtaChecking(true);
    setOtaPhase("checking");
    setOtaStatus(null);
    const safetyTimer = setTimeout(() => {
      setOtaChecking(false);
      setOtaPhase("checking");
      setOtaStatus({ ok: false, text: "Taking too long — close and reopen the app. The update will apply automatically." });
    }, 40000);
    const pollTimer = setInterval(async () => {
      const log = await getUpdateLog();
      if (log[0]?.event === "update_found") setOtaPhase("downloading");
    }, 800);
    let checkError: unknown = null;
    try {
      await runOTACheck();
    } catch (err) {
      checkError = err;
    } finally {
      clearInterval(pollTimer);
      clearTimeout(safetyTimer);
      setOtaChecking(false);
      setOtaPhase("checking");
    }
    const updated = await getUpdateLog();
    setOtaLog(updated);
    const top = updated[0];
    if (checkError !== null) {
      const msg = checkError instanceof Error ? checkError.message : String(checkError);
      setOtaStatus({ ok: false, text: msg });
    } else if (top?.event === "no_update") {
      // Use the log detail when present (e.g. "OTA updates not enabled in this build.")
      // so a disabled-OTA build is not mislabeled as generically up to date.
      setOtaStatus({ ok: !top.detail, text: top.detail ?? "Already up to date." });
    }
  };

  const showDashStatus = (ok: boolean, msg: string) => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
    setDashStatus({ ok, msg });
    statusTimer.current = setTimeout(() => setDashStatus(null), 3500);
  };

  const doResetAllData = async () => {
    setResetting(true);
    try {
      await clearBooks();
      await clearInventory();
      await clearGuard();
      await clearCash();
      await clearInvoiceHistory();
      await setCurrentShift(1);
      setResetConfirm(false);
      setResetPinEntry(false);
      setResetPinValue("");
      setResetPinError(false);
      showDashStatus(true, "All data cleared. App is fresh.");
    } catch {
      showDashStatus(false, "Reset failed — try again.");
    } finally {
      setResetting(false);
    }
  };

  const submitResetPin = () => {
    if (resetPinValue === managerPin) {
      setResetPinError(false);
      doResetAllData();
    } else {
      setResetPinError(true);
      setResetPinValue("");
    }
  };

  const doEmailShift = async (shift: 1|2) => {
    setSendingEmail(shift);
    try {
      const cfg = await getEmailConfig();
      const to = cfg.to?.trim();
      if (!to) { showDashStatus(false, "No email set — add it in Settings."); return; }
      const lockedRecord = guardRecords
        .filter(r => r.shift === shift)
        .sort((a, b) => new Date(b.lockedAt).getTime() - new Date(a.lockedAt).getTime())[0];
      const reportDate = lockedRecord?.date ?? todayStr;
      const subject = `GA Scratch — Shift ${shift} Report — ${reportDate}`;
      const message = buildShiftEmailBody({ date: reportDate, shift, books, lockedAt: lockedRecord?.lockedAt });
      await sendEmailJS({ to_email: to, subject, message });
      showDashStatus(true, `✓ Report emailed to ${to}`);
    } catch (err) {
      showDashStatus(false, err instanceof Error ? err.message : "Could not send email.");
    } finally {
      setSendingEmail(null);
    }
  };

  const doPrintShift = async (shift: 1|2) => {
    setPrinting(shift);
    try {
      const html = buildShiftReport({ date: todayStr, shift, books });
      if (Platform.OS === "web") {
        const w = window.open("", "_blank");
        if (w) { w.document.write(html); w.document.close(); w.print(); }
      } else {
        const printerIp = await getPrinterIp();
        const opts: Print.PrintOptions = { html };
        if (printerIp && Platform.OS === "ios") {
          opts.printerUrl = `ipp://${printerIp}/ipp/print`;
        }
        await Print.printAsync(opts);
      }
    } catch (err) {
      showDashStatus(false, err instanceof Error ? err.message : "Could not print.");
    } finally {
      setPrinting(null);
    }
  };


  const doPrintBundle = async () => {
    setBundlePrinting(true);
    try {
      const html = buildBundleReport({ date: todayStr, stateName, books: bundleBooks });
      if (Platform.OS === "web") {
        const w = window.open("", "_blank");
        if (w) { w.document.write(html); w.document.close(); w.print(); }
      } else {
        const printerIp = await getPrinterIp();
        const opts: Print.PrintOptions = { html };
        if (printerIp && Platform.OS === "ios") opts.printerUrl = `ipp://${printerIp}/ipp/print`;
        await Print.printAsync(opts);
      }
    } catch (err) {
      showDashStatus(false, err instanceof Error ? err.message : "Could not print.");
    } finally {
      setBundlePrinting(false);
    }
  };

  const doEmailBundle = async () => {
    setBundleEmailing(true);
    try {
      const cfg = await getEmailConfig();
      const to = cfg.to?.trim();
      if (!to) { showDashStatus(false, "No email set — add it in Settings."); return; }
      const subject = `${stateName} Scratch — Bundle Inventory Report — ${todayStr}`;
      const message = buildBundleEmailBody({ date: todayStr, stateName, books: bundleBooks });
      await sendEmailJS({ to_email: to, subject, message });
      showDashStatus(true, `✓ Bundle report emailed to ${to}`);
    } catch (err) {
      showDashStatus(false, err instanceof Error ? err.message : "Could not send email.");
    } finally {
      setBundleEmailing(false);
    }
  };

  const openSalesEdit = (b: typeof books[0]) => {
    setSalesEdit(b);
    setSeShift(b.shift);
    setSeLastNo(String(b.startSerial).padStart(3, "0"));
    setSeNewNo(String(b.endSerial).padStart(3, "0"));
    setSeSaving(false);
    setSeConfirmDelete(false);
  };

  const s1 = shiftSummary(1, todayStr);
  const s2 = shiftSummary(2, todayStr);
  const shift1Locked = isShiftLocked(1);
  const shift2Locked = isShiftLocked(2);

  // Totals from Books table (not Logic Guard — Logic Guard only stores date+shift now)
  const todayTotal = useMemo(() => {
    let dollars = 0, qty = 0, bookCount = 0;
    for (const b of books) {
      if (localDateStr(b.scannedAt) !== todayStr) continue;
      const q = b.endSerial - b.startSerial;
      if (q >= 0) { qty += q; dollars += q * b.lprice; }
      bookCount++;
    }
    return { dollars, qty, books: bookCount };
  }, [books, todayStr]);

  const shiftDollars = s1.totalDollars + s2.totalDollars;
  const shiftQty = s1.totalQtySold + s2.totalQtySold;
  const shiftBooks = s1.totalBooks + s2.totalBooks;

  const floorDollars = useMemo(() => floorBooks.reduce((sum, b) => sum + b.lbundle * b.lprice, 0), [floorBooks]);
  const stockroomDollars = useMemo(() => stockroomBooks.reduce((sum, b) => sum + b.lbundle * b.lprice, 0), [stockroomBooks]);

  type BundleGroup = { lid: string; lname: string; lprice: number; lbundle: number; books: { instId: string; lastNo: number }[] };
  const bundleGroups = useMemo((): BundleGroup[] => {
    const active = [...floorBooks, ...stockroomBooks];
    const map = new Map<string, BundleGroup>();
    const order: string[] = [];
    for (const e of active) {
      const g = map.get(e.lid);
      if (g) {
        g.books.push({ instId: e.instId, lastNo: e.lastNo });
      } else {
        map.set(e.lid, { lid: e.lid, lname: e.lname, lprice: e.lprice, lbundle: e.lbundle, books: [{ instId: e.instId, lastNo: e.lastNo }] });
        order.push(e.lid);
      }
    }
    return order.map(lid => map.get(lid)!).sort((a, b) => b.lprice - a.lprice || a.lid.localeCompare(b.lid));
  }, [floorBooks, stockroomBooks]);

  const bundleBooks = useMemo((): BundleBook[] =>
    bundleGroups.flatMap(g => g.books.map(b => ({ lid: g.lid, lname: g.lname, lprice: g.lprice, lbundle: g.lbundle, instId: b.instId }))),
    [bundleGroups]
  );

  const tableData: TableRow[] = useMemo(() =>
    [...inventory]
      .sort((a, b) => a.lid.localeCompare(b.lid) || a.instId.localeCompare(b.instId))
      .map((e, idx) => {
        const d = e.addedAt ? new Date(e.addedAt) : null;
        const ts = d && !isNaN(d.getTime())
          ? `${d.getMonth()+1}/${d.getDate()}/${d.getFullYear()} ${d.getHours()}:${String(d.getMinutes()).padStart(2,"0")}`
          : "";
        return {
          id: e.id,
          idx: idx + 1,
          lid: e.lid,
          lname: e.lname,
          instId: e.instId,
          lp: e.lprice,
          lbundle: e.lbundle,
          timestamp: ts,
          active: e.active,
          onTheFly: e.onTheFly,
          sold: e.sold,
        };
      }),
  [inventory]);

  const fs: Partial<typeof tabletStyles> = isTablet ? tabletStyles : {};

  return (
    <>
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: Platform.OS === "web" ? 87 : 20, paddingBottom: 110 + insets.bottom },
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 2 }}>
        <View>
          <Text style={[styles.eyebrow, fs.eyebrow, { color: colors.primary }]}>Overview</Text>
          <Text style={[styles.title, fs.title, { color: colors.foreground }]}>Switchboard</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.secondary, borderRadius: colors.radius, paddingHorizontal: 12, paddingVertical: 8 }}>
            <Feather name="calendar" size={15} color={colors.secondaryForeground} />
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.secondaryForeground }}>{todayStr}</Text>
          </View>
          <Pressable
            onPress={() => router.push("/(tabs)/settings")}
            style={({ pressed }) => ({ backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 8, opacity: pressed ? 0.7 : 1 })}
          >
            <Feather name="settings" size={18} color={colors.secondaryForeground} />
          </Pressable>
        </View>
      </View>

      {/* ── Status toast ── */}
      {dashStatus && (
        <View style={{ backgroundColor: dashStatus.ok ? "#dcfce7" : "#fee2e2", borderRadius: colors.radius, padding: 12, marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Feather name={dashStatus.ok ? "check-circle" : "alert-circle"} size={16} color={dashStatus.ok ? "#16a34a" : "#dc2626"} />
          <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: dashStatus.ok ? "#16a34a" : "#dc2626", flex: 1 }}>{dashStatus.msg}</Text>
        </View>
      )}

      {/* ── START SHIFT button ── */}
      <Pressable
        onPress={() => router.replace("/(tabs)")}
        style={({ pressed }) => ({
          backgroundColor: colors.primary,
          borderRadius: colors.radius,
          paddingVertical: isTablet ? 20 : 16,
          paddingHorizontal: 24,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
          marginBottom: 10,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <Feather name="play-circle" size={isTablet ? 28 : 22} color={colors.primaryForeground} />
        <Text style={{ fontFamily: "Inter_700Bold", fontSize: isTablet ? 20 : 16, color: colors.primaryForeground }}>
          Start Shift
        </Text>
      </Pressable>

      {/* ── Today's totals banner ── */}
      <View style={[styles.bannerRow, { gap: 10 }]}>
        <View style={[styles.bannerCard, { backgroundColor: colors.primary, borderRadius: colors.radius, flex: 1 }]}>
          <Text style={[styles.bannerLabel, { color: colors.primaryForeground }]}>Today Sales</Text>
          <Text style={[styles.bannerBig, fs.bannerBig, { color: colors.primaryForeground }]}>${todayTotal.dollars.toFixed(0)}</Text>
          <Text style={[styles.bannerSub, { color: colors.primaryForeground }]}>Qty {todayTotal.qty}</Text>
        </View>
        <View style={[styles.bannerCard, { backgroundColor: colors.accent, borderRadius: colors.radius, flex: 1 }]}>
          <Text style={[styles.bannerLabel, { color: colors.accentForeground }]}>Current Shift {currentShift}</Text>
          <Text style={[styles.bannerBig, fs.bannerBig, { color: colors.accentForeground }]}>${shiftDollars.toFixed(0)}</Text>
          <Text style={[styles.bannerSub, { color: colors.accentForeground }]}>Qty {shiftQty} · {shiftBooks} books</Text>
        </View>
      </View>

      {/* ── Shift status ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>Shift Status</Text>
        <View style={styles.shiftRow}>
          {([1, 2] as const).map(sh => {
            const locked = sh === 1 ? shift1Locked : shift2Locked;
            const summary = sh === 1 ? s1 : s2;
            return (
              <View key={sh} style={[styles.shiftBox, { backgroundColor: locked ? colors.secondary : colors.background, borderColor: colors.border, borderRadius: colors.radius }]}>
                <View style={styles.shiftBoxTop}>
                  <Text style={[styles.shiftLabel, { color: colors.foreground }]}>Shift {sh}</Text>
                  <View style={[styles.shiftBadge, { backgroundColor: locked ? colors.destructive : colors.primary, borderRadius: 6 }]}>
                    <Text style={[styles.shiftBadgeText, { color: "#fff" }]}>{locked ? "LOCKED" : sh === currentShift ? "ACTIVE" : "OPEN"}</Text>
                  </View>
                </View>
                <Text style={[styles.shiftStat, { color: colors.foreground }]}>${summary.totalDollars.toFixed(0)}</Text>
                <Text style={[styles.shiftStatSub, { color: colors.mutedForeground }]}>Qty {summary.totalQtySold} · {summary.totalBooks} books</Text>
                <View style={{ flexDirection: "row", gap: 6, marginTop: 8 }}>
                  <Pressable
                    onPress={() => doEmailShift(sh)}
                    disabled={sendingEmail === sh}
                    style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 7, opacity: (pressed || sendingEmail === sh) ? 0.7 : 1 })}
                  >
                    <Feather name="mail" size={14} color={colors.primaryForeground} />
                    <Text style={{ fontFamily: "Inter_700Bold", fontSize: 12, color: colors.primaryForeground }}>{sendingEmail === sh ? "Sending…" : "Email"}</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setPreviewShift(sh)}
                    style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: colors.accent, borderRadius: colors.radius, paddingVertical: 7, opacity: pressed ? 0.7 : 1 })}
                  >
                    <Feather name="eye" size={14} color={colors.accentForeground} />
                    <Text style={{ fontFamily: "Inter_700Bold", fontSize: 12, color: colors.accentForeground }}>Preview</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      </View>

      {/* ── Inventory summary ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>Inventory Summary</Text>
        <View style={styles.invRow}>
          <View style={[styles.invBox, { backgroundColor: colors.background, borderColor: colors.border, borderRadius: colors.radius }]}>
            <Feather name="layers" size={isTablet ? 26 : 20} color={colors.primary} />
            <Text style={[styles.invCount, fs.invCount, { color: colors.primary }]}>{floorBooks.length}</Text>
            <Text style={[styles.invDollars, { color: colors.primary }]}>${Math.round(floorDollars).toLocaleString()}</Text>
            <Text style={[styles.invLabel, { color: colors.mutedForeground }]}>Floor</Text>
          </View>
          <View style={[styles.invBox, { backgroundColor: colors.background, borderColor: colors.border, borderRadius: colors.radius }]}>
            <Feather name="archive" size={isTablet ? 26 : 20} color={colors.accent} />
            <Text style={[styles.invCount, fs.invCount, { color: colors.accent }]}>{stockroomBooks.length}</Text>
            <Text style={[styles.invDollars, { color: colors.accent }]}>${Math.round(stockroomDollars).toLocaleString()}</Text>
            <Text style={[styles.invLabel, { color: colors.mutedForeground }]}>Stockroom</Text>
          </View>
          <View style={[styles.invBox, { backgroundColor: colors.background, borderColor: colors.border, borderRadius: colors.radius }]}>
            <Feather name="check-circle" size={isTablet ? 26 : 20} color={colors.destructive} />
            <Text style={[styles.invCount, fs.invCount, { color: colors.destructive }]}>{soldBooks.length}</Text>
            <Text style={[styles.invDollars, { color: colors.mutedForeground }]}>—</Text>
            <Text style={[styles.invLabel, { color: colors.mutedForeground }]}>Sold Out</Text>
          </View>
        </View>
      </View>

      {/* ── Bundle Inventory Report ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>Bundle Inventory Report</Text>
        {bundleGroups.length === 0 ? (
          <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: colors.mutedForeground, paddingVertical: 4 }}>No active inventory.</Text>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View>
              <View style={[styles.tblRow, { backgroundColor: colors.primary }]}>
                {(["NO", "Game #", "Game Name", "Book #", "$/Book"] as const).map((h, idx) => (
                  <Text key={h} style={[styles.tblHead, { color: colors.primaryForeground, width: [35, 60, 175, 80, 80][idx] }]} numberOfLines={1}>{h}</Text>
                ))}
              </View>
              {bundleGroups.map(game => {
                const gameTotal = game.books.reduce((s, b) => s + (game.lbundle - b.lastNo) * game.lprice, 0);
                return (
                  <React.Fragment key={game.lid}>
                    {game.books.map((book, i) => {
                      const remaining = (game.lbundle - book.lastNo) * game.lprice;
                      return (
                        <View key={book.instId} style={[styles.tblRow, { backgroundColor: i % 2 === 0 ? colors.card : colors.secondary }]}>
                          <Text style={[styles.tblCell, { color: colors.mutedForeground, width: 35 }]} numberOfLines={1}>{i + 1}</Text>
                          <Text style={[styles.tblCell, { color: colors.foreground, width: 60 }]} numberOfLines={1}>{game.lid}</Text>
                          <Text style={[styles.tblCell, { color: colors.foreground, width: 175 }]} numberOfLines={1}>{game.lname}</Text>
                          <Text style={[styles.tblCell, { color: colors.foreground, width: 80 }]} numberOfLines={1}>{book.instId}</Text>
                          <Text style={[styles.tblCell, { color: book.lastNo > 0 ? colors.destructive : colors.primary, fontFamily: "Inter_700Bold", width: 80 }]} numberOfLines={1}>${Math.round(remaining).toLocaleString()}</Text>
                        </View>
                      );
                    })}
                    <View style={[styles.tblRow, { backgroundColor: "#dbeafe" }]}>
                      <Text style={[styles.tblCell, { color: "#1e40af", fontFamily: "Inter_700Bold", width: 270 }]} numberOfLines={1}>  BUNDLE TOTAL</Text>
                      <Text style={[styles.tblCell, { color: "#1e40af", fontFamily: "Inter_700Bold", width: 80 }]} numberOfLines={1}>{game.books.length} bks</Text>
                      <Text style={[styles.tblCell, { color: "#1e40af", fontFamily: "Inter_700Bold", width: 80 }]} numberOfLines={1}>${Math.round(gameTotal).toLocaleString()}</Text>
                    </View>
                  </React.Fragment>
                );
              })}
              <View style={[styles.tblRow, { backgroundColor: colors.primary + "33" }]}>
                <Text style={[styles.tblCell, { color: colors.primary, fontFamily: "Inter_700Bold", width: 270 }]} numberOfLines={1}>  TOTAL BUNDLE</Text>
                <Text style={[styles.tblCell, { color: colors.primary, fontFamily: "Inter_700Bold", width: 80 }]} numberOfLines={1}>{bundleGroups.reduce((s, g) => s + g.books.length, 0)} bks</Text>
                <Text style={[styles.tblCell, { color: colors.primary, fontFamily: "Inter_700Bold", width: 80 }]} numberOfLines={1}>${Math.round(bundleGroups.reduce((s, g) => s + g.books.reduce((bs, b) => bs + (g.lbundle - b.lastNo) * g.lprice, 0), 0)).toLocaleString()}</Text>
              </View>
            </View>
          </ScrollView>
        )}
        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
          <Pressable
            onPress={doPrintBundle}
            disabled={bundlePrinting}
            style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 9, opacity: (pressed || bundlePrinting) ? 0.7 : 1 })}
          >
            <Feather name="printer" size={14} color={colors.primaryForeground} />
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.primaryForeground }}>{bundlePrinting ? "Printing…" : "Print Report"}</Text>
          </Pressable>
          <Pressable
            onPress={doEmailBundle}
            disabled={bundleEmailing}
            style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: colors.accent, borderRadius: colors.radius, paddingVertical: 9, opacity: (pressed || bundleEmailing) ? 0.7 : 1 })}
          >
            <Feather name="mail" size={14} color={colors.accentForeground} />
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.accentForeground }}>{bundleEmailing ? "Sending…" : "Email Report"}</Text>
          </Pressable>
        </View>
      </View>

      {/* ── Quick nav ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>Quick Navigation</Text>
        <View style={styles.navGrid}>
          {[
            { label: "Start Shift", icon: "play-circle" as const, route: "/(tabs)" as const },
            { label: "Inventory", icon: "archive" as const, route: "/(tabs)/inventory" as const },
            { label: "History", icon: "clock" as const, route: "/(tabs)/history" as const },
            { label: "Totals", icon: "bar-chart-2" as const, route: "/(tabs)/stats" as const },
          ].map(item => (
            <Pressable
              key={item.label}
              onPress={() => router.push(item.route)}
              style={[styles.navBtn, { backgroundColor: colors.primary, borderRadius: colors.radius }]}
            >
              <Feather name={item.icon} size={isTablet ? 28 : 22} color={colors.primaryForeground} />
              <Text style={[styles.navBtnText, fs.navBtnText, { color: colors.primaryForeground }]}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* ── Dashboard Update card ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
          <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>App Update</Text>
          {otaChecking && (
            <ActivityIndicator size="small" color={colors.primary} />
          )}
        </View>
        {/* Status feedback */}
        {otaStatus && (
          <View style={{ borderRadius: 8, padding: 10, backgroundColor: otaStatus.ok ? "#dcfce7" : "#fee2e2", marginBottom: 4 }}>
            <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: otaStatus.ok ? "#15803d" : "#b91c1c" }}>
              {otaStatus.ok ? "✓ " : "✗ "}{otaStatus.text}
            </Text>
          </View>
        )}
        {/* Check button */}
        <Pressable
          onPress={doOTACheck}
          disabled={otaChecking}
          style={({ pressed }) => ({
            flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10,
            backgroundColor: colors.primary, borderRadius: colors.radius,
            paddingVertical: 12, opacity: (pressed || otaChecking) ? 0.7 : 1,
          })}
        >
          {otaChecking ? (
            <>
              <ActivityIndicator size="small" color={colors.primaryForeground} />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: colors.primaryForeground }}>
                {otaPhase === "downloading" ? "Downloading update… please wait" : "Checking for updates…"}
              </Text>
            </>
          ) : (
            <>
              <Feather name="refresh-cw" size={16} color={colors.primaryForeground} />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: colors.primaryForeground }}>Check for Updates</Text>
            </>
          )}
        </Pressable>
        {/* Update log entries */}
        {otaLog.length === 0 ? (
          <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: colors.mutedForeground }}>
            No update events yet — will populate after first check.
          </Text>
        ) : (
          otaLog.slice(0, 5).map((entry, i) => {
            const dotColor =
              entry.event === "error" ? colors.destructive :
              entry.event === "update_found" || entry.event === "downloaded" ? "#2563eb" :
              entry.event === "applied" ? colors.primary :
              entry.event === "no_update" ? colors.mutedForeground :
              colors.foreground;
            const label =
              entry.event === "checked" ? "🔍 Checked for update" :
              entry.event === "update_found" ? "📦 Update found" :
              entry.event === "downloaded" ? "⬇️ Downloaded" :
              entry.event === "applied" ? "✅ Applied & reloaded" :
              entry.event === "no_update" ? "✓ Already up to date" :
              "✗ Error";
            return (
              <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingVertical: 3, borderBottomWidth: i < Math.min(otaLog.length, 5) - 1 ? 1 : 0, borderBottomColor: colors.border }}>
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 12, color: dotColor }}>{label}</Text>
                  {entry.detail ? <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground }}>{entry.detail}</Text> : null}
                </View>
                <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground, marginLeft: 8 }}>
                  {new Date(entry.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                </Text>
              </View>
            );
          })
        )}
      </View>

      {/* ── INVENTORY table (MS-Access style) ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>
          INVENTORY Table ({inventory.length} records)
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            {/* Header — matches Access: ID Lid Lname INSTid Lpri L Timestamp Active OnTheFly SOLD */}
            <View style={[styles.tblRow, { backgroundColor: colors.primary }]}>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 40 }]} numberOfLines={1}>ID</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 60 }]} numberOfLines={1}>Lid</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 180 }]} numberOfLines={1}>Lname</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 68 }]} numberOfLines={1}>INSTid</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 44 }]} numberOfLines={1}>Lpri</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 36 }]} numberOfLines={1}>L</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 130 }]} numberOfLines={1}>Timestamp</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 58 }]} numberOfLines={1}>Active</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 62 }]} numberOfLines={1}>OnTheFly</Text>
              <Text style={[styles.tblHead, { color: colors.primaryForeground, width: 50 }]} numberOfLines={1}>SOLD</Text>
            </View>
            {/* Rows */}
            {tableData.map((row, i) => {
              const chk = (val: boolean) => (
                <Feather
                  name={val ? "check-square" : "square"}
                  size={16}
                  color={val ? colors.primary : colors.mutedForeground}
                />
              );
              return (
                <View key={row.id} style={[styles.tblRow, { backgroundColor: i % 2 === 0 ? colors.card : colors.secondary }]}>
                  <Text style={[styles.tblCell, { color: colors.mutedForeground, width: 40 }]} numberOfLines={1}>{row.idx}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 60 }]} numberOfLines={1}>{row.lid}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 180 }]} numberOfLines={1}>{row.lname}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 68 }]} numberOfLines={1}>{row.instId}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 44 }]} numberOfLines={1}>${row.lp}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 36 }]} numberOfLines={1}>{row.lbundle}</Text>
                  <Text style={[styles.tblCell, { color: colors.mutedForeground, width: 130, fontSize: 10 }]} numberOfLines={1}>{row.timestamp}</Text>
                  <View style={[styles.tblChk, { width: 58 }]}>{chk(row.active)}</View>
                  <View style={[styles.tblChk, { width: 62 }]}>{chk(row.onTheFly)}</View>
                  <View style={[styles.tblChk, { width: 50 }]}>{chk(row.sold)}</View>
                </View>
              );
            })}
            {tableData.length === 0 && (
              <View style={{ padding: 16 }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular" }}>(No inventory records)</Text>
              </View>
            )}
          </View>
        </ScrollView>
      </View>

      {/* ── SCRATCHNO / Sales Table (MS-Access style) ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>
          ScratchNo Table ({books.length} records)
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            <View style={[styles.tblRow, { backgroundColor: colors.primary }]}>
              {[
                { label: "DATE2DAY", w: 130 },
                { label: "SHIFT",    w: 50  },
                { label: "INSTid",   w: 70  },
                { label: "GameNO",   w: 66  },
                { label: "Lname",    w: 180 },
                { label: "Lprice",   w: 55  },
                { label: "Lbundle",  w: 60  },
                { label: "LastNo",   w: 60  },
                { label: "NewNo",    w: 60  },
                { label: "QtySold",  w: 60  },
                { label: "Dollars",  w: 70  },
              ].map(h => (
                <Text key={h.label} style={[styles.tblHead, { color: colors.primaryForeground, width: h.w }]} numberOfLines={1}>{h.label}</Text>
              ))}
            </View>
            {[...books].reverse().map((b, i) => {
              const qty = Math.max(0, b.endSerial - b.startSerial);
              const dollars = qty * b.lprice;
              const d = new Date(b.scannedAt);
              const dateStr = isNaN(d.getTime()) ? b.scannedAt : `${d.getMonth()+1}/${d.getDate()}/${d.getFullYear()} ${d.getHours()}:${String(d.getMinutes()).padStart(2,"0")}`;
              return (
                <Pressable key={b.id} onPress={() => openSalesEdit(b)} style={({ pressed }) => [styles.tblRow, { backgroundColor: pressed ? colors.primary + "22" : i % 2 === 0 ? colors.card : colors.secondary }]}>
                  <Text style={[styles.tblCell, { color: colors.mutedForeground, width: 130, fontSize: 10 }]} numberOfLines={1}>{dateStr}</Text>
                  <Text style={[styles.tblCell, { color: colors.primary, fontFamily: "Inter_700Bold", width: 50 }]} numberOfLines={1}>{b.shift}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 70 }]} numberOfLines={1}>{b.instId}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 66 }]} numberOfLines={1}>{b.gameId}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 180 }]} numberOfLines={1}>{b.displayName}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 55 }]} numberOfLines={1}>${b.lprice}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 60 }]} numberOfLines={1}>{b.lbundle}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 60 }]} numberOfLines={1}>{String(b.startSerial).padStart(3,"0")}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 60 }]} numberOfLines={1}>{String(b.endSerial).padStart(3,"0")}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 60 }]} numberOfLines={1}>{qty}</Text>
                  <Text style={[styles.tblCell, { color: colors.foreground, width: 70 }]} numberOfLines={1}>${dollars.toFixed(0)}</Text>
                </Pressable>
              );
            })}
            {books.length === 0 && (
              <View style={{ padding: 16 }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: "Inter_400Regular" }}>(No sales records — tap a row to edit)</Text>
              </View>
            )}
          </View>
        </ScrollView>
      </View>

      {/* ── Sales Record Edit Modal ── */}
      <Modal visible={!!salesEdit} transparent animationType="fade" onRequestClose={() => setSalesEdit(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "center", alignItems: "center", padding: 20 }}>
          <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 18, width: "100%", maxWidth: 400, gap: 12 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 16, color: colors.foreground }}>Edit ScratchNo Record</Text>
              <Pressable onPress={() => setSalesEdit(null)} hitSlop={12}><Feather name="x" size={20} color={colors.mutedForeground} /></Pressable>
            </View>
            {salesEdit && (
              <>
                <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: colors.mutedForeground }}>{salesEdit.displayName}  ·  INSTid {salesEdit.instId}  ·  ${salesEdit.lprice}</Text>
                <View style={{ gap: 4 }}>
                  <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 12, color: colors.mutedForeground }}>Shift</Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    {([1,2] as const).map(s => (
                      <Pressable key={s} onPress={() => setSeShift(s)} style={{ flex: 1, backgroundColor: seShift===s ? colors.primary : colors.secondary, borderRadius: colors.radius, padding: 10, alignItems: "center" }}>
                        <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: seShift===s ? colors.primaryForeground : colors.secondaryForeground }}>Shift {s}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 12, color: colors.mutedForeground }}>LastNo (old)</Text>
                    <TextInput value={seLastNo} onChangeText={setSeLastNo} keyboardType="number-pad" maxLength={3}
                      style={{ borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, padding: 9, fontFamily: "Inter_700Bold", fontSize: 16, color: colors.foreground, textAlign: "center" }} />
                  </View>
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 12, color: colors.mutedForeground }}>NewNo (end)</Text>
                    <TextInput value={seNewNo} onChangeText={setSeNewNo} keyboardType="number-pad" maxLength={3}
                      style={{ borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius, padding: 9, fontFamily: "Inter_700Bold", fontSize: 16, color: colors.foreground, textAlign: "center" }} />
                  </View>
                </View>
                {(() => { const qty = Math.max(0, parseInt(seNewNo||"0") - parseInt(seLastNo||"0")); return (
                  <View style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 10, flexDirection: "row", justifyContent: "space-between" }}>
                    <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: colors.foreground }}>QtySold: <Text style={{ fontFamily: "Inter_700Bold" }}>{qty}</Text></Text>
                    <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.primary }}>Dollars: ${(qty * (salesEdit?.lprice ?? 0)).toFixed(0)}</Text>
                  </View>
                ); })()}
                {seConfirmDelete ? (
                  <View style={{ backgroundColor: colors.destructive + "18", borderRadius: colors.radius, padding: 12, gap: 8 }}>
                    <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: colors.destructive, textAlign: "center" }}>Delete this record?</Text>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Pressable onPress={() => setSeConfirmDelete(false)} style={{ flex: 1, backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 10, alignItems: "center" }}>
                        <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.secondaryForeground }}>No, Keep</Text>
                      </Pressable>
                      <Pressable onPress={async () => { await deleteBook(salesEdit!.id); setSalesEdit(null); setSeConfirmDelete(false); }}
                        style={{ flex: 1, backgroundColor: colors.destructive, borderRadius: colors.radius, padding: 10, alignItems: "center" }}>
                        <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>Yes, Delete</Text>
                      </Pressable>
                    </View>
                  </View>
                ) : (
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Pressable onPress={() => setSeConfirmDelete(true)} style={{ backgroundColor: colors.destructive, borderRadius: colors.radius, padding: 11, alignItems: "center", flex: 1 }}>
                      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>Delete</Text>
                    </Pressable>
                    <Pressable onPress={() => setSalesEdit(null)} style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 11, alignItems: "center", flex: 1 }}>
                      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.secondaryForeground }}>Cancel</Text>
                    </Pressable>
                    <Pressable disabled={seSaving} onPress={async () => {
                      const last = parseInt(seLastNo); const newno = parseInt(seNewNo);
                      if (isNaN(last) || isNaN(newno)) return;
                      setSeSaving(true);
                      try { await updateBook(salesEdit!.id, { shift: seShift, startSerial: last, endSerial: newno }); setSalesEdit(null); }
                      catch { /* silent */ }
                      finally { setSeSaving(false); }
                    }} style={{ backgroundColor: colors.primary, borderRadius: colors.radius, padding: 11, alignItems: "center", flex: 1 }}>
                      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.primaryForeground }}>{seSaving ? "Saving…" : "Save"}</Text>
                    </Pressable>
                  </View>
                )}
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* ── Logic Guard history ── */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.sectionTitle, fs.sectionTitle, { color: colors.foreground }]}>
          Logic Guard ({guardRecords.length} records)
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator>
          <View>
            <View style={[styles.tblRow, { backgroundColor: colors.primary }]}>
              {["Date", "Shift", "Locked At"].map(h => (
                <Text key={h} style={[styles.tblHead, { color: colors.primaryForeground, width: h === "Locked At" ? 160 : h === "Date" ? 110 : 70 }]} numberOfLines={1}>{h}</Text>
              ))}
            </View>
            {[...guardRecords].reverse().map((rec, i) => (
              <View key={rec.id} style={[styles.tblRow, { backgroundColor: i % 2 === 0 ? colors.card : colors.secondary }]}>
                <Text style={[styles.tblCell, { color: colors.foreground, width: 110 }]} numberOfLines={1}>{rec.date}</Text>
                <Text style={[styles.tblCell, { color: colors.primary, fontFamily: "Inter_700Bold", width: 70 }]} numberOfLines={1}>Shift {rec.shift}</Text>
                <Text style={[styles.tblCell, { color: colors.mutedForeground, width: 160 }]} numberOfLines={1}>{rec.lockedAt ? new Date(rec.lockedAt).toLocaleTimeString() : ""}</Text>
              </View>
            ))}
            {guardRecords.length === 0 && (
              <Text style={[styles.tblCell, { color: colors.mutedForeground, padding: 16 }]}>(No guard records)</Text>
            )}
          </View>
        </ScrollView>
      </View>
      {!isUnlocked && (
        <View style={{
          marginHorizontal: 16,
          marginBottom: 4,
          paddingVertical: 8,
          paddingHorizontal: 14,
          borderRadius: 10,
          backgroundColor: daysRemaining <= 7 ? "#7f1d1d" : "#1e3a5f",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 6,
        }}>
          <Text style={{ fontSize: 13, fontFamily: "Inter_600SemiBold", color: daysRemaining <= 7 ? "#fca5a5" : "#93c5fd" }}>
            {daysRemaining <= 7
              ? `⚠️  Only ${daysRemaining} day${daysRemaining === 1 ? "" : "s"} left in your free trial`
              : `🕐  Free trial: ${daysRemaining} days remaining`}
          </Text>
        </View>
      )}
      {isUnlocked && (
        <View style={{ alignItems: "center", paddingBottom: 4 }}>
          <Text style={{ fontSize: 12, fontFamily: "Inter_500Medium", color: "#22c55e" }}>✓ Licensed</Text>
        </View>
      )}
      <Text style={{ textAlign: "center", color: colors.mutedForeground, fontFamily: "Inter_400Regular", fontSize: 11, paddingTop: 8 }}>
        {stateName} Scratch Counter v1.3.0
      </Text>

      {/* ── Reset All Data ── */}
      <View style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, alignItems: "center", gap: 8 }}>
        <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 11, color: colors.mutedForeground, textTransform: "uppercase", letterSpacing: 1 }}>
          Reset Data
        </Text>
        {!resetConfirm ? (
          <>
            <Pressable
              onPress={() => { Keyboard.dismiss(); setResetConfirm(true); setResetPinEntry(false); setResetPinValue(""); setResetPinError(false); }}
              style={({ pressed }) => ({
                flexDirection: "row", alignItems: "center", gap: 8,
                backgroundColor: "#fee2e2", borderWidth: 1, borderColor: "#fca5a5",
                borderRadius: colors.radius, paddingHorizontal: 20, paddingVertical: 11,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <Feather name="trash-2" size={15} color="#dc2626" />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#dc2626" }}>Reset All Data</Text>
            </Pressable>
            <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground, textAlign: "center" }}>
              Clears all scan records, inventory & shift history
            </Text>
          </>
        ) : !resetPinEntry ? (
          <View style={{ backgroundColor: "#fee2e2", borderRadius: colors.radius, borderWidth: 1, borderColor: "#fca5a5", padding: 14, gap: 10, width: "100%", alignItems: "center" }}>
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#dc2626", textAlign: "center" }}>
              Delete ALL data? This cannot be undone.
            </Text>
            <View style={{ flexDirection: "row", gap: 10, width: "100%" }}>
              <Pressable
                onPress={() => setResetConfirm(false)}
                style={({ pressed }) => ({ flex: 1, backgroundColor: colors.secondary, borderRadius: colors.radius, paddingVertical: 11, alignItems: "center", opacity: pressed ? 0.75 : 1 })}
              >
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.secondaryForeground }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => { setResetPinEntry(true); setResetPinValue(""); setResetPinError(false); }}
                style={({ pressed }) => ({ flex: 1, backgroundColor: "#dc2626", borderRadius: colors.radius, paddingVertical: 11, alignItems: "center", opacity: pressed ? 0.75 : 1 })}
              >
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>Yes, Reset</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={{ backgroundColor: "#fee2e2", borderRadius: colors.radius, borderWidth: 1, borderColor: "#fca5a5", padding: 14, gap: 10, width: "100%", alignItems: "center" }}>
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#dc2626", textAlign: "center" }}>
              Enter manager PIN to confirm:
            </Text>
            <TextInput
              value={resetPinValue}
              onChangeText={t => { setResetPinValue(t); setResetPinError(false); }}
              onSubmitEditing={submitResetPin}
              placeholder="PIN"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={8}
              style={{ borderWidth: 1, borderColor: resetPinError ? "#dc2626" : colors.border, borderRadius: colors.radius, padding: 12, fontSize: 20, letterSpacing: 6, textAlign: "center", color: colors.foreground, backgroundColor: colors.card, width: "100%" }}
            />
            {resetPinError && <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: "#dc2626" }}>Wrong PIN. Try again.</Text>}
            <View style={{ flexDirection: "row", gap: 10, width: "100%" }}>
              <Pressable
                onPress={() => { setResetConfirm(false); setResetPinEntry(false); setResetPinValue(""); setResetPinError(false); }}
                style={({ pressed }) => ({ flex: 1, backgroundColor: colors.secondary, borderRadius: colors.radius, paddingVertical: 11, alignItems: "center", opacity: pressed ? 0.75 : 1 })}
              >
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.secondaryForeground }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={submitResetPin}
                disabled={resetting || resetPinValue.length === 0}
                style={({ pressed }) => ({ flex: 1, backgroundColor: "#dc2626", borderRadius: colors.radius, paddingVertical: 11, alignItems: "center", opacity: (pressed || resetting || resetPinValue.length === 0) ? 0.75 : 1 })}
              >
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>
                  {resetting ? "Resetting…" : "Confirm"}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </ScrollView>

    {/* ── Report Preview Modal ── */}
    {previewShift !== null && (() => {
      const sh = previewShift;
      const pv = shiftSummary(sh, todayStr);
      const shiftBooks = books
        .filter(b => b.shift === sh && b.scannedAt.slice(0, 10) === todayStr)
        .sort((a, b) => b.lprice - a.lprice || a.gameId.localeCompare(b.gameId));
      return (
        <Modal visible animationType="slide" onRequestClose={() => setPreviewShift(null)}>
          <View style={{ flex: 1, backgroundColor: colors.background }}>
            {/* Header */}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: colors.primary, paddingHorizontal: 18, paddingTop: insets.top + 12, paddingBottom: 14 }}>
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 18, color: "#fff" }}>Shift {sh} Report — {todayStr}</Text>
              <Pressable onPress={() => setPreviewShift(null)} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                <Feather name="x" size={24} color="#fff" />
              </Pressable>
            </View>

            {/* Summary boxes */}
            <View style={{ flexDirection: "row", gap: 10, padding: 14 }}>
              {[
                { label: "Total Sales", value: `$${Math.round(pv.totalDollars)}` },
                { label: "Tickets Sold", value: String(pv.totalQtySold) },
                { label: "Books Scanned", value: String(pv.totalBooks) },
              ].map(item => (
                <View key={item.label} style={{ flex: 1, backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 12, alignItems: "center" }}>
                  <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground, textTransform: "uppercase", letterSpacing: 0.5 }}>{item.label}</Text>
                  <Text style={{ fontFamily: "Inter_700Bold", fontSize: 22, color: colors.primary, marginTop: 2 }}>{item.value}</Text>
                </View>
              ))}
            </View>

            {/* Table */}
            <ScrollView horizontal showsHorizontalScrollIndicator style={{ flex: 1, marginHorizontal: 14 }}>
              <View>
                {/* Table header */}
                <View style={{ flexDirection: "row", backgroundColor: colors.primary, borderRadius: 6 }}>
                  {[
                    { label: "Game#", w: 70 },
                    { label: "Game Name", w: 180 },
                    { label: "Book#", w: 90 },
                    { label: "Price", w: 60 },
                    { label: "From", w: 55 },
                    { label: "To", w: 55 },
                    { label: "Sold", w: 55 },
                    { label: "Total", w: 70 },
                  ].map(col => (
                    <Text key={col.label} numberOfLines={1} style={{ fontFamily: "Inter_700Bold", fontSize: 10, color: "#fff", width: col.w, paddingHorizontal: 4, paddingVertical: 4 }}>{col.label}</Text>
                  ))}
                </View>
                {/* Table rows */}
                <ScrollView showsVerticalScrollIndicator style={{ maxHeight: 400 }}>
                  {shiftBooks.length === 0 && (
                    <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: colors.mutedForeground, padding: 16, textAlign: "center" }}>No records for Shift {sh} today</Text>
                  )}
                  {shiftBooks.map((b, i) => {
                    const qty = Math.max(0, b.endSerial - b.startSerial);
                    const total = qty * b.lprice;
                    return (
                      <View key={b.id} style={{ flexDirection: "row", backgroundColor: i % 2 === 0 ? colors.card : colors.background, borderBottomWidth: 0.5, borderBottomColor: colors.border }}>
                        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: colors.mutedForeground, width: 70, paddingHorizontal: 4, paddingVertical: 4 }}>{b.gameId}</Text>
                        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: colors.foreground, width: 180, paddingHorizontal: 4, paddingVertical: 4 }} numberOfLines={1}>{b.displayName.replace(/ \d{5}$/, "")}</Text>
                        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: colors.foreground, width: 90, paddingHorizontal: 4, paddingVertical: 4 }}>{b.instId}</Text>
                        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: colors.foreground, width: 60, paddingHorizontal: 4, paddingVertical: 4, textAlign: "center" }}>${b.lprice}</Text>
                        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: colors.foreground, width: 55, paddingHorizontal: 4, paddingVertical: 4, textAlign: "center" }}>{String(b.startSerial).padStart(3, "0")}</Text>
                        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: colors.foreground, width: 55, paddingHorizontal: 4, paddingVertical: 4, textAlign: "center" }}>{String(b.endSerial).padStart(3, "0")}</Text>
                        <Text style={{ fontFamily: "Inter_700Bold", fontSize: 10, color: colors.primary, width: 55, paddingHorizontal: 4, paddingVertical: 4, textAlign: "center" }}>{qty}</Text>
                        <Text style={{ fontFamily: "Inter_700Bold", fontSize: 10, color: colors.foreground, width: 70, paddingHorizontal: 4, paddingVertical: 4, textAlign: "right" }}>${Math.round(total)}</Text>
                      </View>
                    );
                  })}
                  {/* Total row */}
                  {shiftBooks.length > 0 && (
                    <View style={{ flexDirection: "row", backgroundColor: "#eff6ff", borderTopWidth: 2, borderTopColor: colors.primary }}>
                      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 10, color: colors.foreground, width: 510, paddingHorizontal: 4, paddingVertical: 4 }}>TOTAL — Shift {sh}</Text>
                      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 10, color: colors.primary, width: 55, paddingHorizontal: 4, paddingVertical: 4, textAlign: "center" }}>{pv.totalQtySold}</Text>
                      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 10, color: colors.foreground, width: 70, paddingHorizontal: 4, paddingVertical: 4, textAlign: "right" }}>${Math.round(pv.totalDollars)}</Text>
                    </View>
                  )}
                </ScrollView>
              </View>
            </ScrollView>

            {/* Action buttons */}
            <View style={{ flexDirection: "row", gap: 12, padding: 16, paddingBottom: insets.bottom + 16, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Pressable
                onPress={async () => { setPreviewShift(null); await doEmailShift(sh); }}
                disabled={sendingEmail === sh}
                style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 14, opacity: (pressed || sendingEmail === sh) ? 0.7 : 1 })}
              >
                <Feather name="mail" size={18} color="#fff" />
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: "#fff" }}>{sendingEmail === sh ? "Sending…" : "Email Report"}</Text>
              </Pressable>
              <Pressable
                onPress={async () => { setPreviewShift(null); await doPrintShift(sh); }}
                disabled={printing === sh}
                style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.accent, borderRadius: colors.radius, paddingVertical: 14, opacity: (pressed || printing === sh) ? 0.7 : 1 })}
              >
                <Feather name="printer" size={18} color={colors.accentForeground} />
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: colors.accentForeground }}>{printing === sh ? "Printing…" : "Print Report"}</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      );
    })()}
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: 16, paddingHorizontal: 16 },
  eyebrow: { fontFamily: "Inter_600SemiBold", fontSize: 12, letterSpacing: 1, textTransform: "uppercase" },
  title: { fontFamily: "Inter_700Bold", fontSize: 26, marginBottom: 4 },
  bannerRow: { flexDirection: "row" },
  bannerCard: { padding: 16, gap: 4 },
  bannerLabel: { fontFamily: "Inter_600SemiBold", fontSize: 12 },
  bannerBig: { fontFamily: "Inter_700Bold", fontSize: 28 },
  bannerSub: { fontFamily: "Inter_400Regular", fontSize: 12 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 },
  sectionTitle: { fontFamily: "Inter_700Bold", fontSize: 15 },
  shiftRow: { flexDirection: "row", gap: 10 },
  shiftBox: { flex: 1, borderWidth: 1, padding: 12, gap: 4, borderRadius: 10 },
  shiftBoxTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  shiftLabel: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  shiftBadge: { paddingHorizontal: 8, paddingVertical: 2 },
  shiftBadgeText: { fontFamily: "Inter_700Bold", fontSize: 11 },
  shiftStat: { fontFamily: "Inter_700Bold", fontSize: 22 },
  shiftStatSub: { fontFamily: "Inter_400Regular", fontSize: 12 },
  invRow: { flexDirection: "row", gap: 10 },
  invBox: { flex: 1, borderWidth: 1, padding: 12, alignItems: "center", gap: 4 },
  invCount: { fontFamily: "Inter_700Bold", fontSize: 24 },
  invDollars: { fontFamily: "Inter_700Bold", fontSize: 13 },
  invLabel: { fontFamily: "Inter_400Regular", fontSize: 12 },
  navGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  navBtn: { flex: 1, minWidth: "40%", paddingVertical: 14, alignItems: "center", gap: 6 },
  navBtnText: { fontFamily: "Inter_700Bold", fontSize: 14 },
  tblRow: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "rgba(0,0,0,0.1)" },
  tblHead: { paddingHorizontal: 5, paddingVertical: 7, fontFamily: "Inter_700Bold", fontSize: 11 },
  tblCell: { paddingHorizontal: 5, paddingVertical: 6, fontFamily: "Inter_400Regular", fontSize: 11 },
  tblChk: { alignItems: "center", justifyContent: "center", paddingVertical: 6 },
});

const tabletStyles = StyleSheet.create({
  eyebrow: { fontSize: 14 },
  title: { fontSize: 34 },
  bannerBig: { fontSize: 36 },
  sectionTitle: { fontSize: 18 },
  invCount: { fontSize: 32 },
  navBtnText: { fontSize: 18 },
});
