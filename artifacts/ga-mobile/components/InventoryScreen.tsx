import { Feather } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useFocusEffect, useRouter } from "expo-router";
import * as Haptics from "expo-haptics";
import { Audio } from "expo-av";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import type { InventoryEntry } from "@/contexts/InventoryContext";
import { useInventory } from "@/contexts/InventoryContext";
import { useUserCatalog, makeGameEntry } from "@/contexts/UserCatalogContext";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";
import { parseBarcode } from "@/utils/barcodeParser";
import { gaInvoiceInstIdsMatch, normalizeGaInvoiceGameId, normalizeGaInvoiceInstId } from "@/utils/invoiceMatching";
import { getServerDomain } from "@/utils/managerEmail";
import { getInvoiceHistory, saveInvoiceRecord, type InvoiceRecord } from "@/utils/invoiceHistory";
import { checkServerHealth } from "@/utils/serverHealth";

type Tab = "stockroom" | "activation" | "invoice";
type CameraMode = "stockroom" | "activation" | "invoice" | null;
type InvoiceItem = {
  gameId: string;
  instId: string;
  lname: string;
  lprice: number;
  lbundle: number;
  found: boolean;
};

function StatusMessage({ ok, message, muted }: { ok: boolean; message: string; muted: string }) {
  return (
    <View style={[styles.status, { backgroundColor: ok ? "#dcfce7" : "#fee2e2" }]}>
      <Feather name={ok ? "check-circle" : "alert-circle"} size={15} color={ok ? "#15803d" : "#b91c1c"} />
      <Text style={{ flex: 1, fontFamily: "Inter_600SemiBold", fontSize: 12, color: ok ? "#15803d" : "#b91c1c" }}>
        {message || muted}
      </Text>
    </View>
  );
}

