import { Feather } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Print from "expo-print";
import { useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useCashReconc } from "@/contexts/CashReconcContext";
import type { ShiftCashData } from "@/contexts/CashReconcContext";
import { useTickets } from "@/contexts/TicketContext";
import type { ShiftNumber } from "@/contexts/TicketContext";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";
import { getEmailConfig, getServerDomain } from "@/utils/managerEmail";
import { sendEmailJS } from "@/utils/emailjsClient";
import { normalizeGaReportScan } from "@/utils/gaReportScan";
import {
  buildGACashEmailBody,
  buildShiftEmailBody,
  buildShiftReport,
  calculateGACashTotals,
} from "@/utils/reportGenerator";

function num(v: string): number {
  const n = parseFloat(v.replace(/[^0-9.]/g, ""));
  return isNaN(n) ? 0 : n;
}

function fmt(n: number): string {
  return `$${(Number.isFinite(n) ? n : 0).toFixed(2)}`;
}

const AMOUNT_COLUMN_WIDTH = 108;

function formatDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-");
  const d = new Date(Number(year), Number(month) - 1, Number(day));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function SectionHeader({ label, color }: { label: string; color: string }) {
  return (
    <View style={{ backgroundColor: color, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 4 }}>
      <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff", letterSpacing: 0.4 }}>{label}</Text>
    </View>
  );
}

function Row({
  label, value, isTotal, isGrand, isNegative, colors,
}: {
  label: string; value: string; isTotal?: boolean; isGrand?: boolean; isNegative?: boolean;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  const textColor = isGrand ? "#fff" : isTotal ? colors.primary : colors.foreground;
  const bg = isGrand ? colors.primary : isTotal ? colors.secondary : "transparent";
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: isTotal || isGrand ? 10 : 6, backgroundColor: bg, borderRadius: isGrand ? 6 : 0 }}>
      <Text style={{ fontFamily: isTotal || isGrand ? "Inter_700Bold" : "Inter_400Regular", fontSize: isGrand ? 15 : 13, color: textColor, flex: 1, minWidth: 0, paddingRight: 8 }} numberOfLines={1}>{label}</Text>
      <Text style={{ fontFamily: "Inter_700Bold", fontSize: isGrand ? 16 : 14, color: isGrand ? "#fff" : isNegative ? colors.destructive : textColor, width: AMOUNT_COLUMN_WIDTH, flexShrink: 0, textAlign: "right" }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{value}</Text>
    </View>
  );
}

function InputRow({
  label, field, value, isNegative, onChange, colors,
}: {
  label: string; field: keyof ShiftCashData; value: string; isNegative?: boolean;
  onChange: (field: keyof ShiftCashData, v: string) => void;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 5 }}>
      <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: colors.foreground, flex: 1, minWidth: 0, paddingRight: 8 }} numberOfLines={1}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={(v) => onChange(field, v)}
        keyboardType="decimal-pad"
        placeholderTextColor={colors.mutedForeground}
        style={{
          width: AMOUNT_COLUMN_WIDTH, flexShrink: 0, textAlign: "right",
          fontFamily: "Inter_700Bold", fontSize: 14,
          color: isNegative ? colors.destructive : colors.foreground,
          borderBottomWidth: 1, borderBottomColor: colors.border,
          paddingVertical: 4,
        }}
      />
    </View>
  );
}

