import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useRef, useState } from "react";
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useInventory } from "@/contexts/InventoryContext";
import type { InventoryEntry } from "@/contexts/InventoryContext";
import { parseBarcode } from "@/utils/barcodeParser";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";

function formatTime(value: string | null | undefined) {
  if (!value) return "—";
  const d = new Date(value);
  if (isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
}

export default function VendingScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isTablet } = useIsTablet();
  const { inventory, vendingBooks, markVending, unmarkVending } = useInventory();

  const [transferModal, setTransferModal] = useState(false);
  const [barcode, setBarcode] = useState("");
  const [modalStatus, setModalStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [pageStatus, setPageStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const inputRef = useRef<TextInput>(null);
  const barcodeRef = useRef("");
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showPageStatus = (ok: boolean, msg: string) => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
    setPageStatus({ ok, msg });
    statusTimer.current = setTimeout(() => setPageStatus(null), 3500);
  };

  const doTransfer = async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    try {
      const parsed = parseBarcode(trimmed);
      const match = inventory.find(e => e.instId === parsed.instId && e.active && !e.sold);
      if (!match) {
        setModalStatus({ ok: false, msg: `INSTid ${parsed.instId} not found in active inventory.` });
      } else if (match.vending) {
        setModalStatus({ ok: false, msg: `${match.lname} (${parsed.instId}) is already in vending.` });
      } else {
        await markVending(match.id);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setModalStatus({ ok: true, msg: `Moved to Vending: ${match.lname} • INSTid ${parsed.instId}` });
      }
    } catch {
      setModalStatus({ ok: false, msg: "Invalid barcode. Scan again." });
    }
    barcodeRef.current = "";
    setBarcode("");
    inputRef.current?.focus();
  };

  const confirmUnmark = (entry: InventoryEntry) => {
    Alert.alert(
      "Remove from Vending?",
      `${entry.lname} — INSTid ${entry.instId}\nThis will return the book to the Floor.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            await unmarkVending(entry.id);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            showPageStatus(true, `Removed from Vending: ${entry.lname}`);
          },
        },
      ]
    );
  };

  return (
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={[styles.content, { paddingTop: Platform.OS === "web" ? 80 : 20, paddingBottom: 110 + insets.bottom }]}
      keyboardShouldPersistTaps="handled"
    >
      {/* Header */}
      <View style={styles.hero}>
        <View>
          <Text style={[styles.eyebrow, { color: "#f59e0b" }]}>Machine inventory</Text>
          <Text style={[styles.title, isTablet && styles.titleTablet, { color: colors.foreground }]}>Vending</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable
            onPress={() => { barcodeRef.current = ""; setBarcode(""); setModalStatus(null); setTransferModal(true); }}
            style={{ backgroundColor: "#f59e0b", borderRadius: colors.radius, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 10 }}
          >
            <Feather name="shopping-cart" size={16} color="#fff" />
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 13, color: "#fff" }}>Transfer</Text>
          </Pressable>
          <View style={[styles.bubble, { backgroundColor: "#f59e0b22" }]}>
            <Text style={[styles.bubbleNum, isTablet && styles.bubbleNumTablet, { color: "#d97706" }]}>{vendingBooks.length}</Text>
            <Text style={[styles.bubbleLabel, { color: "#d97706" }]}>books</Text>
          </View>
        </View>
      </View>

      {/* Page status banner */}
      {pageStatus && (
        <View style={[styles.banner, { backgroundColor: pageStatus.ok ? colors.success : colors.destructive, borderRadius: colors.radius }]}>
          <Feather name={pageStatus.ok ? "check-circle" : "alert-circle"} size={16} color={pageStatus.ok ? colors.foreground : "#fff"} />
          <Text style={[styles.bannerText, { color: pageStatus.ok ? colors.foreground : "#fff" }]} numberOfLines={2}>{pageStatus.msg}</Text>
        </View>
      )}

      {/* Vending books list */}
      <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <Text style={[styles.label, { color: colors.foreground }]}>
          Books in Vending ({vendingBooks.length})
        </Text>

        {vendingBooks.length === 0 ? (
          <View style={[styles.empty, { borderColor: colors.border }]}>
            <Feather name="shopping-cart" size={28} color="#f59e0b" />
            <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No books in vending</Text>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>Tap "Transfer to Vending" to move books here</Text>
          </View>
        ) : (
          vendingBooks.map((entry) => (
            <View
              key={entry.id}
              style={[styles.bookCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}
            >
              <View style={[styles.barLeft, { backgroundColor: "#f59e0b" }]} />
              <View style={styles.bookBody}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <Text style={[styles.bookName, isTablet && styles.bookNameTablet, { color: colors.foreground }]} numberOfLines={1}>
                    {entry.lname}
                  </Text>
                  <View style={{ backgroundColor: "#f59e0b", borderRadius: 999, paddingHorizontal: 6, paddingVertical: 2 }}>
                    <Text style={{ fontFamily: "Inter_700Bold", fontSize: 10, color: "#fff" }}>Vending</Text>
                  </View>
                </View>
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                  Game {entry.lid} • ${entry.lprice} • {entry.lbundle}/book • INSTid {entry.instId}
                </Text>
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                  Added {formatTime(entry.addedAt)} • Last #: {String(entry.lastNo).padStart(3, "0")}
                </Text>
              </View>
              <Pressable
                onPress={() => confirmUnmark(entry)}
                style={({ pressed }) => [
                  styles.unmarkBtn,
                  { backgroundColor: colors.secondary, borderRadius: colors.radius, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Feather name="x" size={14} color="#f59e0b" />
                <Text style={{ fontFamily: "Inter_700Bold", fontSize: 10, color: "#f59e0b" }}>Remove</Text>
              </Pressable>
            </View>
          ))
        )}
      </View>

      {/* Transfer to Vending modal */}
      <Modal visible={transferModal} transparent animationType="fade" onRequestClose={() => setTransferModal(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <View style={styles.modalHeader}>
              <Feather name="shopping-cart" size={22} color="#f59e0b" />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Transfer to Vending</Text>
            </View>
            <Text style={[styles.hint, { color: colors.mutedForeground, marginBottom: 8 }]}>
              Scan a book barcode to move it to the Vending machine.
            </Text>
            {modalStatus && (
              <View style={[styles.banner, { backgroundColor: modalStatus.ok ? colors.success : colors.destructive, borderRadius: colors.radius, marginBottom: 8 }]}>
                <Feather name={modalStatus.ok ? "check-circle" : "alert-circle"} size={16} color={modalStatus.ok ? colors.foreground : "#fff"} />
                <Text style={[styles.bannerText, { color: modalStatus.ok ? colors.foreground : "#fff" }]} numberOfLines={3}>{modalStatus.msg}</Text>
              </View>
            )}
            <TextInput
              ref={inputRef}
              value={barcode}
              onChangeText={(value) => { barcodeRef.current = value; setBarcode(value); }}
              placeholder="Scan barcode here"
              placeholderTextColor={colors.mutedForeground}
              autoCorrect={false}
              autoFocus
              blurOnSubmit={false}
              keyboardType="number-pad"
              returnKeyType="go"
              maxLength={24}
              onSubmitEditing={() => {
                const value = barcodeRef.current;
                barcodeRef.current = "";
                setBarcode("");
                void doTransfer(value);
              }}
              style={[styles.input, { borderColor: "#f59e0b", color: colors.foreground, borderRadius: colors.radius }]}
            />
            <View style={styles.modalBtns}>
              <Pressable
                onPress={() => { setTransferModal(false); setModalStatus(null); }}
                style={({ pressed }) => [styles.modalBtn, { backgroundColor: colors.secondary, borderRadius: colors.radius, opacity: pressed ? 0.75 : 1 }]}
              >
                <Text style={[styles.modalBtnText, { color: colors.secondaryForeground }]}>Done</Text>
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
  content: { gap: 10, padding: 14 },
  hero: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  eyebrow: { fontFamily: "Inter_700Bold", fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase" },
  title: { fontFamily: "Inter_700Bold", fontSize: 26 },
  titleTablet: { fontSize: 38 },
  bubble: { alignItems: "center", borderRadius: 999, height: 60, justifyContent: "center", width: 60 },
  bubbleNum: { fontFamily: "Inter_700Bold", fontSize: 20 },
  bubbleNumTablet: { fontSize: 26 },
  bubbleLabel: { fontFamily: "Inter_700Bold", fontSize: 9, textTransform: "uppercase" },
  card: { borderWidth: 1, gap: 8, padding: 12 },
  label: { fontFamily: "Inter_700Bold", fontSize: 14 },
  bookCard: { borderWidth: 1, flexDirection: "row", overflow: "hidden", marginBottom: 6 },
  barLeft: { width: 4 },
  bookBody: { flex: 1, gap: 3, padding: 10 },
  bookName: { flex: 1, fontFamily: "Inter_700Bold", fontSize: 13 },
  bookNameTablet: { fontSize: 16 },
  unmarkBtn: { alignItems: "center", justifyContent: "center", gap: 3, padding: 10 },
  hint: { fontFamily: "Inter_400Regular", fontSize: 12 },
  empty: { alignItems: "center", borderWidth: 1, gap: 6, padding: 24, borderRadius: 8 },
  emptyTitle: { fontFamily: "Inter_700Bold", fontSize: 14 },
  banner: { alignItems: "center", flexDirection: "row", gap: 8, padding: 12 },
  bannerText: { flex: 1, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  input: { borderWidth: 2, fontFamily: "Inter_600SemiBold", fontSize: 18, paddingHorizontal: 14, paddingVertical: 12 },
  overlay: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", flex: 1, justifyContent: "center", padding: 24 },
  modal: { borderWidth: 1, gap: 8, padding: 20, width: "100%" },
  modalHeader: { alignItems: "center", flexDirection: "row", gap: 8, marginBottom: 4 },
  modalTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  modalBtns: { flexDirection: "row", gap: 10, marginTop: 8 },
  modalBtn: { alignItems: "center", flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 12 },
  modalBtnText: { fontFamily: "Inter_700Bold", fontSize: 14 },
});