function BookCard({
  book,
  action,
  onAction,
  colors,
  fs,
}: {
  book: InventoryEntry;
  action?: string;
  onAction?: () => void;
  colors: ReturnType<typeof useColors>;
  fs: number;
}) {
  return (
    <View style={[styles.bookCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={{ color: colors.foreground, fontSize: fs, fontFamily: "Inter_700Bold" }} numberOfLines={1}>
          {book.lname}
        </Text>
        <Text style={{ color: colors.mutedForeground, fontSize: fs - 2, fontFamily: "Inter_400Regular" }}>
          Game {book.lid} · ${book.lprice} · {book.lbundle}/book
        </Text>
        <Text style={{ color: colors.mutedForeground, fontSize: fs - 2, fontFamily: "Inter_400Regular" }}>
          INSTid {book.instId}
        </Text>
      </View>
      {action && onAction && (
        <Pressable
          onPress={onAction}
          style={({ pressed }) => [styles.bookAction, { backgroundColor: colors.primary, opacity: pressed ? 0.7 : 1 }]}
        >
          <Feather name="arrow-up-circle" size={16} color={colors.primaryForeground} />
          <Text style={{ color: colors.primaryForeground, fontSize: fs - 2, fontFamily: "Inter_700Bold" }}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

export default function InventoryScreen() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isTablet } = useIsTablet();
  const {
    stockroomBooks,
    addBook,
    addManualEntry,
    moveToFloor,
    findByInstId,
    isLoading,
  } = useInventory();
  const { findGame, addUserGame } = useUserCatalog();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [tab, setTab] = useState<Tab>("stockroom");
  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [cameraKey, setCameraKey] = useState(0);
  const [stockBarcode, setStockBarcode] = useState("");
  const [activationBarcode, setActivationBarcode] = useState("");
  const stockBarcodeInputRef = useRef<TextInput>(null);
  const stockBarcodeRef = useRef("");
  const activationBarcodeRef = useRef("");
  const beepSuccessRef = useRef<Audio.Sound | null>(null);
  const beepErrorRef = useRef<Audio.Sound | null>(null);
  const [stockStatus, setStockStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [activationStatus, setActivationStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [invoiceScanning, setInvoiceScanning] = useState(false);
  const [invoiceResults, setInvoiceResults] = useState<InvoiceItem[]>([]);
  const [invoiceMeta, setInvoiceMeta] = useState({ invoiceNumber: "", orderedDate: "", totalPacks: 0, totalAmount: 0 });
  const [invoiceConfirmVisible, setInvoiceConfirmVisible] = useState(false);
  const [invoiceHistory, setInvoiceHistory] = useState<InvoiceRecord[]>([]);
  const [invoiceDetail, setInvoiceDetail] = useState<InvoiceRecord | null>(null);
  const [serverStatus, setServerStatus] = useState<"checking" | "online" | "offline">("checking");
  // Add-game-from-invoice state
  const [addGameItem, setAddGameItem] = useState<InvoiceItem | null>(null);
  const [addGameName, setAddGameName] = useState("");
  const [addGamePrice, setAddGamePrice] = useState("5");
  const [addGameSaving, setAddGameSaving] = useState(false);

  const fs = isTablet ? 16 : 14;
  const fsLabel = isTablet ? 13 : 11;
  const sortedStockroom = useMemo(
    () => [...stockroomBooks].sort((a, b) => b.lprice - a.lprice || a.lname.localeCompare(b.lname)),
    [stockroomBooks],
  );

  const stockroomFocusAllowed =
    tab === "stockroom" &&
    cameraMode === null &&
    !invoiceConfirmVisible &&
    addGameItem === null;
  const stockroomFocusAllowedRef = useRef(stockroomFocusAllowed);

  useEffect(() => {
    stockroomFocusAllowedRef.current = stockroomFocusAllowed;
  }, [stockroomFocusAllowed]);

  const focusStockBarcode = useCallback(() => {
    // The Stockroom input can be remounted after a scan, modal close, or tab
    // change. Retry across the render/animation boundary so the next scanner
    // read always goes into the barcode field.
    const timers = [80, 220, 500].map((delay) =>
      setTimeout(() => {
        const input = stockBarcodeInputRef.current;
        if (stockroomFocusAllowedRef.current && input && !input.isFocused()) input.focus();
      }, delay),
    );
    return () => timers.forEach(clearTimeout);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (tab !== "stockroom") return undefined;
      return focusStockBarcode();
    }, [focusStockBarcode, tab]),
  );

  useEffect(() => {
    if (!stockroomFocusAllowed) return undefined;

    const focusWatcher = setInterval(() => {
      const input = stockBarcodeInputRef.current;
      if (stockroomFocusAllowedRef.current && input && !input.isFocused()) input.focus();
    }, 100);

    return () => clearInterval(focusWatcher);
  }, [stockroomFocusAllowed]);

  useEffect(() => {
    if (tab !== "stockroom" || invoiceConfirmVisible || addGameItem !== null) return undefined;
    return focusStockBarcode();
  }, [addGameItem, focusStockBarcode, invoiceConfirmVisible, stockroomBooks.length, tab]);

  useEffect(() => {
    getInvoiceHistory().then(setInvoiceHistory).catch(() => undefined);
  }, []);

  useEffect(() => {
    Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
      staysActiveInBackground: false,
    }).catch(() => undefined);
    Audio.Sound.createAsync(require("@/assets/sounds/beep_success.wav")).then(({ sound }) => { beepSuccessRef.current = sound; }).catch(() => undefined);
    Audio.Sound.createAsync(require("@/assets/sounds/beep_error.wav")).then(({ sound }) => { beepErrorRef.current = sound; }).catch(() => undefined);
    return () => {
      beepSuccessRef.current?.unloadAsync().catch(() => undefined);
      beepErrorRef.current?.unloadAsync().catch(() => undefined);
    };
  }, []);

  const playBeep = (type: "success" | "error") => {
    const sound = type === "success" ? beepSuccessRef.current : beepErrorRef.current;
    if (sound) {
      sound.replayAsync().catch(() => undefined);
      return;
    }
    Audio.Sound.createAsync(
      type === "success" ? require("@/assets/sounds/beep_success.wav") : require("@/assets/sounds/beep_error.wav"),
      { shouldPlay: true },
    ).then(({ sound: fallbackSound }) => {
      fallbackSound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) fallbackSound.unloadAsync().catch(() => undefined);
      });
    }).catch(() => undefined);
  };

  useEffect(() => {
    if (tab !== "invoice") return;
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
    return () => { active = false; };
  }, [tab]);

  const openCamera = async (mode: CameraMode) => {
    setCameraMode(mode);
    if (!permission?.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        setCameraMode(null);
        Alert.alert("Camera permission needed", "Allow camera access to scan barcodes and delivery invoices.");
        return;
      }
    }
    setCameraKey((value) => value + 1);
  };

  const addToStockroom = async (value: string) => {
    const raw = value.trim();
    if (!raw) return;
    try {
      const entry = await addBook(raw, { inStock: true });
      playBeep("success");
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setStockStatus({ ok: true, message: `Added ${entry.lname} · INSTid ${entry.instId}` });
      stockBarcodeRef.current = "";
      setStockBarcode("");
    } catch (error) {
      playBeep("error");
      setStockStatus({ ok: false, message: error instanceof Error ? error.message : "Could not add this bundle." });
    } finally {
      focusStockBarcode();
    }
  };

  useEffect(() => {
    if (stockBarcodeRef.current.replace(/\D/g, "").length === 24) {
      const value = stockBarcodeRef.current;
      stockBarcodeRef.current = "";
      setStockBarcode("");
      void addToStockroom(value);
    }
  }, [stockBarcode]); // eslint-disable-line react-hooks/exhaustive-deps

  const activateBundle = async (value: string) => {
    const raw = value.trim();
    if (!raw) return;
    try {
      const parsed = parseBarcode(raw);
       const exactBook = findByInstId(parsed.instId);
       const compatibleBooks = stockroomBooks.filter((entry) => gaInvoiceInstIdsMatch(entry.instId, parsed.instId));
       const book = exactBook ?? (compatibleBooks.length === 1 ? compatibleBooks[0] : undefined);
       if (!exactBook && compatibleBooks.length > 1) {
         throw new Error(`Multiple GA stockroom books match INSTid ${parsed.instId}. Scan the invoice again with the full pack number.`);
       }
       if (!book) throw new Error(`INSTid ${parsed.instId} is not in GA stockroom.`);
      if (!book.inStock) throw new Error(`${book.lname} is already active on the floor.`);
      await activateBook(book);
       activationBarcodeRef.current = "";
      setActivationBarcode("");
    } catch (error) {
      playBeep("error");
      setActivationStatus({ ok: false, message: error instanceof Error ? error.message : "Could not activate this bundle." });
    }
  };

  useEffect(() => {
    if (activationBarcodeRef.current.replace(/\D/g, "").length === 24) {
      const value = activationBarcodeRef.current;
      activationBarcodeRef.current = "";
      setActivationBarcode("");
      void activateBundle(value);
    }
  }, [activationBarcode]); // eslint-disable-line react-hooks/exhaustive-deps

  const activateBook = async (book: InventoryEntry) => {
    await moveToFloor(book.id);
    playBeep("success");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setActivationStatus({ ok: true, message: `Activated ${book.lname} · INSTid ${book.instId}` });
  };

  const onBarcodeScanned = ({ data }: { data: string }) => {
    const mode = cameraMode;
    if (mode !== "stockroom" && mode !== "activation") return;
    setCameraMode(null);
    if (mode === "stockroom") void addToStockroom(data);
    else void activateBundle(data);
  };

  const captureInvoice = async () => {
    if (!cameraRef.current || invoiceScanning) return;
    setInvoiceScanning(true);
    try {
      const photo = await cameraRef.current.takePictureAsync({ base64: true, quality: 0.85 });
      if (!photo?.base64) throw new Error("Could not capture the invoice image.");
      setCameraMode(null);
      const domain = await getServerDomain();
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 45000);
      const response = await fetch(`https://${domain}/api/invoice/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: photo.base64 }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!response.ok) throw new Error(`Invoice scan failed (server ${response.status}).`);
      const result = await response.json() as {
        invoiceNumber?: string;
        orderedDate?: string;
        totalPacks?: number;
        totalAmount?: number;
        games?: Array<{ gameId: string; name: string; price: number; bundle: number }>;
        items?: Array<{ gameId: string; instId: string }>;
      };
      if (!result.items?.length) throw new Error("No bundles were read. Keep the whole invoice in view and try again.");
      const games = new Map((result.games ?? []).map((game) => [normalizeGaInvoiceGameId(game.gameId), game]));
      const items: InvoiceItem[] = result.items.map((item) => {
        const gameId = normalizeGaInvoiceGameId(item.gameId);
        const stateGame = findGame(gameId);
        const invoiceGame = games.get(gameId);
        return {
          gameId,
          instId: normalizeGaInvoiceInstId(item.instId),
          lname: stateGame?.lname ?? invoiceGame?.name ?? `GA game ${gameId}`,
          lprice: stateGame?.lprice ?? invoiceGame?.price ?? 0,
          lbundle: stateGame?.lbundle ?? invoiceGame?.bundle ?? 0,
          found: Boolean(stateGame ?? (invoiceGame && invoiceGame.price > 0 && invoiceGame.bundle > 0)),
        };
      });
      setInvoiceMeta({
        invoiceNumber: result.invoiceNumber ?? "",
        orderedDate: result.orderedDate ?? "",
        totalPacks: result.totalPacks ?? 0,
        totalAmount: result.totalAmount ?? 0,
      });
      setInvoiceResults(items);
      setInvoiceConfirmVisible(true);
    } catch (error) {
      setCameraMode(null);
      Alert.alert("Invoice Scan Failed", error instanceof Error ? error.message : "Could not scan this invoice.");
    } finally {
      setInvoiceScanning(false);
    }
  };

  const openAddGame = (item: InvoiceItem) => {
    setAddGameItem(item);
    setAddGameName(item.lname.startsWith("GA game ") ? "" : item.lname);
    setAddGamePrice(item.lprice > 0 ? String(item.lprice) : "5");
  };

  const confirmAddGame = async () => {
    if (!addGameItem) return;
    const name = addGameName.trim();
    const price = parseFloat(addGamePrice);
    if (!name || isNaN(price) || price <= 0) return;
    setAddGameSaving(true);
    try {
      const entry = makeGameEntry(addGameItem.gameId, name, price);
      await addUserGame(entry);
      // Flip the matched item(s) to found so they're included when adding to stockroom
      setInvoiceResults((prev) =>
        prev.map((r) =>
          r.gameId === addGameItem.gameId
            ? { ...r, lname: entry.lname, lprice: entry.lprice, lbundle: entry.lbundle, found: true }
            : r,
        ),
      );
      setAddGameItem(null);
    } catch {
      Alert.alert("Could not save", "There was a problem saving the game. Please try again.");
    } finally {
      setAddGameSaving(false);
    }
  };

  const addInvoiceToStockroom = async () => {
    let added = 0;
    let skipped = 0;
    for (const item of invoiceResults.filter((result) => result.found)) {
      try {
        await addManualEntry({
          lid: item.gameId,
          lname: item.lname,
          lprice: item.lprice,
          lbundle: item.lbundle,
          instId: item.instId,
          inStock: true,
        });
        added += 1;
      } catch {
        skipped += 1;
      }
    }
    const record: InvoiceRecord = {
      id: String(Date.now()),
      invoiceNumber: invoiceMeta.invoiceNumber,
      orderedDate: invoiceMeta.orderedDate,
      scannedAt: new Date().toISOString(),
      totalBooks: invoiceResults.length,
      added,
      items: invoiceResults.map(({ gameId, instId, lname, found }) => ({ gameId, instId, lname, found })),
    };
    await saveInvoiceRecord(record);
    setInvoiceHistory((current) => [record, ...current].slice(0, 100));
    setInvoiceConfirmVisible(false);
    setInvoiceResults([]);
    setTab("stockroom");
    Alert.alert(
      "Done",
      `${added} book${added === 1 ? "" : "s"} added to GA stockroom.${skipped ? ` ${skipped} skipped.` : ""}`,
      [{ text: "OK", onPress: focusStockBarcode }],
    );
  };

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={[styles.tabBar, { backgroundColor: colors.card, borderBottomColor: colors.border, paddingTop: insets.top + 4 }]}>
        {([
          { key: "stockroom", label: "Stockroom", icon: "package" },
          { key: "activation", label: "Activation", icon: "arrow-up-circle" },
          { key: "invoice", label: "Invoice", icon: "file-text" },
        ] as const).map(({ key, label, icon }) => {
          const selected = tab === key;
          const selectedColor = key === "invoice" ? "#16a34a" : colors.primary;
          return (
            <Pressable
              key={key}
              onPress={() => setTab(key)}
              style={[styles.tabButton, { borderBottomColor: selected ? selectedColor : "transparent" }]}
            >
              <Feather name={icon} size={16} color={selected ? selectedColor : colors.mutedForeground} />
              <Text style={{ color: selected ? selectedColor : colors.mutedForeground, fontSize: fs, fontFamily: "Inter_600SemiBold" }}>{label}</Text>
              {key === "stockroom" && sortedStockroom.length > 0 && (
                <View style={[styles.tabBadge, { backgroundColor: colors.primary }]}><Text style={styles.tabBadgeText}>{sortedStockroom.length}</Text></View>
              )}
            </Pressable>
          );
        })}
        <Pressable onPress={() => router.push("/(tabs)/dashboard")} style={styles.reportButton}>
          <Feather name="bar-chart-2" size={20} color={colors.mutedForeground} />
        </Pressable>
      </View>

      {tab === "stockroom" && (
        <FlatList
          data={sortedStockroom}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 92 }]}
          ListHeaderComponent={
            <View style={[styles.scanCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={{ color: colors.foreground, fontSize: fs, fontFamily: "Inter_700Bold" }}>Add Bundle to Stockroom</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: fsLabel, fontFamily: "Inter_400Regular" }}>Scan a GA bundle barcode to receive it into stockroom.</Text>
              <View style={styles.scanRow}>
                <TextInput
                  ref={stockBarcodeInputRef}
                  value={stockBarcode}
                  onChangeText={(value) => { stockBarcodeRef.current = value; setStockBarcode(value); }}
                  onSubmitEditing={() => {
                    const value = stockBarcodeRef.current;
                    stockBarcodeRef.current = "";
                    setStockBarcode("");
                    void addToStockroom(value);
                  }}
                  placeholder="Scan barcode here"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  showSoftInputOnFocus={false}
                  autoFocus
                  testID="ga-stockroom-barcode-input"
                  style={[styles.scanInput, { color: colors.foreground, borderColor: colors.primary, backgroundColor: colors.background, fontSize: isTablet ? 18 : 16 }]}
                />
                <Pressable onPress={() => void openCamera("stockroom")} style={[styles.cameraButton, { backgroundColor: colors.primary }]}><Feather name="camera" size={20} color="#fff" /></Pressable>
              </View>
              {stockStatus && <StatusMessage {...stockStatus} muted="" />}
            </View>
          }
          ListEmptyComponent={
            isLoading ? <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 56 }} /> :
              <View style={styles.empty}><Feather name="inbox" size={40} color={colors.mutedForeground} /><Text style={{ color: colors.mutedForeground, fontSize: fs, fontFamily: "Inter_600SemiBold" }}>Stockroom is empty</Text><Text style={{ color: colors.mutedForeground, fontSize: fsLabel }}>Scan a bundle above to add books here.</Text></View>
          }
          renderItem={({ item }) => <BookCard book={item} colors={colors} fs={fs} />}
        />
      )}

      {tab === "activation" && (
        <FlatList
          data={sortedStockroom}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 92 }]}
          ListHeaderComponent={
            <View style={[styles.scanCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={{ color: colors.foreground, fontSize: fs, fontFamily: "Inter_700Bold" }}>Activate Bundle to Floor</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: fsLabel, fontFamily: "Inter_400Regular" }}>Scan a stockroom bundle barcode to move it to the floor.</Text>
              <View style={styles.scanRow}>
                <TextInput
                  value={activationBarcode}
                  onChangeText={(value) => { activationBarcodeRef.current = value; setActivationBarcode(value); }}
                  onSubmitEditing={() => {
                    const value = activationBarcodeRef.current;
                    activationBarcodeRef.current = "";
                    setActivationBarcode("");
                    void activateBundle(value);
                  }}
                  placeholder="Scan barcode here"
                  placeholderTextColor={colors.mutedForeground}
                  keyboardType="number-pad"
                  showSoftInputOnFocus={false}
                  style={[styles.scanInput, { color: colors.foreground, borderColor: colors.primary, backgroundColor: colors.background, fontSize: isTablet ? 18 : 16 }]}
                />
                <Pressable onPress={() => void openCamera("activation")} style={[styles.cameraButton, { backgroundColor: colors.primary }]}><Feather name="camera" size={20} color="#fff" /></Pressable>
              </View>
              {activationStatus && <StatusMessage {...activationStatus} muted="" />}
            </View>
          }
          ListEmptyComponent={
            isLoading ? <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 56 }} /> :
              <View style={styles.empty}><Feather name="check-circle" size={40} color={colors.mutedForeground} /><Text style={{ color: colors.mutedForeground, fontSize: fs, fontFamily: "Inter_600SemiBold" }}>Stockroom is empty</Text><Text style={{ color: colors.mutedForeground, fontSize: fsLabel }}>All books are already on the floor.</Text></View>
          }
          renderItem={({ item }) => <BookCard book={item} action="Activate" onAction={() => void activateBook(item)} colors={colors} fs={fs} />}
        />
      )}

      {tab === "invoice" && (
        <ScrollView contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 92 }]} keyboardShouldPersistTaps="handled">
          <View style={[styles.scanCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.titleRow}>
              <Text style={{ color: colors.foreground, fontSize: fs, fontFamily: "Inter_700Bold" }}>Scan Delivery Invoice</Text>
              <View style={styles.serverStatus}><View style={[styles.serverDot, { backgroundColor: serverStatus === "online" ? "#16a34a" : serverStatus === "offline" ? "#dc2626" : "#d97706" }]} /><Text style={{ color: serverStatus === "online" ? "#16a34a" : serverStatus === "offline" ? "#dc2626" : colors.mutedForeground, fontSize: fsLabel - 1, fontFamily: "Inter_500Medium" }}>{serverStatus === "online" ? "Server on" : serverStatus === "offline" ? "Server off" : "Checking…"}</Text></View>
            </View>
            <Text style={{ color: colors.mutedForeground, fontSize: fsLabel, fontFamily: "Inter_400Regular" }}>Frame the full GA delivery invoice, then tap Capture to take the photo.</Text>
            <Pressable disabled={invoiceScanning} onPress={() => void openCamera("invoice")} style={({ pressed }) => [styles.invoiceButton, { opacity: pressed || invoiceScanning ? 0.7 : 1 }]}>
              {invoiceScanning ? <ActivityIndicator color="#fff" size="small" /> : <Feather name="camera" size={20} color="#fff" />}
              <Text style={{ color: "#fff", fontSize: fs + 1, fontFamily: "Inter_700Bold" }}>{invoiceScanning ? "Scanning…" : "Scan Invoice"}</Text>
            </Pressable>
          </View>
          <View style={styles.recentHeader}><Text style={{ color: colors.foreground, fontSize: fs, fontFamily: "Inter_700Bold" }}>Recent Scans</Text>{invoiceHistory.length > 0 && <Text style={{ color: "#16a34a", fontSize: fsLabel }}>Tap an invoice to view</Text>}</View>
          {invoiceHistory.length === 0 ? <View style={styles.empty}><Feather name="file-text" size={36} color={colors.mutedForeground} /><Text style={{ color: colors.mutedForeground, fontSize: fsLabel }}>No invoices scanned yet.</Text></View> :
            invoiceHistory.slice(0, 5).map((record) => <Pressable key={record.id} onPress={() => setInvoiceDetail(record)} style={[styles.scanCard, { backgroundColor: colors.card, borderColor: colors.border }]}><Text style={{ color: colors.foreground, fontSize: fs, fontFamily: "Inter_600SemiBold" }}>Invoice #{record.invoiceNumber || "—"}</Text><Text style={{ color: colors.mutedForeground, fontSize: fsLabel }}>{record.orderedDate ? `Ordered: ${record.orderedDate} · ` : ""}{record.totalBooks} books · {record.added} added</Text></Pressable>)
          }
        </ScrollView>
      )}

      <Modal visible={cameraMode !== null} animationType="slide" onRequestClose={() => setCameraMode(null)}>
        <View style={{ flex: 1, backgroundColor: "#000" }}>
          <CameraView
            key={cameraKey}
            ref={cameraRef}
            style={{ flex: 1 }}
            facing="back"
            onBarcodeScanned={cameraMode === "invoice" ? undefined : onBarcodeScanned}
          />
          <View style={styles.cameraOverlay}>
            <Text style={styles.cameraTitle}>{cameraMode === "invoice" ? "Frame the full delivery invoice" : "Point at the bundle barcode"}</Text>
            {cameraMode === "invoice" && <Pressable onPress={() => void captureInvoice()} style={styles.captureButton}><Feather name="camera" size={24} color="#111" /><Text style={styles.captureText}>Capture</Text></Pressable>}
            <Pressable onPress={() => setCameraMode(null)} style={styles.closeCamera}><Text style={styles.closeText}>Cancel</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={invoiceConfirmVisible} transparent animationType="fade" onRequestClose={() => setInvoiceConfirmVisible(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.confirmCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ color: colors.foreground, fontSize: 18, fontFamily: "Inter_700Bold" }}>Invoice Scan Results</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>{invoiceMeta.invoiceNumber ? `Invoice: ${invoiceMeta.invoiceNumber}` : "Delivery invoice"}{invoiceMeta.orderedDate ? ` · ${invoiceMeta.orderedDate}` : ""}</Text>
            <Text style={{ color: colors.foreground, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>{invoiceResults.length} books found · {invoiceResults.filter((item) => item.found).length} ready to add</Text>
            <ScrollView style={{ maxHeight: 240 }}>
              {invoiceResults.map((item) => (
                <View key={`${item.gameId}-${item.instId}`} style={[styles.resultRow, { borderBottomColor: colors.border }]}>
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={{ color: colors.foreground, fontSize: 12 }}>{item.lname} · {item.instId}</Text>
                    {!item.found && (
                      <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Game {item.gameId} — not in master list</Text>
                    )}
                  </View>
                  {item.found ? (
                    <Text style={{ color: "#16a34a", fontSize: 12, fontFamily: "Inter_600SemiBold" }}>Ready</Text>
                  ) : (
                    <Pressable
                      onPress={() => openAddGame(item)}
                      style={({ pressed }) => ({ backgroundColor: "#f59e0b", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4, opacity: pressed ? 0.7 : 1 })}
                    >
                      <Text style={{ color: "#fff", fontSize: 11, fontFamily: "Inter_700Bold" }}>+ Add to List</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </ScrollView>
            <View style={{ flexDirection: "row", gap: 10 }}><Pressable onPress={() => setInvoiceConfirmVisible(false)} style={[styles.modalButton, { backgroundColor: colors.secondary }]}><Text style={{ color: colors.secondaryForeground, fontFamily: "Inter_700Bold" }}>Cancel</Text></Pressable><Pressable onPress={() => void addInvoiceToStockroom()} style={[styles.modalButton, { backgroundColor: colors.primary, flex: 2 }]}><Text style={{ color: colors.primaryForeground, fontFamily: "Inter_700Bold" }}>Add to Stockroom</Text></Pressable></View>
          </View>
        </View>
      </Modal>

      {/* Add-game-from-invoice modal */}
      <Modal visible={addGameItem !== null} transparent animationType="fade" onRequestClose={() => setAddGameItem(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.confirmCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={{ color: colors.foreground, fontSize: 17, fontFamily: "Inter_700Bold" }}>Add to Master List</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>Game {addGameItem?.gameId} · fill in details and tap Save.</Text>
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.foreground, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>Game Name</Text>
              <TextInput
                value={addGameName}
                onChangeText={setAddGameName}
                placeholder="e.g. $5 Lucky Cash"
                placeholderTextColor={colors.mutedForeground}
                style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, color: colors.foreground, fontFamily: "Inter_400Regular", fontSize: 14, backgroundColor: colors.background }}
                returnKeyType="next"
                autoCapitalize="words"
              />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={{ color: colors.foreground, fontSize: 13, fontFamily: "Inter_600SemiBold" }}>Price per Book ($)</Text>
              <TextInput
                value={addGamePrice}
                onChangeText={setAddGamePrice}
                placeholder="e.g. 5"
                placeholderTextColor={colors.mutedForeground}
                keyboardType="decimal-pad"
                style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, color: colors.foreground, fontFamily: "Inter_400Regular", fontSize: 14, backgroundColor: colors.background }}
                returnKeyType="done"
              />
              <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>Books/pack will be set automatically from the price.</Text>
            </View>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <Pressable onPress={() => setAddGameItem(null)} style={[styles.modalButton, { backgroundColor: colors.secondary }]}>
                <Text style={{ color: colors.secondaryForeground, fontFamily: "Inter_700Bold" }}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => void confirmAddGame()}
                disabled={addGameSaving || !addGameName.trim() || parseFloat(addGamePrice) <= 0}
                style={({ pressed }) => [styles.modalButton, { backgroundColor: "#16a34a", flex: 2, opacity: (pressed || addGameSaving || !addGameName.trim()) ? 0.6 : 1 }]}
              >
                {addGameSaving
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={{ color: "#fff", fontFamily: "Inter_700Bold" }}>Save to Master List</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={invoiceDetail !== null} transparent animationType="fade" onRequestClose={() => setInvoiceDetail(null)}>
        <View style={styles.modalOverlay}><View style={[styles.confirmCard, { backgroundColor: colors.card, borderColor: colors.border }]}><Text style={{ color: colors.foreground, fontSize: 18, fontFamily: "Inter_700Bold" }}>Invoice #{invoiceDetail?.invoiceNumber || "—"}</Text><Text style={{ color: colors.mutedForeground, fontSize: 13 }}>{invoiceDetail?.orderedDate || "No order date"} · {invoiceDetail?.totalBooks || 0} books</Text><Pressable onPress={() => setInvoiceDetail(null)} style={[styles.modalButton, { backgroundColor: colors.primary }]}><Text style={{ color: colors.primaryForeground, fontFamily: "Inter_700Bold" }}>Close</Text></Pressable></View></View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  tabBar: { flexDirection: "row", alignItems: "flex-end", borderBottomWidth: StyleSheet.hairlineWidth },
  tabButton: { flex: 1, minHeight: 48, paddingHorizontal: 5, paddingBottom: 10, flexDirection: "row", gap: 5, alignItems: "center", justifyContent: "center", borderBottomWidth: 3 },
  tabBadge: { minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  tabBadgeText: { color: "#fff", fontSize: 10, fontFamily: "Inter_700Bold" },
  reportButton: { width: 50, minHeight: 48, alignItems: "center", justifyContent: "center", paddingBottom: 8 },
  listContent: { padding: 16, gap: 10, flexGrow: 1 },
  scanCard: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 9 },
  scanRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  scanInput: { flex: 1, minHeight: 48, borderWidth: 1, borderRadius: 9, paddingHorizontal: 12, fontFamily: "Inter_400Regular" },
  cameraButton: { height: 48, width: 52, alignItems: "center", justifyContent: "center", borderRadius: 9 },
  status: { flexDirection: "row", gap: 8, alignItems: "center", padding: 10, borderRadius: 8 },
  empty: { flex: 1, minHeight: 190, alignItems: "center", justifyContent: "center", gap: 9, padding: 24 },
  bookCard: { borderWidth: 1, borderRadius: 12, padding: 13, flexDirection: "row", alignItems: "center", gap: 12 },
  bookAction: { borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10, gap: 4, alignItems: "center" },
  titleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  serverStatus: { flexDirection: "row", gap: 5, alignItems: "center" },
  serverDot: { width: 8, height: 8, borderRadius: 4 },
  invoiceButton: { marginTop: 5, borderRadius: 10, minHeight: 50, backgroundColor: "#16a34a", flexDirection: "row", gap: 10, alignItems: "center", justifyContent: "center" },
  recentHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 2 },
  cameraOverlay: { position: "absolute", bottom: 0, left: 0, right: 0, padding: 24, alignItems: "center", gap: 15, backgroundColor: "rgba(0,0,0,0.65)" },
  cameraTitle: { color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 15, textAlign: "center" },
  captureButton: { borderRadius: 24, paddingHorizontal: 22, minHeight: 48, backgroundColor: "#fff", flexDirection: "row", alignItems: "center", gap: 8 },
  captureText: { color: "#111", fontFamily: "Inter_700Bold" },
  closeCamera: { padding: 8 },
  closeText: { color: "#fff", fontFamily: "Inter_600SemiBold" },
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)", justifyContent: "center", padding: 20 },
  confirmCard: { borderWidth: 1, borderRadius: 14, padding: 18, gap: 12 },
  resultRow: { flexDirection: "row", gap: 8, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth },
  modalButton: { minHeight: 44, flex: 1, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
});