function buildPrintHTML(
  date: string, shift: 1 | 2,
  data: ShiftCashData,
  shiftReportHtml: string
): string {
  const si = shiftReportHtml.indexOf("<body");
  const se = shiftReportHtml.indexOf("</body>");
  const shiftBody = si >= 0 && se >= 0
    ? shiftReportHtml.substring(shiftReportHtml.indexOf(">", si) + 1, se)
    : shiftReportHtml;

  const totals = calculateGACashTotals(data);
  const { netOnline, netInstant, netCashless, totalNetDue, cashOnHand, overShort } = totals;

  const td = "padding:3px 7px;font-family:Arial,sans-serif;font-size:10px;line-height:1.15;color:#000;";
  const hdr = (label: string) => `<tr><td colspan="2" style="padding:5px 7px;background:#414141;color:#fff;font-family:Arial,sans-serif;font-weight:700;font-size:10px;letter-spacing:.2px;">${label}</td></tr>`;
  const bwRow = (label: string, value: number, bold = false, neg = false) =>
    `<tr><td style="${td}font-weight:${bold ? "700" : "400"};white-space:nowrap;">${label}</td><td style="${td}text-align:right;font-weight:${bold ? "700" : "400"};color:${neg && value > 0 ? "#c00" : "#000"};white-space:nowrap;">${fmt(value)}</td></tr>`;
  const netRow = (label: string, value: number) =>
    `<tr><td style="${td}font-weight:700;background:#e5e5e5;border-top:1px solid #999;white-space:nowrap;">${label}</td><td style="${td}font-weight:700;background:#e5e5e5;text-align:right;border-top:1px solid #999;white-space:nowrap;">${fmt(value)}</td></tr>`;
  const ts = "width:100%;border-collapse:collapse;margin-bottom:6px;table-layout:fixed;";
  const miniTable = (rows: string[]) => `<table style="width:100%;border-collapse:collapse;">${rows.join("")}</table>`;
  const section = (label: string, rows: string[], total: string) =>
    `<table style="width:100%;border-collapse:collapse;">${hdr(label)}${rows.join("")}${total}</table>`;
  const twoSections = (left: string, right: string) =>
    `<table style="width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:6px;"><tr><td style="width:50%;vertical-align:top;padding-right:3px;">${left}</td><td style="width:50%;vertical-align:top;padding-left:3px;">${right}</td></tr></table>`;

  const cashSection = `
<h2 style="font-size:14px;font-weight:700;margin:0 0 1px;color:#000;font-family:Arial,sans-serif;">GA Lottery Cash Reconciliation — Shift ${shift}</h2>
<p style="font-size:9px;color:#555;margin:0 0 5px;font-family:Arial,sans-serif;">${date}</p>
${twoSections(
  section("ONLINE SUMMARY", [
    bwRow("Net Sales", num(data.onlineSales)),
    bwRow("Cashes", num(data.onlineCashes), false, true),
    bwRow("Promo Cash Prizes", num(data.onlinePromoCashPrizes), false, true),
    bwRow("Sales Commission", num(data.onlineCommission), false, true),
  ], netRow("Net Online", netOnline)),
  section("INSTANT SUMMARY", [
    bwRow("Settlements", num(data.instantSettlements)),
    bwRow("Cashes", num(data.instantCashes), false, true),
    bwRow("Promo Credit", num(data.instantPromoCredit), false, true),
    bwRow("Returns", num(data.instantReturns), false, true),
    bwRow("Sales Commission", num(data.instantCommission), false, true),
  ], netRow("Net Instant", netInstant)),
)}
<table style="${ts}">${hdr("CASHLESS SUMMARY")}<tr><td style="width:50%;vertical-align:top;padding-right:3px;">${miniTable([
  bwRow("ONL Cashless Sales Debit", num(data.onlCashlessSalesDebit)),
  bwRow("ONL Cashless Sales Comm", num(data.onlCashlessSalesComm), false, true),
])}</td><td style="width:50%;vertical-align:top;padding-left:3px;">${miniTable([
  bwRow("ONL Cashless Sales Credit", num(data.onlCashlessSalesCredit), false, true),
  bwRow("INS Cashless Sales Credit", num(data.insCashlessSalesCredit), false, true),
])}</td></tr>${netRow("Net Cashless", netCashless)}</table>
<table style="${ts}"><tr><td style="width:50%;vertical-align:top;padding-right:3px;">${miniTable([bwRow("Adjustments", num(data.adjustments), true)])}</td><td style="width:50%;vertical-align:top;padding-left:3px;">${miniTable([bwRow("Cash On Hand", cashOnHand, true)])}</td></tr></table>
<table style="width:100%;border-collapse:collapse;margin-bottom:6px;"><tr><td style="padding:6px 7px;background:#333;color:#fff;font-family:Arial,sans-serif;font-weight:700;font-size:12px;">TOTAL NET DUE</td><td style="padding:6px 7px;background:#333;color:#fff;font-family:Arial,sans-serif;font-weight:700;font-size:12px;text-align:right;">${fmt(totalNetDue)}</td></tr></table>
<table style="width:100%;border-collapse:collapse;border:2px solid #333;"><tr><td style="padding:6px 7px;font-family:Arial,sans-serif;"><strong style="font-size:11px;color:#000;">Over / Short</strong><br/><span style="font-size:9px;color:#555;">Cash On Hand − Total Net Due</span></td><td style="padding:6px 7px;text-align:right;font-family:Arial,sans-serif;font-size:16px;font-weight:700;color:#000;">${overShort >= 0 ? "+" : ""}${fmt(overShort)}</td></tr></table>`;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><style>
@page { size: Letter; margin: 0.28in; }
* { box-sizing: border-box; }
body { margin:0; padding:0; background:#fff; color:#000; font-family:Arial,sans-serif; }
.report { width:100%; max-width:760px; margin:0 auto; }
table { page-break-inside:avoid; }
@media print { .report { max-width:none; } }
</style></head>
<body><div class="report">
${shiftBody}
<hr style="margin:5px 0;border:none;border-top:1px solid #bbb;">
${cashSection}
</div></body></html>`;
}

export default function CashScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isTablet } = useIsTablet();
  const { getShiftData, updateField, clearShift } = useCashReconc();
  const { books, currentShift, shiftSummary } = useTickets();
  const { shift: shiftParam, fresh: freshParam } = useLocalSearchParams<{ shift?: string; fresh?: string }>();

  const resolveShift = (): ShiftNumber => {
    if (shiftParam === "1" || shiftParam === "2") return Number(shiftParam) as ShiftNumber;
    return currentShift;
  };

  const [viewShift, setViewShift] = useState<ShiftNumber>(resolveShift);
  const [data, setData] = useState<ShiftCashData>(getShiftData(resolveShift()));
  const [emailTo, setEmailTo] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const reportCamRef = useRef<CameraView>(null);
  const [reportCamVisible, setReportCamVisible] = useState(false);
  const [reportScanning, setReportScanning] = useState(false);

  const today = new Date().toLocaleDateString("en-CA");

  useEffect(() => {
    getEmailConfig().then(cfg => { if (cfg.to) setEmailTo(cfg.to); });
  }, []);

  useEffect(() => {
    if (shiftParam === "1" || shiftParam === "2") {
      const s = Number(shiftParam) as ShiftNumber;
      if (freshParam === "1") clearShift(s);
      setViewShift(s);
    }
  }, [shiftParam, freshParam]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setData(getShiftData(viewShift));
  }, [viewShift, getShiftData]);

  const showStatus = (ok: boolean, text: string) => {
    setStatusMsg({ ok, text });
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const openReportCamera = async () => {
    if (!cameraPermission?.granted) {
      const { granted } = await requestCameraPermission();
      if (!granted) { Alert.alert("Camera access needed to scan the terminal report."); return; }
    }
    setReportCamVisible(true);
  };

  const captureAndScanReport = async () => {
    if (!reportCamRef.current || reportScanning) return;
    setReportScanning(true);
    try {
      const photo = await reportCamRef.current.takePictureAsync({ base64: true, quality: 0.5 });
      if (!photo?.base64) throw new Error("No image captured");
      const domain = await getServerDomain();

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45000);
      let response: Response;
      try {
        response = await fetch(`https://${domain}/api/report/scan/ga`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: photo.base64 }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!response.ok) throw new Error("Server error — try again.");
      const result = normalizeGaReportScan(await response.json());

      const allZero = Object.values(result).every((value) => value === 0);
      if (allZero) throw new Error("No report values were read. Adjust the receipt in the frame and tap Capture Now again.");

      setReportCamVisible(false);
      onChange("onlineSales", String(result.onlineSales));
      onChange("onlineCashes", String(result.onlineCashes));
      onChange("onlinePromoCashPrizes", String(result.onlinePromoCashPrizes));
      onChange("onlineCommission", String(result.onlineCommission));
      onChange("instantSettlements", String(result.instantSettlements));
      onChange("instantCashes", String(result.instantCashes));
      onChange("instantPromoCredit", String(result.instantPromoCredit));
      onChange("instantReturns", String(result.instantReturns));
      onChange("instantCommission", String(result.instantCommission));
      onChange("onlCashlessSalesDebit", String(result.onlCashlessSalesDebit));
      onChange("onlCashlessSalesComm", String(result.onlCashlessSalesComm));
      onChange("onlCashlessSalesCredit", String(result.onlCashlessSalesCredit));
      onChange("insCashlessSalesCredit", String(result.insCashlessSalesCredit));
      onChange("adjustments", String(result.adjustments));

      const scannedData: ShiftCashData = {
        ...data,
        onlineSales: String(result.onlineSales),
        onlineCashes: String(result.onlineCashes),
        onlinePromoCashPrizes: String(result.onlinePromoCashPrizes),
        onlineCommission: String(result.onlineCommission),
        instantSettlements: String(result.instantSettlements),
        instantCashes: String(result.instantCashes),
        instantPromoCredit: String(result.instantPromoCredit),
        instantReturns: String(result.instantReturns),
        instantCommission: String(result.instantCommission),
        onlCashlessSalesDebit: String(result.onlCashlessSalesDebit),
        onlCashlessSalesComm: String(result.onlCashlessSalesComm),
        onlCashlessSalesCredit: String(result.onlCashlessSalesCredit),
        insCashlessSalesCredit: String(result.insCashlessSalesCredit),
        adjustments: String(result.adjustments),
      };
      const scannedTotals = calculateGACashTotals(scannedData);
      Alert.alert("Report Scanned ✓",
        `Net Online: ${fmt(scannedTotals.netOnline)}\nNet Instant: ${fmt(scannedTotals.netInstant)}\nNet Cashless: ${fmt(scannedTotals.netCashless)}\nAdjustments: ${fmt(num(scannedData.adjustments))}\nTotal Net Due: ${fmt(scannedTotals.totalNetDue)}`,
        [{ text: "OK" }]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Could not scan report.";
      Alert.alert("Scan Failed", `${msg}\n\nAdjust the image and tap Capture Now to try again.`, [
        { text: "OK" },
        { text: "Cancel", style: "cancel", onPress: () => setReportCamVisible(false) },
      ]);
    } finally {
      setReportScanning(false);
    }
  };

  const onChange = useCallback(async (field: keyof ShiftCashData, value: string) => {
    setData((prev) => ({ ...prev, [field]: value }));
    await updateField(viewShift, field, value);
  }, [viewShift, updateField]);

  const onClear = useCallback(async () => {
    await clearShift(viewShift);
    setData(getShiftData(viewShift));
  }, [viewShift, clearShift, getShiftData]);

  // Instant ticket sales counted by the app for this shift
  const instantSale = shiftSummary(viewShift).totalDollars;

  // Computed values — match GA terminal report exactly
  const netOnline = num(data.onlineSales) - num(data.onlineCashes) - num(data.onlinePromoCashPrizes) - num(data.onlineCommission);
  const netInstant = num(data.instantSettlements) - num(data.instantCashes) - num(data.instantPromoCredit) - num(data.instantReturns) - num(data.instantCommission);
  const netCashless = num(data.onlCashlessSalesDebit) - num(data.onlCashlessSalesComm) - num(data.onlCashlessSalesCredit) - num(data.insCashlessSalesCredit);
  const totalNetDue = netOnline + netInstant + netCashless + num(data.adjustments);
  const cashOnHand = num(data.cashOnHand);
  const overShort = cashOnHand - totalNetDue;
  const overShortColor = overShort === 0 ? colors.success : overShort > 0 ? colors.primary : colors.destructive;

  const doSendEmail = useCallback(async () => {
    const cfg = await getEmailConfig();
    const to = cfg.to || emailTo;
    if (!to.trim()) { showStatus(false, "No recipient email configured."); return; }
    setSendingEmail(true);
    try {
      const subject = `GA Scratch — Shift ${viewShift} Report + Cash Recon — ${today}`;

      const shiftPart = buildShiftEmailBody({ date: today, shift: viewShift, books });

      const cashPart = buildGACashEmailBody(data);

      const divider = `\n${"=".repeat(56)}\n`;
      const message = [
        `GA SCRATCH — SHIFT ${viewShift} REPORT + CASH RECON`,
        `Date: ${today}`,
        divider,
        `PART 1 — SHIFT REPORT (Ticket Sales)`,
        divider,
        shiftPart,
        divider,
        `PART 2 — CASH RECONCILIATION`,
        divider,
        cashPart,
      ].join("\n");

      await sendEmailJS({ to_email: to.trim(), subject, message });
      try {
        const histRaw = await AsyncStorage.getItem("@ga_cash_history_v1");
        const hist: Record<string, string>[] = histRaw ? JSON.parse(histRaw) : [];
        hist.push({
          date: today, shift: String(viewShift),
          onlineSales: data.onlineSales ?? "", onlineCashes: data.onlineCashes ?? "",
          onlinePromoCashPrizes: data.onlinePromoCashPrizes ?? "", onlineCommission: data.onlineCommission ?? "",
          instantSettlements: data.instantSettlements ?? "", instantCashes: data.instantCashes ?? "",
          instantPromoCredit: data.instantPromoCredit ?? "", instantReturns: data.instantReturns ?? "",
          instantCommission: data.instantCommission ?? "",
          onlCashlessSalesDebit: data.onlCashlessSalesDebit ?? "", onlCashlessSalesComm: data.onlCashlessSalesComm ?? "",
          onlCashlessSalesCredit: data.onlCashlessSalesCredit ?? "", insCashlessSalesCredit: data.insCashlessSalesCredit ?? "",
          adjustments: data.adjustments ?? "", cashOnHand: data.cashOnHand ?? "",
        });
        await AsyncStorage.setItem("@ga_cash_history_v1", JSON.stringify(hist));
      } catch { /* non-critical */ }
      showStatus(true, `Report emailed to ${to.trim()}`);
    } catch (err) {
      showStatus(false, err instanceof Error ? err.message : "Could not send email.");
    } finally {
      setSendingEmail(false);
    }
  }, [viewShift, data, emailTo, books, today]);

  const doPrint = useCallback(async () => {
    const html = buildPrintHTML(today, viewShift, data, buildShiftReport({ date: today, shift: viewShift, books }));
    try {
      if (Platform.OS === "web") {
        const w = window.open("", "_blank");
        if (w) { w.document.write(html); w.document.close(); w.print(); }
      } else {
        await Print.printAsync({ html });
      }
    } catch { /* ignore */ }
  }, [viewShift, data, today, books]);

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={[styles.content, { paddingTop: Platform.OS === "web" ? 80 : 20, paddingBottom: 110 + insets.bottom }]}
      keyboardShouldPersistTaps="handled"
    >
      {/* Header */}
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginBottom: 4 }}>
        <View>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>Daily Recap</Text>
          <Text style={[styles.title, isTablet && styles.titleTablet, { color: colors.foreground }]}>Cash Recon</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable
            onPress={openReportCamera}
            style={{ backgroundColor: "#16a34a", borderRadius: colors.radius, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 8 }}
          >
            <Feather name="camera" size={14} color="#fff" />
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 12, color: "#fff" }}>Scan Report</Text>
          </Pressable>
          <Pressable
            onPress={onClear}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 10 })}
          >
            <Feather name="rotate-ccw" size={18} color={colors.destructive} />
          </Pressable>
        </View>
      </View>

      {/* Date badge */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 14 }}>
        <Feather name="calendar" size={13} color={colors.mutedForeground} />
        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: colors.mutedForeground }}>
          {formatDate(today)} — saves automatically
        </Text>
      </View>

      {/* Shift selector */}
      <View style={{ flexDirection: "row", gap: 8, marginBottom: 16 }}>
        {([1, 2] as ShiftNumber[]).map((s) => (
          <Pressable
            key={s}
            onPress={() => setViewShift(s)}
            style={({ pressed }) => ({
              flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: colors.radius,
              backgroundColor: viewShift === s ? colors.primary : colors.secondary,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: viewShift === s ? colors.primaryForeground : colors.secondaryForeground }}>
              Shift {s}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* Main card */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>

        {/* ── ONLINE SUMMARY ── */}
        <SectionHeader label="ONLINE SUMMARY" color="#7c3aed" />
        <View style={{ height: 4 }} />
        <InputRow label="Net Sales" field="onlineSales" value={data.onlineSales} onChange={onChange} colors={colors} />
        <InputRow label="Cashes" field="onlineCashes" value={data.onlineCashes} isNegative onChange={onChange} colors={colors} />
        <InputRow label="Promo Cash Prizes" field="onlinePromoCashPrizes" value={data.onlinePromoCashPrizes} isNegative onChange={onChange} colors={colors} />
        <InputRow label="Sales Commission" field="onlineCommission" value={data.onlineCommission} isNegative onChange={onChange} colors={colors} />
        <Row label="Net Online" value={fmt(netOnline)} isTotal isNegative={netOnline < 0} colors={colors} />
        <View style={{ height: 14 }} />

        {/* ── INSTANT SUMMARY ── */}
        <SectionHeader label="INSTANT SUMMARY" color="#2563eb" />
        <View style={{ height: 4 }} />
        {/* Reference: ticket sales counted by the app this shift */}
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 7, backgroundColor: "#eff6ff", borderRadius: 6, marginHorizontal: 0, gap: 6 }}>
          <Feather name="layers" size={13} color="#2563eb" />
          <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: "#1d4ed8", flex: 1 }}>
            Ticket sales counted (this shift)
          </Text>
          <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#1d4ed8", width: AMOUNT_COLUMN_WIDTH, flexShrink: 0, textAlign: "right" }}>
            {instantSale > 0 ? fmt(instantSale) : "—"}
          </Text>
        </View>
        <View style={{ height: 4 }} />
        <InputRow label="Settlements" field="instantSettlements" value={data.instantSettlements} onChange={onChange} colors={colors} />
        <InputRow label="Cashes" field="instantCashes" value={data.instantCashes} isNegative onChange={onChange} colors={colors} />
        <InputRow label="Promo Credit" field="instantPromoCredit" value={data.instantPromoCredit} isNegative onChange={onChange} colors={colors} />
        <InputRow label="Returns" field="instantReturns" value={data.instantReturns} isNegative onChange={onChange} colors={colors} />
        <InputRow label="Sales Commission" field="instantCommission" value={data.instantCommission} isNegative onChange={onChange} colors={colors} />
        <Row label="Net Instant" value={fmt(netInstant)} isTotal isNegative={netInstant < 0} colors={colors} />
        <View style={{ height: 14 }} />

        {/* ── CASHLESS SUMMARY ── */}
        <SectionHeader label="CASHLESS SUMMARY" color="#0f766e" />
        <View style={{ height: 4 }} />
        <InputRow label="ONL Cashless Sales Debit" field="onlCashlessSalesDebit" value={data.onlCashlessSalesDebit} onChange={onChange} colors={colors} />
        <InputRow label="ONL Cashless Sales Comm" field="onlCashlessSalesComm" value={data.onlCashlessSalesComm} isNegative onChange={onChange} colors={colors} />
        <InputRow label="ONL Cashless Sales Credit" field="onlCashlessSalesCredit" value={data.onlCashlessSalesCredit} isNegative onChange={onChange} colors={colors} />
        <InputRow label="INS Cashless Sales Credit" field="insCashlessSalesCredit" value={data.insCashlessSalesCredit} isNegative onChange={onChange} colors={colors} />
        <Row label="Net Cashless" value={fmt(netCashless)} isTotal isNegative={netCashless < 0} colors={colors} />
        <View style={{ height: 14 }} />

        {/* ── ADJUSTMENTS ── */}
        <InputRow label="Adjustments" field="adjustments" value={data.adjustments} onChange={onChange} colors={colors} />
        <View style={{ height: 10 }} />

        {/* ── TOTAL NET DUE ── */}
        <Row label="TOTAL NET DUE" value={fmt(totalNetDue)} isGrand colors={colors} />
        <View style={{ height: 12 }} />

        {/* ── CASH ON HAND ── */}
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: colors.foreground, flex: 1, minWidth: 0, paddingRight: 8 }} numberOfLines={1}>Cash On Hand</Text>
          <TextInput
            value={data.cashOnHand}
            onChangeText={(v) => onChange("cashOnHand", v)}
            keyboardType="decimal-pad"
            placeholderTextColor={colors.mutedForeground}
            style={{
              width: AMOUNT_COLUMN_WIDTH, flexShrink: 0, textAlign: "right",
              fontFamily: "Inter_700Bold", fontSize: 15,
              color: colors.foreground,
              borderWidth: 2, borderColor: colors.primary,
              borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6,
            }}
          />
        </View>
        <View style={{ height: 10 }} />

        {/* ── OVER / SHORT ── */}
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.secondary, borderRadius: 6, borderWidth: 2, borderColor: overShortColor }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: colors.foreground }}>Over / Short</Text>
            <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground }}>Cash On Hand − Total Net Due</Text>
          </View>
          <Text style={{ fontFamily: "Inter_700Bold", fontSize: 22, color: overShortColor, width: AMOUNT_COLUMN_WIDTH, flexShrink: 0, textAlign: "right" }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {overShort >= 0 ? "+" : ""}{fmt(overShort)}
          </Text>
        </View>
        <View style={{ height: 4 }} />
      </View>

      {/* Status message */}
      {statusMsg && (
        <View style={{ marginTop: 12, paddingVertical: 10, paddingHorizontal: 14, borderRadius: colors.radius, backgroundColor: statusMsg.ok ? colors.success : colors.destructive }}>
          <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>{statusMsg.ok ? "✓ " : "✗ "}{statusMsg.text}</Text>
        </View>
      )}

      {/* Action buttons */}
      <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
        <Pressable
          onPress={doPrint}
          style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 14, borderRadius: colors.radius, backgroundColor: colors.secondary, opacity: pressed ? 0.8 : 1, borderWidth: 1, borderColor: colors.border })}
        >
          <Feather name="printer" size={17} color={colors.foreground} />
          <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: colors.foreground }}>Print</Text>
        </Pressable>
        <Pressable
          onPress={doSendEmail}
          disabled={sendingEmail}
          style={({ pressed }) => ({ flex: 2, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 14, borderRadius: colors.radius, backgroundColor: colors.primary, opacity: (pressed || sendingEmail) ? 0.7 : 1 })}
        >
          <Feather name="send" size={18} color={colors.primaryForeground} />
          <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: colors.primaryForeground }}>{sendingEmail ? "Sending…" : "Save & Send Email"}</Text>
        </Pressable>
      </View>

      <View style={{ marginTop: 10, paddingHorizontal: 4, gap: 3 }}>
        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground }}>• Enter values directly from your GA Lottery terminal "Sales Report For Today"</Text>
        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground }}>• Net Online + Net Instant + Net Cashless + Adjustments = Total Net Due</Text>
        <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground }}>• All fields save automatically</Text>
      </View>

      {/* Report Camera Modal */}
      <Modal visible={reportCamVisible} animationType="slide" onRequestClose={() => setReportCamVisible(false)}>
        <View style={{ flex: 1, backgroundColor: "#000" }}>
          <CameraView ref={reportCamRef} style={{ flex: 1 }} facing="back" />
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }} pointerEvents="none">
            <View style={{ position: "relative", width: "90%", height: 200 }}>
              <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderWidth: 1.5, borderColor: reportScanning ? "rgba(0,200,80,0.5)" : "rgba(255,200,0,0.5)", borderRadius: 6 }} />
              <View style={{ position: "absolute", top: -1, left: -1, width: 24, height: 24, borderTopWidth: 3, borderLeftWidth: 3, borderColor: reportScanning ? "#00c850" : "#ffd700", borderTopLeftRadius: 6 }} />
              <View style={{ position: "absolute", top: -1, right: -1, width: 24, height: 24, borderTopWidth: 3, borderRightWidth: 3, borderColor: reportScanning ? "#00c850" : "#ffd700", borderTopRightRadius: 6 }} />
              <View style={{ position: "absolute", bottom: -1, left: -1, width: 24, height: 24, borderBottomWidth: 3, borderLeftWidth: 3, borderColor: reportScanning ? "#00c850" : "#ffd700", borderBottomLeftRadius: 6 }} />
              <View style={{ position: "absolute", bottom: -1, right: -1, width: 24, height: 24, borderBottomWidth: 3, borderRightWidth: 3, borderColor: reportScanning ? "#00c850" : "#ffd700", borderBottomRightRadius: 6 }} />
            </View>
            <Text style={{ color: "#fff", fontFamily: "Inter_400Regular", fontSize: 12, marginTop: 10, textShadowColor: "#000", textShadowRadius: 4 }}>
              Fit the full GA Lottery "Sales Report For Today" in the box
            </Text>
          </View>
          <View style={{ paddingTop: 16, paddingHorizontal: 24, paddingBottom: 32, backgroundColor: "#000", gap: 10 }}>
            <View style={{ alignItems: "center" }}>
              {reportScanning
                ? <Text style={{ color: "#ffd700", fontFamily: "Inter_700Bold", fontSize: 16 }}>Reading report…</Text>
                : <Text style={{ color: "rgba(255,255,255,0.75)", fontFamily: "Inter_400Regular", fontSize: 12 }}>Position the full report, then tap Capture Now</Text>}
            </View>
            <View style={{ flexDirection: "row", gap: 12 }}>
              <Pressable
                onPress={() => setReportCamVisible(false)}
                style={{ flex: 1, alignItems: "center", padding: 14, borderRadius: 10, backgroundColor: "#333" }}
              >
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void captureAndScanReport()}
                disabled={reportScanning}
                style={{ flex: 2, alignItems: "center", padding: 14, borderRadius: 10, backgroundColor: reportScanning ? "#555" : "#16a34a" }}
              >
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>
                  {reportScanning ? "Scanning…" : "Capture Now"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 14, padding: 16 },
  eyebrow: { fontFamily: "Inter_700Bold", fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase" },
  title: { fontFamily: "Inter_700Bold", fontSize: 28 },
  titleTablet: { fontSize: 38 },
  card: { borderWidth: 1, paddingVertical: 14, paddingHorizontal: 0, gap: 2 },
});
