import { Feather } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useColors } from "@/hooks/useColors";
import { clearUpdateLog, getUpdateLog, runOTACheck, type UpdateLogEntry } from "@/utils/updateLog";

export default function UpdateScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [otaLog, setOtaLog] = useState<UpdateLogEntry[]>([]);
  const [checking, setChecking] = useState(false);
  const [phase, setPhase] = useState<"checking" | "downloading">("checking");
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const safetyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    getUpdateLog().then(setOtaLog);
    return () => {
      if (pollTimer.current) clearInterval(pollTimer.current);
      if (safetyTimer.current) clearTimeout(safetyTimer.current);
    };
  }, []);

  const checkForUpdates = async () => {
    if (checking) return;
    setChecking(true);
    setPhase("checking");
    setStatus(null);
    safetyTimer.current = setTimeout(() => {
      setChecking(false);
      setStatus({ ok: false, text: "Taking too long — close and reopen the app, then try again." });
    }, 40000);
    pollTimer.current = setInterval(async () => {
      const log = await getUpdateLog();
      if (log[0]?.event === "update_found") setPhase("downloading");
    }, 800);

    try {
      await runOTACheck();
    } catch (error) {
      setStatus({ ok: false, text: error instanceof Error ? error.message : "Could not check for updates." });
    } finally {
      if (pollTimer.current) clearInterval(pollTimer.current);
      if (safetyTimer.current) clearTimeout(safetyTimer.current);
      pollTimer.current = null;
      safetyTimer.current = null;
      setChecking(false);
      const updated = await getUpdateLog();
      setOtaLog(updated);
      const top = updated[0];
      if (!status && !top) {
        setStatus({ ok: false, text: "No update result was received." });
      } else if (top?.event === "no_update") {
        setStatus({ ok: !top.detail, text: top.detail ?? "Already up to date." });
      } else if (top?.event === "applied") {
        setStatus({ ok: true, text: "Update applied. The app will reload." });
      }
    }
  };

  const eventLabel = (event: UpdateLogEntry["event"]) => {
    switch (event) {
      case "checked": return "Checked for update";
      case "update_found": return "Update found";
      case "downloaded": return "Downloaded";
      case "applied": return "Applied and reloaded";
      case "no_update": return "Already up to date";
      default: return "Update error";
    }
  };

  const eventColor = (event: UpdateLogEntry["event"]) =>
    event === "error" ? colors.destructive :
    event === "update_found" || event === "downloaded" ? "#2563eb" :
    event === "applied" ? "#16a34a" :
    colors.mutedForeground;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingTop: Platform.OS === "web" ? 87 : 20, paddingHorizontal: 20, paddingBottom: 100 + insets.bottom }}
    >
      <Text style={[styles.eyebrow, { color: colors.primary }]}>APP MAINTENANCE</Text>
      <Text style={[styles.title, { color: colors.foreground }]}>Update</Text>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        Keep GA Lotto current with the latest app improvements.
      </Text>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.cardHeading}>
          <View style={[styles.iconCircle, { backgroundColor: colors.primary + "18" }]}>
            <Feather name="download-cloud" size={25} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>GA Lotto Update</Text>
            <Text style={[styles.cardSubtitle, { color: colors.mutedForeground }]}>
              Check for and install the newest available version.
            </Text>
          </View>
        </View>

        {status && (
          <View style={[styles.status, { backgroundColor: status.ok ? "#dcfce7" : "#fee2e2" }]}>
            <Feather name={status.ok ? "check-circle" : "alert-circle"} size={16} color={status.ok ? "#15803d" : "#b91c1c"} />
            <Text style={[styles.statusText, { color: status.ok ? "#15803d" : "#b91c1c" }]}>{status.text}</Text>
          </View>
        )}

        <Pressable
          onPress={checkForUpdates}
          disabled={checking}
          accessibilityRole="button"
          accessibilityLabel="Check for updates"
          style={({ pressed }) => [styles.updateButton, { backgroundColor: colors.primary, opacity: pressed || checking ? 0.7 : 1 }]}
        >
          {checking ? (
            <>
              <ActivityIndicator size="small" color={colors.primaryForeground} />
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>
                {phase === "downloading" ? "Downloading update…" : "Checking for updates…"}
              </Text>
            </>
          ) : (
            <>
              <Feather name="refresh-cw" size={17} color={colors.primaryForeground} />
              <Text style={[styles.buttonText, { color: colors.primaryForeground }]}>Check for Updates</Text>
            </>
          )}
        </Pressable>
      </View>

      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <View style={styles.logHeading}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>Update History</Text>
          {otaLog.length > 0 && (
            <Pressable onPress={async () => { await clearUpdateLog(); setOtaLog([]); setStatus(null); }}>
              <Text style={[styles.clearText, { color: colors.destructive }]}>Clear</Text>
            </Pressable>
          )}
        </View>
        {otaLog.length === 0 ? (
          <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No update checks yet.</Text>
        ) : (
          otaLog.slice(0, 10).map((entry, index) => (
            <View key={`${entry.ts}-${index}`} style={[styles.logRow, { borderBottomColor: colors.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.logEvent, { color: eventColor(entry.event) }]}>{eventLabel(entry.event)}</Text>
                {entry.detail ? <Text style={[styles.logDetail, { color: colors.mutedForeground }]}>{entry.detail}</Text> : null}
              </View>
              <Text style={[styles.logTime, { color: colors.mutedForeground }]}>
                {new Date(entry.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontFamily: "Inter_700Bold", fontSize: 12, letterSpacing: 1.1, marginBottom: 4 },
  title: { fontFamily: "Inter_700Bold", fontSize: 30, marginBottom: 4 },
  subtitle: { fontFamily: "Inter_400Regular", fontSize: 14, marginBottom: 18 },
  card: { borderWidth: 1, borderRadius: 14, padding: 16, marginBottom: 14 },
  cardHeading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  iconCircle: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center" },
  cardTitle: { fontFamily: "Inter_700Bold", fontSize: 17 },
  cardSubtitle: { fontFamily: "Inter_400Regular", fontSize: 12, marginTop: 3 },
  status: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 8, padding: 10, marginBottom: 12 },
  statusText: { fontFamily: "Inter_600SemiBold", fontSize: 13, flex: 1 },
  updateButton: { minHeight: 48, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  buttonText: { fontFamily: "Inter_700Bold", fontSize: 14 },
  logHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  clearText: { fontFamily: "Inter_700Bold", fontSize: 12 },
  emptyText: { fontFamily: "Inter_400Regular", fontSize: 13, paddingVertical: 8 },
  logRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingVertical: 9, borderBottomWidth: 1 },
  logEvent: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  logDetail: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 2 },
  logTime: { fontFamily: "Inter_400Regular", fontSize: 11 },
});