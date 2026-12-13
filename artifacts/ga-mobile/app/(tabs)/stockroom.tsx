import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Audio } from "expo-av";
import { CameraView, useCameraPermissions } from "expo-camera";

import { useInventory } from "@/contexts/InventoryContext";
import type { InventoryEntry } from "@/contexts/InventoryContext";
import { parseBarcode } from "@/utils/barcodeParser";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";

type ActiveCamera = "stock" | "activate" | null;

export default function StockroomScreen() {
  const colors = useColors();
  const { isTablet } = useIsTablet();
  const { stockroomBooks, addBook, moveToFloor, isLoading } = useInventory();

  // Form 1 — Add to Stock
  const [stockBarcode, setStockBarcode] = useState("");
  const stockBarcodeRef = useRef("");
  const [stockStatus, setStockStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const stockInputRef = useRef<TextInput>(null);
  const stockTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stockFocusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Form 2 — Activate
  const [activateBarcode, setActivateBarcode] = useState("");
  const activateBarcodeRef = useRef("");
  const [activateStatus, setActivateStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const activateInputRef = useRef<TextInput>(null);
  const activateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Camera
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [activeCamera, setActiveCamera] = useState<ActiveCamera>(null);
  const [camKey, setCamKey] = useState(0);
  const camScannedRef = useRef(false);

  const fs = {
    title: isTablet ? 22 : 18,
    sub: isTablet ? 15 : 13,
    label: isTablet ? 14 : 12,
    btn: isTablet ? 14 : 13,
  };

  useEffect(() => {
    Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
      staysActiveInBackground: false,
    }).catch(() => {});
  }, []);

  const beepSuccessRef = useRef<Audio.Sound | null>(null);
  const beepErrorRef = useRef<Audio.Sound | null>(null);
  useEffect(() => {
    Audio.Sound.createAsync(require("@/assets/sounds/beep_success.wav")).then(({ sound }) => { beepSuccessRef.current = sound; }).catch(() => {});
    Audio.Sound.createAsync(require("@/assets/sounds/beep_error.wav")).then(({ sound }) => { beepErrorRef.current = sound; }).catch(() => {});
    return () => {
      beepSuccessRef.current?.unloadAsync().catch(() => {});
      beepErrorRef.current?.unloadAsync().catch(() => {});
    };
  }, []);
  const playBeep = (type: "success" | "error") => {
    const sound = type === "success" ? beepSuccessRef.current : beepErrorRef.current;
    if (sound) { sound.replayAsync().catch(() => {}); return; }
    Audio.Sound.createAsync(
      type === "success" ? require("@/assets/sounds/beep_success.wav") : require("@/assets/sounds/beep_error.wav"),
      { shouldPlay: true }
    ).then(({ sound: s }) => { s.setOnPlaybackStatusUpdate((st) => { if (st.isLoaded && st.didJustFinish) s.unloadAsync().catch(() => {}); }); }).catch(() => {});
  };

  const showStockStatus = (ok: boolean, msg: string) => {
    if (stockTimer.current) clearTimeout(stockTimer.current);
    setStockStatus({ ok, msg });
    stockTimer.current = setTimeout(() => setStockStatus(null), 3500);
  };

  const showActivateStatus = (ok: boolean, msg: string) => {
    if (activateTimer.current) clearTimeout(activateTimer.current);
    setActivateStatus({ ok, msg });
    activateTimer.current = setTimeout(() => setActivateStatus(null), 3500);
  };

  const refocusStockBarcode = useCallback(() => {
    if (stockFocusTimer.current) clearTimeout(stockFocusTimer.current);
    stockFocusTimer.current = setTimeout(() => {
      stockInputRef.current?.focus();
      stockFocusTimer.current = null;
    }, 150);
  }, []);

  useFocusEffect(
    useCallback(() => {
      setTimeout(() => stockInputRef.current?.focus(), 200);
    }, [])
  );

  useEffect(() => {
    return () => {
      if (stockFocusTimer.current) clearTimeout(stockFocusTimer.current);
    };
  }, []);

  // ── Form 1: Add to Stockroom ──────────────────────────
  const doAddToStock = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    try {
      const entry = await addBook(trimmed, { inStock: true });
      playBeep("success");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showStockStatus(true, `✓ Added to Stockroom: ${entry.lname}  •  INSTid ${entry.instId}`);
    } catch (err) {
      playBeep("error");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg =
        err instanceof Error
          ? err.message.startsWith("Unknown game")
            ? "Game not in catalog — scan on Scan tab first."
            : err.message
          : "Please try again.";
      showStockStatus(false, msg);
    } finally {
      refocusStockBarcode();
    }
  };

  useEffect(() => {
    if (stockBarcodeRef.current.replace(/\D/g, "").length === 24) {
      const val = stockBarcodeRef.current;
      stockBarcodeRef.current = "";
      setStockBarcode("");
      void doAddToStock(val);
    }
  }, [stockBarcode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Form 2: Activate from Stockroom ──────────────────
  const doActivate = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;

    let parsed: ReturnType<typeof parseBarcode>;
    try {
      parsed = parseBarcode(trimmed);
    } catch {
      playBeep("error");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showActivateStatus(false, "Invalid barcode — scan the first ticket of the book.");
      return;
    }

    const book = stockroomBooks.find((b) => b.instId === parsed.instId);
    if (!book) {
      playBeep("error");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showActivateStatus(
        false,
        `INSTid ${parsed.instId} not in stockroom. Already active or not added yet.`
      );
      return;
    }

    setActivatingId(book.id);
    try {
      await moveToFloor(book.id);
      playBeep("success");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showActivateStatus(true, `✓ Activated to floor: ${book.lname}  •  INSTid ${book.instId}`);
    } catch {
      playBeep("error");
      showActivateStatus(false, "Could not activate — please try again.");
    } finally {
      setActivatingId(null);
    }
  };

  useEffect(() => {
    if (activateBarcodeRef.current.replace(/\D/g, "").length === 24) {
      const val = activateBarcodeRef.current;
      activateBarcodeRef.current = "";
      setActivateBarcode("");
      void doActivate(val);
    }
  }, [activateBarcode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Camera ────────────────────────────────────────────
  const openCamera = async (form: "stock" | "activate") => {
    if (!cameraPermission?.granted) {
      const { granted } = await requestCameraPermission();
      if (!granted) {
        if (form === "stock") showStockStatus(false, "Camera permission needed.");
        else showActivateStatus(false, "Camera permission needed.");
        return;
      }
    }
    camScannedRef.current = false;
    setCamKey((k) => k + 1);
    setActiveCamera(form);
  };

  const handleCameraScan = ({ data }: { data: string }) => {
    if (camScannedRef.current) return;
    if (data.replace(/\D/g, "").length !== 24) return;
    camScannedRef.current = true;
    const form = activeCamera;
    setActiveCamera(null);
    if (form === "stock") doAddToStock(data);
    else if (form === "activate") doActivate(data);
  };

  // ── List: tap Mark Active ─────────────────────────────
  const handleActivateFromList = (book: InventoryEntry) => {
    Alert.alert(
      "Mark Active",
      `Move "${book.lname}" (INSTid ${book.instId}) to the floor?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Mark Active",
          onPress: async () => {
            setActivatingId(book.id);
            try {
              await moveToFloor(book.id);
              showActivateStatus(true, `✓ Activated: ${book.lname}`);
            } catch {
              showActivateStatus(false, "Could not activate.");
            } finally {
              setActivatingId(null);
            }
          },
        },
      ]
    );
  };

  const sortedBooks = [...stockroomBooks].sort(
    (a, b) => b.lprice - a.lprice || a.lname.localeCompare(b.lname)
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* ── Header ── */}
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Feather name="package" size={22} color={colors.primary} />
          <Text style={[styles.headerTitle, { fontSize: fs.title, color: colors.foreground }]}>
            Stockroom
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: colors.primary + "20" }]}>
          <Text style={[styles.badgeText, { color: colors.primary }]}>
            {sortedBooks.length} waiting
          </Text>
        </View>
      </View>

      <FlatList
        data={sortedBooks}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl refreshing={false} onRefresh={() => {}} tintColor={colors.primary} />
        }
        ListHeaderComponent={
          <>
            {/* ── Form 1: Add to Stock ── */}
            <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.formTitleRow}>
                <Feather name="download" size={17} color={colors.primary} />
                <Text style={[styles.formTitle, { fontSize: fs.sub, color: colors.foreground }]}>
                  Add to Stockroom
                </Text>
              </View>
              <Text style={[styles.formHint, { fontSize: fs.label, color: colors.mutedForeground }]}>
                Scan a bundle barcode to receive it into stockroom.
              </Text>
              <View style={styles.inputRow}>
                <TextInput
                  ref={stockInputRef}
                  style={[
                    styles.input,
                    {
                      fontSize: fs.sub,
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                      color: colors.foreground,
                    },
                  ]}
                  value={stockBarcode}
                  onChangeText={(v) => { stockBarcodeRef.current = v; setStockBarcode(v); }}
                   placeholder="Scan barcode here"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  returnKeyType="done"
                  onSubmitEditing={() => { const val = stockBarcodeRef.current; stockBarcodeRef.current = ""; setStockBarcode(""); void doAddToStock(val); }}
                  autoCorrect={false}
                  autoCapitalize="none"
                />
                <Pressable
                  onPress={() => openCamera("stock")}
                  style={({ pressed }) => [
                    styles.camBtn,
                    { backgroundColor: colors.secondary, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <Feather name="camera" size={20} color={colors.foreground} />
                </Pressable>
              </View>
              {stockStatus && (
                <StatusFlash ok={stockStatus.ok} msg={stockStatus.msg} colors={colors} fontSize={fs.label} />
              )}
            </View>

            {/* ── Form 2: Activate ── */}
            <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.formTitleRow}>
                <Feather name="arrow-up-circle" size={17} color={colors.primary} />
                <Text style={[styles.formTitle, { fontSize: fs.sub, color: colors.foreground }]}>
                  Activate to Floor
                </Text>
              </View>
              <Text style={[styles.formHint, { fontSize: fs.label, color: colors.mutedForeground }]}>
                Scan a stockroom bundle barcode to move it to the floor.
              </Text>
              <View style={styles.inputRow}>
                <TextInput
                  ref={activateInputRef}
                  style={[
                    styles.input,
                    {
                      fontSize: fs.sub,
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                      color: colors.foreground,
                    },
                  ]}
                  value={activateBarcode}
                  onChangeText={(v) => { activateBarcodeRef.current = v; setActivateBarcode(v); }}
                  placeholder="Scan bundle barcode…"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="numeric"
                  returnKeyType="done"
                  onSubmitEditing={() => { const val = activateBarcodeRef.current; activateBarcodeRef.current = ""; setActivateBarcode(""); void doActivate(val); }}
                  autoCorrect={false}
                  autoCapitalize="none"
                />
                <Pressable
                  onPress={() => openCamera("activate")}
                  style={({ pressed }) => [
                    styles.camBtn,
                    { backgroundColor: colors.secondary, opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  <Feather name="camera" size={20} color={colors.foreground} />
                </Pressable>
              </View>
              {activateStatus && (
                <StatusFlash ok={activateStatus.ok} msg={activateStatus.msg} colors={colors} fontSize={fs.label} />
              )}
            </View>

            {/* ── List header ── */}
            {sortedBooks.length > 0 && (
              <Text
                style={[
                  styles.listLabel,
                  { fontSize: fs.label, color: colors.mutedForeground },
                ]}
              >
                {sortedBooks.length} book{sortedBooks.length !== 1 ? "s" : ""} in stockroom — tap to activate
              </Text>
            )}
          </>
        }
        ListEmptyComponent={
          isLoading ? (
            <View style={styles.emptyCenter}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : (
            <View style={styles.emptyCenter}>
              <Feather name="check-circle" size={44} color={colors.mutedForeground} />
              <Text style={[styles.emptyText, { fontSize: fs.sub, color: colors.mutedForeground }]}>
                Stockroom is empty
              </Text>
              <Text style={{ fontSize: 13, color: colors.mutedForeground, textAlign: "center", marginTop: 4, paddingHorizontal: 32, fontFamily: "Inter_400Regular" }}>
                Scan a bundle above to add books.
              </Text>
            </View>
          )
        }
        renderItem={({ item }) => (
          <View
            style={[
              styles.bookCard,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <View style={[styles.bookBar, { backgroundColor: colors.primary }]} />
            <View style={{ flex: 1, gap: 4, paddingVertical: 12 }}>
              <Text
                style={[styles.bookName, { fontSize: fs.sub, color: colors.foreground }]}
                numberOfLines={1}
              >
                {item.lname || "Unknown Game"}
              </Text>
              <View style={{ flexDirection: "row", gap: 10, flexWrap: "wrap" }}>
                <Text style={[styles.bookMeta, { fontSize: fs.label, color: colors.mutedForeground }]}>
                  Game #{item.lid}
                </Text>
                <Text style={[styles.bookMeta, { fontSize: fs.label, color: colors.mutedForeground }]}>
                  INSTid {item.instId}
                </Text>
                <Text style={[styles.bookMeta, { fontSize: fs.label, color: colors.mutedForeground }]}>
                  ${item.lprice} · {item.lbundle} tickets
                </Text>
              </View>
              <Text style={[styles.bookMeta, { fontSize: fs.label, color: colors.mutedForeground }]}>
                Added {new Date(item.addedAt).toLocaleDateString()}
              </Text>
            </View>
            <Pressable
              onPress={() => handleActivateFromList(item)}
              disabled={activatingId === item.id}
              style={({ pressed }) => [
                styles.markActiveBtn,
                {
                  backgroundColor: colors.primary,
                  opacity: pressed || activatingId === item.id ? 0.65 : 1,
                },
              ]}
            >
              {activatingId === item.id ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Feather name="arrow-up-circle" size={14} color="#fff" />
                  <Text style={[styles.markActiveBtnText, { fontSize: fs.btn }]}>Mark Active</Text>
                </>
              )}
            </Pressable>
          </View>
        )}
      />

      {/* ── Camera overlay ── */}
      {activeCamera !== null && (
        <View style={StyleSheet.absoluteFill}>
          <CameraView
            key={camKey}
            style={StyleSheet.absoluteFill}
            facing="back"
            autofocus="on"
            barcodeScannerSettings={{
              barcodeTypes: ["code128", "code39", "ean13", "ean8", "upc_a"],
            }}
            onBarcodeScanned={handleCameraScan}
          />
          <Pressable
            onPress={() => {
              camScannedRef.current = true;
              setActiveCamera(null);
            }}
            style={[styles.closeCamera, { backgroundColor: colors.card }]}
          >
            <Feather name="x" size={22} color={colors.foreground} />
          </Pressable>
          <View style={[styles.cameraLabel, { backgroundColor: "rgba(0,0,0,0.55)" }]}>
            <Text style={{ color: "#fff", fontFamily: "Inter_400Regular", fontSize: 14 }}>
              {activeCamera === "stock"
                ? "Scan bundle barcode to add to stockroom"
                : "Scan bundle barcode to activate to floor"}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

function StatusFlash({
  ok,
  msg,
  colors,
  fontSize,
}: {
  ok: boolean;
  msg: string;
  colors: ReturnType<typeof import("@/hooks/useColors").useColors>;
  fontSize: number;
}) {
  return (
    <View
      style={[
        statusStyles.bar,
        { backgroundColor: ok ? colors.primary + "18" : colors.destructive + "18" },
      ]}
    >
      <Feather
        name={ok ? "check-circle" : "alert-circle"}
        size={14}
        color={ok ? colors.primary : colors.destructive}
      />
      <Text
        style={[
          statusStyles.text,
          { fontSize, color: ok ? colors.primary : colors.destructive },
        ]}
        numberOfLines={2}
      >
        {msg}
      </Text>
    </View>
  );
}

const statusStyles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    marginTop: 6,
  },
  text: { fontFamily: "Inter_400Regular", flex: 1 },
});

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 56,
    paddingBottom: 14,
    borderBottomWidth: 1,
  },
  headerTitle: { fontFamily: "Inter_700Bold" },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  badgeText: { fontFamily: "Inter_700Bold", fontSize: 12 },

  formCard: {
    marginHorizontal: 16,
    marginTop: 16,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  formTitleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  formTitle: { fontFamily: "Inter_700Bold" },
  formHint: { fontFamily: "Inter_400Regular" },
  inputRow: { flexDirection: "row", gap: 10, alignItems: "center" },
  input: {
    flex: 1,
    height: 46,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    fontFamily: "Inter_400Regular",
  },
  camBtn: {
    width: 46,
    height: 46,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },

  listLabel: {
    fontFamily: "Inter_600SemiBold",
    marginHorizontal: 16,
    marginTop: 22,
    marginBottom: 8,
  },

  emptyCenter: { alignItems: "center", paddingTop: 48, gap: 10 },
  emptyText: { fontFamily: "Inter_700Bold" },

  bookCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 0,
    marginHorizontal: 16,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    overflow: "hidden",
  },
  bookBar: { width: 4, alignSelf: "stretch" },
  bookName: { fontFamily: "Inter_700Bold", marginLeft: 12 },
  bookMeta: { fontFamily: "Inter_400Regular", marginLeft: 12 },
  markActiveBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 9,
    margin: 12,
    marginLeft: 8,
  },
  markActiveBtnText: { fontFamily: "Inter_700Bold", color: "#fff" },

  closeCamera: {
    position: "absolute",
    top: 56,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  cameraLabel: {
    position: "absolute",
    bottom: 80,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
});
