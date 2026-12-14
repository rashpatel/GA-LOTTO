import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useRouter, useFocusEffect } from "expo-router";

import { usePin } from "@/contexts/PinContext";
import { MANAGER_PIN as DEFAULT_PIN } from "@/constants/managerPin";
import { useSettingsAuth } from "@/contexts/SettingsAuthContext";
import { useLockTimeout, LOCK_TIMEOUT_OPTIONS } from "@/contexts/LockTimeoutContext";
import { useUserCatalog } from "@/contexts/UserCatalogContext";
import { CatalogStatusLine } from "@/components/CatalogStatusLine";
import { BUILD_LABEL } from "@/utils/catalogMerge";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";
import { getEmailConfig, getServerDomain, saveEmailConfig } from "@/utils/managerEmail";
import { getPrinterIp, savePrinterIp } from "@/utils/managerPrinter";
import { checkServerHealth } from "@/utils/serverHealth";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { getScanLog, clearScanLog, buildScanLogCSV, type ScanLogEntry } from "@/utils/scanLog";
import { useTrial } from "@/contexts/TrialContext";
import { startWifiServer, stopWifiServer } from "@/utils/wifiServer";
import { getUpdateLog, clearUpdateLog, runOTACheck, type UpdateLogEntry } from "@/utils/updateLog";

const APP_VERSION = BUILD_LABEL;

export default function SettingsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isTablet } = useIsTablet();
  const { syncFromGALottery, clearUserCatalog } = useUserCatalog();
  const router = useRouter();

  const { isUnlocked, unlock, lock, lockExpiresAt } = useSettingsAuth();
  const { pin: managerPin, isLoaded: pinLoaded, changePin, resetPin } = usePin();
  const { timeoutMs, setTimeoutMs } = useLockTimeout();

  const [backgroundRemainingMs, setBackgroundRemainingMs] = useState<number | null>(null);
  const [serverStatus, setServerStatus] = useState<"checking" | "online" | "offline">("checking");

  const { isUnlocked: isTrialUnlocked, unlock: unlockTrial, daysRemaining } = useTrial();
  const [trialCode, setTrialCode] = useState("");
  const [trialCodeStatus, setTrialCodeStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [submittingCode, setSubmittingCode] = useState(false);

  const doUnlockTrial = async () => {
    if (!trialCode.trim()) return;
    setSubmittingCode(true);
    const success = await unlockTrial(trialCode.trim());
    setSubmittingCode(false);
    if (success) {
      setTrialCode("");
      setTrialCodeStatus({ ok: true, text: "App activated! Enjoy the full experience." });
    } else {
      setTrialCodeStatus({ ok: false, text: "Incorrect code. Please check and try again." });
      setTimeout(() => setTrialCodeStatus(null), 4000);
    }
  };

  useEffect(() => {
    if (!isUnlocked || lockExpiresAt === null) {
      setBackgroundRemainingMs(null);
      return;
    }

    const tick = () => {
      const ms = Math.max(0, lockExpiresAt - Date.now());
      setBackgroundRemainingMs(ms);
    };

    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [isUnlocked, lockExpiresAt]);

  const isUsingDefaultPin = pinLoaded && managerPin === DEFAULT_PIN;

  useFocusEffect(
    useCallback(() => {
      return () => {
        lock();
      };
    }, [lock])
  );

  const [wifiUrl, setWifiUrl] = useState<string | null>(null);
  const [wifiStarting, setWifiStarting] = useState(false);
  const [wifiMsg, setWifiMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const handleStartWifi = async () => {
    setWifiStarting(true);
    setWifiMsg(null);
    try {
      const url = await startWifiServer();
      setWifiUrl(url);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setWifiMsg({ ok: false, text: `Could not start server: ${msg}` });
    } finally {
      setWifiStarting(false);
    }
  };
  const handleStopWifi = () => {
    stopWifiServer();
    setWifiUrl(null);
    setWifiMsg({ ok: true, text: "Server stopped." });
    setTimeout(() => setWifiMsg(null), 3000);
  };

  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncSuccess, setSyncSuccess] = useState(true);
  const [clearing, setClearing] = useState(false);

  const [emailFrom, setEmailFrom] = useState("");
  const [emailTo, setEmailTo] = useState("");
  const [emailSaved, setEmailSaved] = useState(false);

  useEffect(() => {
    getEmailConfig().then(cfg => {
      setEmailFrom(cfg.from);
      setEmailTo(cfg.to);
    });
  }, []);

  const handleSaveEmail = async () => {
    await saveEmailConfig(emailFrom, emailTo);
    setEmailSaved(true);
    setTimeout(() => setEmailSaved(false), 2500);
  };

  const [printerIp, setPrinterIp] = useState("");
  const [printerSaved, setPrinterSaved] = useState(false);

  useEffect(() => {
    getPrinterIp().then(ip => setPrinterIp(ip));
  }, []);

  const handleSavePrinter = async () => {
    await savePrinterIp(printerIp);
    setPrinterSaved(true);
    setTimeout(() => setPrinterSaved(false), 2500);
  };

  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const pinRef = useRef<TextInput>(null);

  // Forgot PIN flow state
  type ForgotPinStep = "idle" | "confirm" | "success";
  const [forgotPinStep, setForgotPinStep] = useState<ForgotPinStep>("idle");
  const [resetConfirmText, setResetConfirmText] = useState("");
  const resetConfirmRef = useRef<TextInput>(null);

  // Change PIN modal state
  const [changePinVisible, setChangePinVisible] = useState(false);
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [changePinError, setChangePinError] = useState("");
  const [changePinSuccess, setChangePinSuccess] = useState(false);
  const currentPinRef = useRef<TextInput>(null);
  const newPinRef = useRef<TextInput>(null);
  const confirmPinRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!isUnlocked) {
      setPin("");
      setPinError("");
      setForgotPinStep("idle");
      setResetConfirmText("");
      setTimeout(() => pinRef.current?.focus(), 150);
    }
  }, [isUnlocked]);

  const openForgotPin = () => {
    setPin("");
    setPinError("");
    setResetConfirmText("");
    setForgotPinStep("confirm");
    setTimeout(() => resetConfirmRef.current?.focus(), 150);
  };

  const cancelForgotPin = () => {
    setForgotPinStep("idle");
    setResetConfirmText("");
    setTimeout(() => pinRef.current?.focus(), 150);
  };

  const submitPinReset = async () => {
    if (resetConfirmText.trim().toUpperCase() !== "RESET") {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    await resetPin();
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setForgotPinStep("success");
    setTimeout(() => {
      setForgotPinStep("idle");
      setResetConfirmText("");
      unlock();
    }, 2500);
  };

  const submitPin = (value: string) => {
    if (!pinLoaded || managerPin === null) return;
    if (value !== managerPin) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setPinError("Wrong PIN — try again.");
      setPin("");
      setTimeout(() => pinRef.current?.focus(), 80);
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setPin("");
    setPinError("");
    unlock();
  };

  const openChangePinModal = () => {
    setCurrentPin("");
    setNewPin("");
    setConfirmPin("");
    setChangePinError("");
    setChangePinSuccess(false);
    setChangePinVisible(true);
    setTimeout(() => currentPinRef.current?.focus(), 150);
  };

  const closeChangePinModal = () => {
    setChangePinVisible(false);
    setCurrentPin("");
    setNewPin("");
    setConfirmPin("");
    setChangePinError("");
    setChangePinSuccess(false);
  };

  const submitChangePin = async () => {
    if (!pinLoaded || managerPin === null) return;
    if (currentPin !== managerPin) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setChangePinError("Current PIN is incorrect.");
      setCurrentPin("");
      setTimeout(() => currentPinRef.current?.focus(), 80);
      return;
    }
    if (!/^\d{4}$/.test(newPin)) {
      setChangePinError("New PIN must be exactly 4 digits.");
      setTimeout(() => newPinRef.current?.focus(), 80);
      return;
    }
    if (newPin !== confirmPin) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setChangePinError("PINs do not match — try again.");
      setConfirmPin("");
      setTimeout(() => confirmPinRef.current?.focus(), 80);
      return;
    }
    await changePin(newPin);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setChangePinError("");
    setChangePinSuccess(true);
    setTimeout(() => closeChangePinModal(), 1200);
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncMsg(null);
    try {
      const added = await syncFromGALottery();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSyncSuccess(true);
      setSyncMsg(
        added > 0
          ? `Added ${added} new game${added === 1 ? "" : "s"} from GA Lottery`
          : "Already up to date"
      );
    } catch {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setSyncSuccess(false);
      setSyncMsg("Could not reach GA Lottery — check your internet connection");
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncMsg(null), 5000);
    }
  };

  const [otaLog, setOtaLog] = useState<UpdateLogEntry[]>([]);
  const [otaChecking, setOtaChecking] = useState(false);
  const [otaStatus, setOtaStatus] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { getUpdateLog().then(setOtaLog); }, []);

  const checkForUpdates = async () => {
    if (otaChecking) return;
    setOtaChecking(true);
    setOtaStatus(null);
    try {
      await runOTACheck();
    } catch (error) {
      setOtaStatus({ ok: false, text: error instanceof Error ? error.message : "Could not check for updates." });
    } finally {
      setOtaChecking(false);
      const updated = await getUpdateLog();
      setOtaLog(updated);
      const top = updated[0];
      if (top?.event === "no_update") {
        setOtaStatus({ ok: !top.detail, text: top.detail ?? "Already up to date." });
      } else if (top?.event === "applied") {
        setOtaStatus({ ok: true, text: "Update applied. The app will reload." });
      }
    }
  };

  const [scanLog, setScanLog] = useState<ScanLogEntry[]>([]);
  const [scanLogLoading, setScanLogLoading] = useState(false);
  const [scanLogExpanded, setScanLogExpanded] = useState(false);

  const loadScanLog = async () => {
    setScanLogLoading(true);
    const log = await getScanLog();
    setScanLog([...log].reverse());
    setScanLogLoading(false);
  };

  const exportScanLog = async () => {
    const csv = buildScanLogCSV([...scanLog].reverse());
    const file = new File(Paths.cache, "ga_scan_log.csv");
    file.write(csv);
    await Sharing.shareAsync(file.uri, { mimeType: "text/csv", dialogTitle: "Share GA Scan Log" });
  };

  const handleClearScanLog = async () => {
    await clearScanLog();
    setScanLog([]);
  };

  const handleClearCatalog = () => {
    Alert.alert(
      "Clear Game Catalog",
      "This will remove all synced/custom games and keep only the built-in GA games. Use this to fix wrong games showing in the Masterlist.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear Now",
          style: "destructive",
          onPress: async () => {
            setClearing(true);
            try {
              await clearUserCatalog();
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              Alert.alert("Done", "Game catalog cleared. Masterlist now shows built-in GA games only.");
            } finally {
              setClearing(false);
            }
          },
        },
      ]
    );
  };

  const fs = isTablet ? tabletFs : phoneFs;

  const currentTimeoutOption = LOCK_TIMEOUT_OPTIONS.find(o => o.value === timeoutMs);
  const staticTimeoutLabel = currentTimeoutOption?.label ?? `${Math.round(timeoutMs / 60000)} min`;

  const formatBackgroundCountdown = (ms: number): string => {
    if (ms <= 0) return "Locking…";
    const totalSecs = Math.ceil(ms / 1000);
    const m = Math.floor(totalSecs / 60);
    const s = totalSecs % 60;
    if (m > 0) {
      return `Locks in ${m}:${String(s).padStart(2, "0")}`;
    }
    return `Locks in ${s}s`;
  };

  const countdownLabel = backgroundRemainingMs !== null
    ? formatBackgroundCountdown(backgroundRemainingMs)
    : `Locks in ${staticTimeoutLabel}`;

  useEffect(() => {
    let active = true;
    const checkServer = async () => {
      try {
        const domain = await getServerDomain();
        const online = await checkServerHealth(domain);
        if (active) setServerStatus(online ? "online" : "offline");
      } catch {
        if (active) setServerStatus("offline");
      }
    };

    setServerStatus("checking");
    void checkServer();
    return () => {
      active = false;
    };
  }, []);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 96,
            paddingHorizontal: isTablet ? 32 : 20,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Page header */}
        <View style={styles.pageHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, fs.eyebrow, { color: colors.primary }]}>
              Manager
            </Text>
            <Text style={[styles.title, fs.title, { color: colors.foreground }]}>
              Settings
            </Text>
          </View>
          {isUnlocked && (
            <View style={styles.headerActions}>
              {(() => {
                const isUrgent = backgroundRemainingMs !== null && backgroundRemainingMs <= 30000;
                return (
                  <View
                    style={[
                      styles.countdownBadge,
                      {
                        backgroundColor: isUrgent
                          ? colors.destructive + "20"
                          : colors.secondary,
                        borderColor: isUrgent
                          ? colors.destructive + "60"
                          : colors.border,
                        borderRadius: colors.radius,
                      },
                    ]}
                  >
                    <Feather
                      name="clock"
                      size={12}
                      color={isUrgent ? colors.destructive : colors.mutedForeground}
                    />
                    <Text
                      style={[
                        styles.countdownText,
                        fs.rowSub,
                        {
                          color: isUrgent ? colors.destructive : colors.mutedForeground,
                        },
                      ]}
                    >
                      {countdownLabel}
                    </Text>
                  </View>
                );
              })()}
              <Pressable
                onPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                  lock();
                }}
                style={({ pressed }) => [
                  styles.lockBtn,
                  {
                    backgroundColor: colors.secondary,
                    borderRadius: colors.radius,
                    opacity: pressed ? 0.7 : 1,
                  },
                ]}
              >
                <Feather name="lock" size={15} color={colors.foreground} />
                <Text style={[styles.lockBtnText, fs.lockBtnText, { color: colors.foreground }]}>
                  Lock
                </Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* ── Security Section (only shown when unlocked) ── */}
        {isUnlocked && (
          <>
            <SectionHeader label="Security" colors={colors} fs={fs} />
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                },
              ]}
            >
              <Pressable
                onPress={openChangePinModal}
                style={({ pressed }) => [
                  styles.cardRow,
                  { opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <View style={[styles.cardRowText, { flex: 1 }]}>
                  <Text style={[styles.rowTitle, fs.rowTitle, { color: colors.foreground }]}>
                    Change Manager PIN
                  </Text>
                  <Text
                    style={[styles.rowSub, fs.rowSub, { color: colors.mutedForeground }]}
                  >
                    Update the 4-digit PIN used to access Settings and clear data.
                  </Text>
                </View>
                <Feather name="chevron-right" size={20} color={colors.mutedForeground} style={{ marginTop: 2 }} />
              </Pressable>

              <Divider colors={colors} />

              <View style={styles.cardRow}>
                <View style={[styles.cardRowText, { flex: 1 }]}>
                  <Text style={[styles.rowTitle, fs.rowTitle, { color: colors.foreground }]}>
                    Auto-Lock Timeout
                  </Text>
                  <Text style={[styles.rowSub, fs.rowSub, { color: colors.mutedForeground }]}>
                    Lock Settings automatically after this much time in the background.
                  </Text>
                  <View style={styles.timeoutOptions}>
                    {LOCK_TIMEOUT_OPTIONS.map((opt) => {
                      const selected = opt.value === timeoutMs;
                      return (
                        <Pressable
                          key={opt.value}
                          onPress={async () => {
                            Haptics.selectionAsync();
                            await setTimeoutMs(opt.value);
                          }}
                          style={({ pressed }) => [
                            styles.timeoutChip,
                            {
                              backgroundColor: selected ? colors.primary : colors.secondary,
                              borderRadius: colors.radius,
                              opacity: pressed ? 0.7 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.timeoutChipText,
                              fs.rowSub,
                              {
                                color: selected
                                  ? colors.primaryForeground
                                  : colors.foreground,
                                fontWeight: selected ? "600" : "400",
                              },
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </View>
            </View>

            <SectionHeader label="Connection" colors={colors} fs={fs} />
            <View
              style={[
                styles.card,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.border,
                  borderRadius: colors.radius,
                },
              ]}
            >
              <View style={[styles.cardRow, { alignItems: "center" }]}>
                <View style={[styles.cardRowText, { flex: 1 }]}>
                  <Text style={[styles.rowTitle, fs.rowTitle, { color: colors.foreground }]}>
                    Invoice Server
                  </Text>
                  <Text style={[styles.rowSub, fs.rowSub, { color: colors.mutedForeground }]}>
                    Connection used for invoice scans.
                  </Text>
                </View>
                <View style={styles.serverStatus}>
                  <View
                    style={[
                      styles.serverDot,
                      {
                        backgroundColor:
                          serverStatus === "online"
                            ? "#16a34a"
                            : serverStatus === "offline"
                              ? colors.destructive
                              : "#d97706",
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.serverStatusText,
                      fs.rowSub,
                      {
                        color:
                          serverStatus === "online"
                            ? "#16a34a"
                            : serverStatus === "offline"
                              ? colors.destructive
                              : colors.mutedForeground,
                      },
                    ]}
                  >
                    {serverStatus === "online"
                      ? "Server on"
                      : serverStatus === "offline"
                        ? "Server off"
                        : "Checking…"}
                  </Text>
                </View>
              </View>
            </View>
          </>
        )}

        {/* ── Email Settings Section ── */}
        <SectionHeader label="Email Settings" colors={colors} fs={fs} />
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
          <View style={styles.cardRow}>
            <View style={[styles.cardRowText, { flex: 1 }]}>
              <Text style={[styles.rowTitle, fs.rowTitle, { color: colors.foreground }]}>From (Sender)</Text>
              <TextInput
                value={emailFrom}
                onChangeText={setEmailFrom}
                placeholder="store@example.com"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                style={{ fontFamily: "Inter_400Regular", fontSize: 14, color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 10, paddingVertical: 8, marginTop: 6, backgroundColor: colors.background }}
              />
            </View>
          </View>
          <View style={[styles.cardRow, { borderTopWidth: 1, borderTopColor: colors.border }]}>
            <View style={[styles.cardRowText, { flex: 1 }]}>
              <Text style={[styles.rowTitle, fs.rowTitle, { color: colors.foreground }]}>To (Manager Email)</Text>
              <TextInput
                value={emailTo}
                onChangeText={setEmailTo}
                placeholder="manager@example.com"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                style={{ fontFamily: "Inter_400Regular", fontSize: 14, color: colors.foreground, borderWidth: 1, borderColor: colors.primary, borderRadius: colors.radius, paddingHorizontal: 10, paddingVertical: 8, marginTop: 6, backgroundColor: colors.background }}
              />
            </View>
          </View>
          <View style={{ padding: 14, paddingTop: 10 }}>
            <Pressable
              onPress={handleSaveEmail}
              disabled={!emailTo.trim()}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: emailSaved ? "#16a34a" : colors.primary, borderRadius: colors.radius, paddingVertical: 12, opacity: (pressed || !emailTo.trim()) ? 0.7 : 1 })}
            >
              <Feather name={emailSaved ? "check" : "save"} size={16} color="#fff" />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>{emailSaved ? "Saved!" : "Save Email Settings"}</Text>
            </Pressable>
          </View>
        </View>

        {/* ── Network Printer Section ── */}
        <SectionHeader label="Network Printer" colors={colors} fs={fs} />
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
          <View style={styles.cardRow}>
            <View style={[styles.cardRowText, { flex: 1 }]}>
              <Text style={[styles.rowTitle, fs.rowTitle, { color: colors.foreground }]}>Printer IP Address</Text>
              <TextInput
                value={printerIp}
                onChangeText={setPrinterIp}
                placeholder="192.168.1.100"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad"
                autoCapitalize="none"
                autoCorrect={false}
                style={{ fontFamily: "Inter_400Regular", fontSize: 14, color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 10, paddingVertical: 8, marginTop: 6, backgroundColor: colors.background }}
              />
              <Text style={[styles.rowSub, fs.rowSub, { color: colors.mutedForeground, marginTop: 6 }]}>
                Enter your network printer's IP address. The print dialog will connect to it automatically.
              </Text>
            </View>
          </View>
          <View style={{ padding: 14, paddingTop: 10 }}>
            <Pressable
              onPress={handleSavePrinter}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: printerSaved ? "#16a34a" : colors.primary, borderRadius: colors.radius, paddingVertical: 12, opacity: pressed ? 0.7 : 1 })}
            >
              <Feather name={printerSaved ? "check" : "printer"} size={16} color="#fff" />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>{printerSaved ? "Saved!" : "Save Printer"}</Text>
            </Pressable>
          </View>
        </View>

        {/* ── Game Catalog Section ── */}
        <SectionHeader label="Game Catalog" colors={colors} fs={fs} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
            },
          ]}
        >
          <View style={styles.cardRow}>
            <View style={styles.cardRowText}>
              <Text style={[styles.rowTitle, fs.rowTitle, { color: colors.foreground }]}>
                Sync GA Lottery
              </Text>
              <Text
                style={[styles.rowSub, fs.rowSub, { color: colors.mutedForeground }]}
              >
                Fetch the latest scratch ticket games from the GA Lottery website
                and add any new ones to the Masterlist.
              </Text>
            </View>
            <Pressable
              onPress={handleSync}
              disabled={syncing}
              style={({ pressed }) => [
                styles.syncBtn,
                {
                  backgroundColor: colors.primary,
                  borderRadius: colors.radius,
                  opacity: pressed || syncing ? 0.65 : 1,
                },
              ]}
            >
              {syncing ? (
                <ActivityIndicator size="small" color={colors.primaryForeground} />
              ) : (
                <Feather name="refresh-cw" size={18} color={colors.primaryForeground} />
              )}
              <Text
                style={[
                  styles.syncBtnText,
                  fs.syncBtnText,
                  { color: colors.primaryForeground },
                ]}
              >
                {syncing ? "Syncing…" : "Sync Now"}
              </Text>
            </Pressable>
          </View>

          {syncMsg ? (
            <View
              style={[
                styles.syncMsgBox,
                {
                  backgroundColor: syncSuccess
                    ? colors.primary + "18"
                    : colors.destructive + "18",
                  borderTopColor: colors.border,
                },
              ]}
            >
              <Feather
                name={syncSuccess ? "check-circle" : "alert-circle"}
                size={15}
                color={syncSuccess ? colors.primary : colors.destructive}
              />
              <Text
                style={[
                  styles.syncMsgText,
                  fs.syncMsgText,
                  { color: syncSuccess ? colors.primary : colors.destructive },
                ]}
              >
                {syncMsg}
              </Text>
            </View>
          ) : null}
          <View style={[styles.cardRow, { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14 }]}>
            <View style={styles.cardRowText}>
              <Text style={[styles.rowTitle, fs.rowTitle, { color: colors.destructive }]}>
                Clear Game Catalog
              </Text>
              <Text style={[styles.rowSub, fs.rowSub, { color: colors.mutedForeground }]}>
                Remove all synced/custom games. Use this if wrong games appear in the Masterlist.
              </Text>
            </View>
            <Pressable
              onPress={handleClearCatalog}
              disabled={clearing}
              style={({ pressed }) => [
                styles.syncBtn,
                {
                  backgroundColor: colors.destructive,
                  borderRadius: colors.radius,
                  opacity: pressed || clearing ? 0.65 : 1,
                },
              ]}
            >
              {clearing ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Feather name="trash-2" size={18} color="#fff" />
              )}
              <Text style={[styles.syncBtnText, fs.syncBtnText, { color: "#fff" }]}>
                {clearing ? "Clearing…" : "Clear"}
              </Text>
            </Pressable>
          </View>
        </View>

        {/* ── License Section ── */}
        <SectionHeader label="License" colors={colors} fs={fs} />
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius, padding: 16, gap: 12 }]}>
          {isTrialUnlocked ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <Feather name="check-circle" size={20} color="#16a34a" />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: "#16a34a" }}>App Activated — Thank you!</Text>
            </View>
          ) : (
            <>
              <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: colors.mutedForeground, lineHeight: 18 }}>
                {daysRemaining > 0
                  ? `Free trial: ${daysRemaining} day${daysRemaining === 1 ? "" : "s"} remaining. Enter your unlock code to activate the full app.`
                  : "Your free trial has expired. Enter your unlock code to reactivate."}
              </Text>
              <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
                <TextInput
                  value={trialCode}
                  onChangeText={setTrialCode}
                  placeholder="Enter unlock code"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="characters"
                  style={{ flex: 1, fontFamily: "Inter_700Bold", fontSize: 15, color: colors.foreground, borderWidth: 1, borderColor: colors.border, borderRadius: colors.radius, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: colors.background }}
                />
                <Pressable
                  onPress={doUnlockTrial}
                  disabled={submittingCode || !trialCode.trim()}
                  style={({ pressed }) => ({ backgroundColor: colors.primary, borderRadius: colors.radius, paddingHorizontal: 16, paddingVertical: 12, opacity: (pressed || submittingCode || !trialCode.trim()) ? 0.6 : 1 })}
                >
                  <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: colors.primaryForeground }}>Activate</Text>
                </Pressable>
              </View>
              {trialCodeStatus && (
                <View style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: colors.radius, backgroundColor: trialCodeStatus.ok ? "#16a34a20" : colors.destructive + "20" }}>
                  <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: trialCodeStatus.ok ? "#16a34a" : colors.destructive }}>
                    {trialCodeStatus.ok ? "✓ " : "✗ "}{trialCodeStatus.text}
                  </Text>
                </View>
              )}
            </>
          )}
        </View>

        {/* ── About Section ── */}
        <SectionHeader label="About" colors={colors} fs={fs} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
            },
          ]}
        >
          <InfoRow
            label="App Name"
            value="GA Scratch Counter"
            colors={colors}
            fs={fs}
          />
          <Divider colors={colors} />
          <InfoRow label="Version" value={APP_VERSION} colors={colors} fs={fs} />
          <Divider colors={colors} />
          <CatalogStatusLine />
          <Divider colors={colors} />
          <InfoRow label="Platform" value={Platform.OS} colors={colors} fs={fs} />
          <Divider colors={colors} />
          <InfoRow
            label="License"
            value="Proprietary — All Rights Reserved"
            colors={colors}
            fs={fs}
          />
          <Divider colors={colors} />
          <InfoRow
            label="Data Source"
            value="GA Lottery (galottery.com)"
            colors={colors}
            fs={fs}
          />
        </View>

        {/* ── Scan Diagnostic Log ── */}
        <SectionHeader label="Scan Diagnostic Log" colors={colors} fs={fs} />
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius, padding: 16, gap: 10 }]}>
          <Text style={[{ fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 18, color: colors.mutedForeground }]}>
            Records every scan attempt with timestamp, digit count, and result. Use this to diagnose scanner problems — export the CSV and send it for analysis.
          </Text>
          <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
            <Pressable
              onPress={loadScanLog}
              style={[{ backgroundColor: colors.primary, borderRadius: colors.radius, paddingHorizontal: 16, paddingVertical: 10, alignItems: "center" }]}
            >
              {scanLogLoading
                ? <ActivityIndicator size="small" color="#fff" />
                : <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>Load Log ({scanLog.length})</Text>}
            </Pressable>
            {scanLog.length > 0 && (
              <>
                <Pressable
                  onPress={exportScanLog}
                  style={[{ backgroundColor: "#16a34a", borderRadius: colors.radius, paddingHorizontal: 16, paddingVertical: 10 }]}
                >
                  <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>Export CSV</Text>
                </Pressable>
                <Pressable
                  onPress={() => setScanLogExpanded(v => !v)}
                  style={[{ backgroundColor: colors.muted, borderRadius: colors.radius, paddingHorizontal: 16, paddingVertical: 10 }]}
                >
                  <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: colors.foreground }}>{scanLogExpanded ? "Hide" : "Preview"}</Text>
                </Pressable>
                <Pressable
                  onPress={handleClearScanLog}
                  style={[{ backgroundColor: "#dc2626", borderRadius: colors.radius, paddingHorizontal: 16, paddingVertical: 10 }]}
                >
                  <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>Clear</Text>
                </Pressable>
              </>
            )}
          </View>
          {scanLogExpanded && scanLog.length > 0 && (
            <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 6, padding: 8, maxHeight: 300 }}>
              <ScrollView nestedScrollEnabled showsVerticalScrollIndicator>
                {scanLog.slice(0, 50).map(entry => (
                  <View key={entry.id} style={{ paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                    <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 11, color: entry.event === "SCAN_OK" ? "#16a34a" : entry.event === "RECEIVED" ? colors.foreground : "#dc2626" }}>
                      {entry.event}  {entry.digits}d  Shift {entry.shift ?? "?"}
                    </Text>
                    <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: colors.mutedForeground }}>{entry.ts.replace("T", " ").slice(0, 19)}{entry.detail ? `  •  ${entry.detail}` : ""}</Text>
                    <Text style={{ fontFamily: "Inter_400Regular", fontSize: 10, color: colors.mutedForeground }} numberOfLines={1}>{entry.value}</Text>
                  </View>
                ))}
                {scanLog.length > 50 && <Text style={{ fontFamily: "Inter_400Regular", fontSize: 11, color: colors.mutedForeground, textAlign: "center", paddingTop: 6 }}>… and {scanLog.length - 50} more (export CSV for full log)</Text>}
              </ScrollView>
            </View>
          )}
          {scanLog.length === 0 && !scanLogLoading && (
            <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: colors.mutedForeground }}>No log loaded — tap Load Log to fetch entries.</Text>
          )}
        </View>

        {/* ── OTA Update Log ── */}
        <SectionHeader label="Update Log" colors={colors} fs={fs} />
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius, padding: 16, gap: 10 }]}>
          <Text style={[styles.rowSub, fs.rowSub, { color: colors.mutedForeground }]}>
            Check for the latest GA Lotto version here. This log shows recent update events.
          </Text>
          {otaStatus && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 8, padding: 10, backgroundColor: otaStatus.ok ? "#dcfce7" : "#fee2e2" }}>
              <Feather name={otaStatus.ok ? "check-circle" : "alert-circle"} size={16} color={otaStatus.ok ? "#15803d" : "#b91c1c"} />
              <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: otaStatus.ok ? "#15803d" : "#b91c1c", flex: 1 }}>{otaStatus.text}</Text>
            </View>
          )}
          <Pressable
            onPress={checkForUpdates}
            disabled={otaChecking}
            accessibilityRole="button"
            accessibilityLabel="Check for updates"
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 12, opacity: (pressed || otaChecking) ? 0.7 : 1 })}
          >
            {otaChecking ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="refresh-cw" size={16} color="#fff" />}
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>{otaChecking ? "Checking for Updates…" : "Check for Updates"}</Text>
          </Pressable>
          {otaLog.length === 0 ? (
            <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: colors.mutedForeground }}>
              No update events yet — will populate after first check (3s after app opens).
            </Text>
          ) : (
            otaLog.map((entry, i) => {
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
                `✗ Error`;
              return (
                <View key={i} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingVertical: 4, borderBottomWidth: i < otaLog.length - 1 ? 1 : 0, borderBottomColor: colors.border }}>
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
          {otaLog.length > 0 && (
            <Pressable onPress={() => { clearUpdateLog(); setOtaLog([]); }} style={({ pressed }) => ({ alignSelf: "flex-start", opacity: pressed ? 0.6 : 1 })}>
              <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: colors.mutedForeground }}>Clear log</Text>
            </Pressable>
          )}
        </View>

        {/* ── WiFi Transfer Section ── */}
        <SectionHeader label="WiFi Transfer" colors={colors} fs={fs} />
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius, padding: 16, gap: 12 }]}>
          <Text style={[styles.rowSub, fs.rowSub, { color: colors.mutedForeground }]}>
            Start a local server so any PC on the same WiFi can download your data in a browser — no cables or email needed.
          </Text>
          {!wifiUrl ? (
            <Pressable
              onPress={handleStartWifi}
              disabled={wifiStarting}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.primary, borderRadius: colors.radius, paddingVertical: 13, opacity: (pressed || wifiStarting) ? 0.65 : 1 })}
            >
              {wifiStarting
                ? <ActivityIndicator size="small" color="#fff" />
                : <Feather name="wifi" size={16} color="#fff" />}
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>
                {wifiStarting ? "Starting…" : "Start WiFi Server"}
              </Text>
            </Pressable>
          ) : (
            <View style={{ gap: 10 }}>
              <View style={{ backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 14, gap: 6 }}>
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 11, color: colors.mutedForeground, textTransform: "uppercase", letterSpacing: 0.5 }}>
                  On your PC, open this address in Chrome or Edge:
                </Text>
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 18, color: colors.primary, letterSpacing: 0.5 }} selectable>
                  {wifiUrl}
                </Text>
                <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: colors.mutedForeground }}>
                  Tap the address above to copy it. You will see download buttons for all your data files.
                </Text>
              </View>
              <Pressable
                onPress={handleStopWifi}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.destructive, borderRadius: colors.radius, paddingVertical: 12, opacity: pressed ? 0.7 : 1 })}
              >
                <Feather name="wifi-off" size={15} color="#fff" />
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>Stop Server</Text>
              </Pressable>
            </View>
          )}
          {wifiMsg && (
            <View style={{ paddingVertical: 8, paddingHorizontal: 12, borderRadius: colors.radius, backgroundColor: wifiMsg.ok ? "#16a34a20" : colors.destructive + "20" }}>
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: wifiMsg.ok ? "#16a34a" : colors.destructive }}>{wifiMsg.ok ? "✓ " : "✗ "}{wifiMsg.text}</Text>
            </View>
          )}
        </View>

        {/* ── Legal Section ── */}
        <SectionHeader label="Legal" colors={colors} fs={fs} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: colors.radius,
              padding: 16,
            },
          ]}
        >
          <Text
            style={[
              styles.legalText,
              fs.legalText,
              { color: colors.mutedForeground },
            ]}
          >
            GA Scratch Counter is an independent tool for tracking scratch-off
            lottery ticket inventory and sales. It is not affiliated with,
            endorsed by, or sponsored by the New Jersey Lottery or any government
            entity.
          </Text>
          <Text
            style={[
              styles.legalText,
              fs.legalText,
              { color: colors.mutedForeground, marginTop: 10 },
            ]}
          >
            Game data sourced from public GA Lottery listings. All game names,
            prices, and bundle sizes are subject to change by the GA Lottery.
          </Text>
        </View>
      </ScrollView>

      {/* PIN gate modal */}
      <Modal
        visible={!isUnlocked}
        transparent
        animationType="fade"
        onRequestClose={() => router.replace("/(tabs)")}
      >
        <View style={pinStyles.overlay}>
          <View
            style={[
              pinStyles.modal,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <View style={pinStyles.modalHeader}>
              <Feather
                name={forgotPinStep === "idle" ? "lock" : "rotate-ccw"}
                size={22}
                color={forgotPinStep === "confirm" ? colors.destructive : colors.primary}
              />
              <Text style={[pinStyles.modalTitle, { color: colors.foreground }]}>
                {forgotPinStep === "idle" ? "Manager Settings" : "Reset Manager PIN"}
              </Text>
            </View>

            {forgotPinStep === "idle" && (
              <>
                <Text style={[pinStyles.modalSub, { color: colors.mutedForeground }]}>
                  Enter your manager PIN to access Settings.
                </Text>

                <TextInput
                  ref={pinRef}
                  value={pin}
                  onChangeText={(v) => {
                    setPin(v);
                    setPinError("");
                  }}
                  placeholder={pinLoaded ? "Enter PIN" : "Loading…"}
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={4}
                  returnKeyType="go"
                  blurOnSubmit={false}
                  editable={pinLoaded}
                  onSubmitEditing={() => submitPin(pin)}
                  style={[
                    pinStyles.pinInput,
                    {
                      borderColor: pinError ? colors.destructive : colors.primary,
                      color: colors.foreground,
                      borderRadius: colors.radius,
                    },
                  ]}
                />

                {pinError ? (
                  <Text style={[pinStyles.pinError, { color: colors.destructive }]}>
                    {pinError}
                  </Text>
                ) : null}

                <View style={pinStyles.modalBtns}>
                  <Pressable
                    onPress={() => router.replace("/(tabs)")}
                    style={({ pressed }) => [
                      pinStyles.backBtn,
                      {
                        backgroundColor: colors.secondary,
                        borderRadius: colors.radius,
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Text style={[pinStyles.backBtnText, { color: colors.foreground }]}>
                      Go Back
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => submitPin(pin)}
                    disabled={!pinLoaded}
                    style={({ pressed }) => [
                      pinStyles.unlockBtn,
                      {
                        backgroundColor: colors.primary,
                        borderRadius: colors.radius,
                        opacity: pressed || !pinLoaded ? 0.5 : 1,
                      },
                    ]}
                  >
                    <Text style={[pinStyles.unlockBtnText, { color: colors.primaryForeground }]}>
                      Unlock
                    </Text>
                  </Pressable>
                </View>

                <Pressable
                  onPress={openForgotPin}
                  style={({ pressed }) => [pinStyles.forgotPinBtn, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Text style={[pinStyles.forgotPinText, { color: colors.mutedForeground }]}>
                    Forgot PIN?
                  </Text>
                </Pressable>
              </>
            )}

            {forgotPinStep === "confirm" && (
              <>
                <View style={[pinStyles.resetWarningBox, { backgroundColor: colors.destructive + "15", borderColor: colors.destructive + "40" }]}>
                  <Feather name="alert-triangle" size={16} color={colors.destructive} />
                  <Text style={[pinStyles.resetWarningText, { color: colors.destructive }]}>
                    This will reset the manager PIN back to the factory default. Type <Text style={{ fontFamily: "Inter_700Bold" }}>RESET</Text> below to confirm.
                  </Text>
                </View>

                <TextInput
                  ref={resetConfirmRef}
                  value={resetConfirmText}
                  onChangeText={setResetConfirmText}
                  placeholder="Type RESET to confirm"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="characters"
                  returnKeyType="go"
                  blurOnSubmit={false}
                  onSubmitEditing={submitPinReset}
                  style={[
                    pinStyles.pinInput,
                    {
                      borderColor: colors.destructive,
                      color: colors.foreground,
                      borderRadius: colors.radius,
                      fontSize: 18,
                      letterSpacing: 4,
                    },
                  ]}
                />

                <View style={pinStyles.modalBtns}>
                  <Pressable
                    onPress={cancelForgotPin}
                    style={({ pressed }) => [
                      pinStyles.backBtn,
                      {
                        backgroundColor: colors.secondary,
                        borderRadius: colors.radius,
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Text style={[pinStyles.backBtnText, { color: colors.foreground }]}>
                      Cancel
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={submitPinReset}
                    disabled={resetConfirmText.trim().toUpperCase() !== "RESET"}
                    style={({ pressed }) => [
                      pinStyles.unlockBtn,
                      {
                        backgroundColor: colors.destructive,
                        borderRadius: colors.radius,
                        opacity: pressed || resetConfirmText.trim().toUpperCase() !== "RESET" ? 0.5 : 1,
                      },
                    ]}
                  >
                    <Text style={[pinStyles.unlockBtnText, { color: "#fff" }]}>
                      Reset PIN
                    </Text>
                  </Pressable>
                </View>
              </>
            )}

            {forgotPinStep === "success" && (
              <View style={pinStyles.successBox}>
                <Feather name="check-circle" size={20} color={colors.primary} />
                <Text style={[pinStyles.successText, { color: colors.primary }]}>
                  PIN reset — logging you in now.
                </Text>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Change PIN modal */}
      <Modal
        visible={changePinVisible}
        transparent
        animationType="fade"
        onRequestClose={closeChangePinModal}
      >
        <View style={pinStyles.overlay}>
          <View
            style={[
              pinStyles.modal,
              {
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: colors.radius,
              },
            ]}
          >
            <View style={pinStyles.modalHeader}>
              <Feather name="key" size={22} color={colors.primary} />
              <Text style={[pinStyles.modalTitle, { color: colors.foreground }]}>
                Change Manager PIN
              </Text>
            </View>

            {changePinSuccess ? (
              <View style={pinStyles.successBox}>
                <Feather name="check-circle" size={20} color={colors.primary} />
                <Text style={[pinStyles.successText, { color: colors.primary }]}>
                  PIN updated successfully!
                </Text>
              </View>
            ) : (
              <>
                <Text style={[pinStyles.fieldLabel, { color: colors.mutedForeground }]}>
                  Current PIN
                </Text>
                <TextInput
                  ref={currentPinRef}
                  value={currentPin}
                  onChangeText={(v) => { setCurrentPin(v); setChangePinError(""); }}
                  placeholder="Current PIN"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={4}
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => newPinRef.current?.focus()}
                  style={[
                    pinStyles.pinInput,
                    {
                      borderColor: changePinError && changePinError.includes("Current") ? colors.destructive : colors.border,
                      color: colors.foreground,
                      borderRadius: colors.radius,
                    },
                  ]}
                />

                <Text style={[pinStyles.fieldLabel, { color: colors.mutedForeground }]}>
                  New PIN
                </Text>
                <TextInput
                  ref={newPinRef}
                  value={newPin}
                  onChangeText={(v) => { setNewPin(v); setChangePinError(""); }}
                  placeholder="New 4-digit PIN"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={4}
                  returnKeyType="next"
                  blurOnSubmit={false}
                  onSubmitEditing={() => confirmPinRef.current?.focus()}
                  style={[
                    pinStyles.pinInput,
                    {
                      borderColor: changePinError && changePinError.includes("4 digits") ? colors.destructive : colors.border,
                      color: colors.foreground,
                      borderRadius: colors.radius,
                    },
                  ]}
                />

                <Text style={[pinStyles.fieldLabel, { color: colors.mutedForeground }]}>
                  Confirm New PIN
                </Text>
                <TextInput
                  ref={confirmPinRef}
                  value={confirmPin}
                  onChangeText={(v) => { setConfirmPin(v); setChangePinError(""); }}
                  placeholder="Confirm new PIN"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={4}
                  returnKeyType="go"
                  blurOnSubmit={false}
                  onSubmitEditing={submitChangePin}
                  style={[
                    pinStyles.pinInput,
                    {
                      borderColor: changePinError && changePinError.includes("match") ? colors.destructive : colors.border,
                      color: colors.foreground,
                      borderRadius: colors.radius,
                    },
                  ]}
                />

                {changePinError ? (
                  <Text style={[pinStyles.pinError, { color: colors.destructive }]}>
                    {changePinError}
                  </Text>
                ) : null}

                <View style={pinStyles.modalBtns}>
                  <Pressable
                    onPress={closeChangePinModal}
                    style={({ pressed }) => [
                      pinStyles.backBtn,
                      {
                        backgroundColor: colors.secondary,
                        borderRadius: colors.radius,
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Text style={[pinStyles.backBtnText, { color: colors.foreground }]}>
                      Cancel
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={submitChangePin}
                    style={({ pressed }) => [
                      pinStyles.unlockBtn,
                      {
                        backgroundColor: colors.primary,
                        borderRadius: colors.radius,
                        opacity: pressed ? 0.7 : 1,
                      },
                    ]}
                  >
                    <Text style={[pinStyles.unlockBtnText, { color: colors.primaryForeground }]}>
                      Update PIN
                    </Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function SectionHeader({
  label,
  colors,
  fs,
}: {
  label: string;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
  fs: typeof phoneFs;
}) {
  return (
    <Text
      style={[
        styles.sectionHeader,
        fs.sectionHeader,
        { color: colors.mutedForeground },
      ]}
    >
      {label.toUpperCase()}
    </Text>
  );
}

function InfoRow({
  label,
  value,
  colors,
  fs,
}: {
  label: string;
  value: string;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
  fs: typeof phoneFs;
}) {
  return (
    <View style={styles.infoRow}>
      <Text
        style={[styles.infoLabel, fs.infoLabel, { color: colors.mutedForeground }]}
      >
        {label}
      </Text>
      <Text
        style={[styles.infoValue, fs.infoValue, { color: colors.foreground }]}
        numberOfLines={1}
      >
        {value}
      </Text>
    </View>
  );
}

function Divider({
  colors,
}: {
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
}) {
  return (
    <View style={[styles.divider, { backgroundColor: colors.border }]} />
  );
}

const phoneFs = StyleSheet.create({
  eyebrow: { fontSize: 11 },
  title: { fontSize: 28 },
  sectionHeader: { fontSize: 11 },
  rowTitle: { fontSize: 15 },
  rowSub: { fontSize: 13 },
  syncBtnText: { fontSize: 14 },
  syncMsgText: { fontSize: 13 },
  infoLabel: { fontSize: 13 },
  infoValue: { fontSize: 13 },
  legalText: { fontSize: 13 },
  lockBtnText: { fontSize: 13 },
});

const tabletFs = StyleSheet.create({
  eyebrow: { fontSize: 13 },
  title: { fontSize: 36 },
  sectionHeader: { fontSize: 13 },
  rowTitle: { fontSize: 17 },
  rowSub: { fontSize: 15 },
  syncBtnText: { fontSize: 16 },
  syncMsgText: { fontSize: 15 },
  infoLabel: { fontSize: 15 },
  infoValue: { fontSize: 15 },
  legalText: { fontSize: 15 },
  lockBtnText: { fontSize: 15 },
});

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { gap: 6 },
  pageHeader: { marginBottom: 10, flexDirection: "row", alignItems: "flex-end", gap: 12 },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 2,
  },
  countdownBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderWidth: 1,
  },
  countdownText: { fontFamily: "Inter_600SemiBold" },
  lockBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  lockBtnText: { fontFamily: "Inter_600SemiBold" },
  eyebrow: {
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  title: { fontFamily: "Inter_700Bold" },
  sectionHeader: {
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.7,
    marginTop: 18,
    marginBottom: 6,
    marginLeft: 4,
  },
  card: { borderWidth: 1, overflow: "hidden" },
  cardRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 14,
    padding: 16,
  },
  cardRowText: { flex: 1, gap: 4 },
  rowTitle: { fontFamily: "Inter_700Bold" },
  rowSub: { fontFamily: "Inter_400Regular", lineHeight: 20 },
  serverStatus: { flexDirection: "row", alignItems: "center", gap: 5 },
  serverDot: { width: 8, height: 8, borderRadius: 4 },
  serverStatusText: { fontFamily: "Inter_500Medium" },
  syncBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignSelf: "flex-start",
    marginTop: 2,
  },
  syncBtnText: { fontFamily: "Inter_600SemiBold" },
  syncMsgBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  syncMsgText: { fontFamily: "Inter_600SemiBold", flex: 1 },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  infoLabel: { fontFamily: "Inter_600SemiBold" },
  infoValue: { fontFamily: "Inter_400Regular", flex: 1, textAlign: "right" },
  divider: { height: 1, marginHorizontal: 16 },
  legalText: { fontFamily: "Inter_400Regular", lineHeight: 20 },
  timeoutOptions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  timeoutChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  timeoutChipText: { fontFamily: "Inter_600SemiBold" },
  defaultPinWarning: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 6,
    backgroundColor: "#fef3c7",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    alignSelf: "flex-start",
  },
  defaultPinWarningText: {
    fontFamily: "Inter_600SemiBold",
    fontSize: 12,
    color: "#b45309",
  },
});

const pinStyles = StyleSheet.create({
  overlay: {
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.55)",
    flex: 1,
    justifyContent: "center",
    padding: 32,
  },
  modal: { borderWidth: 1, gap: 14, maxWidth: 400, padding: 24, width: "100%" },
  modalHeader: { alignItems: "center", flexDirection: "row", gap: 10 },
  modalTitle: { fontFamily: "Inter_700Bold", fontSize: 20 },
  modalSub: { fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 20 },
  fieldLabel: { fontFamily: "Inter_600SemiBold", fontSize: 12, letterSpacing: 0.5, textTransform: "uppercase" },
  pinInput: {
    borderWidth: 2,
    fontFamily: "Inter_700Bold",
    fontSize: 28,
    letterSpacing: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    textAlign: "center",
  },
  pinError: { fontFamily: "Inter_600SemiBold", fontSize: 13, textAlign: "center" },
  modalBtns: { flexDirection: "row", gap: 10, marginTop: 4 },
  backBtn: { alignItems: "center", flex: 1, paddingVertical: 14 },
  backBtnText: { fontFamily: "Inter_700Bold", fontSize: 15 },
  unlockBtn: { alignItems: "center", flex: 1, paddingVertical: 14 },
  unlockBtnText: { fontFamily: "Inter_700Bold", fontSize: 15 },
  successBox: { alignItems: "center", flexDirection: "row", gap: 10, justifyContent: "center", paddingVertical: 16 },
  successText: { fontFamily: "Inter_600SemiBold", fontSize: 16 },
  forgotPinBtn: { alignItems: "center", paddingVertical: 4 },
  forgotPinText: { fontFamily: "Inter_400Regular", fontSize: 13 },
  resetWarningBox: {
    borderWidth: 1,
    borderRadius: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    padding: 12,
  },
  resetWarningText: { fontFamily: "Inter_400Regular", fontSize: 13, lineHeight: 19, flex: 1 },
});
