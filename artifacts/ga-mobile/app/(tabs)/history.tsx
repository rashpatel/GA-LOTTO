import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useRef, useState } from "react";
import { FlatList, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BookCard } from "@/components/BookCard";
import { useInventory } from "@/contexts/InventoryContext";
import { useLogicGuard } from "@/contexts/LogicGuardContext";
import { useTickets } from "@/contexts/TicketContext";
import type { ShiftNumber } from "@/contexts/TicketContext";
import { usePin } from "@/contexts/PinContext";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";

export default function HistoryScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isTablet } = useIsTablet();
  const { books, deleteBook, clearBooks } = useTickets();
  const { clearInventory, inventory } = useInventory();
  const { clearGuard } = useLogicGuard();
  const { pin: managerPin, isLoaded: pinLoaded } = usePin();
  const [filterShift, setFilterShift] = useState<ShiftNumber | "all">("all");
  const [pinVisible, setPinVisible] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");
  const pinRef = useRef<TextInput>(null);

  const displayed = filterShift === "all" ? books : books.filter((b) => b.shift === filterShift);
  const hasAnyData = books.length > 0 || inventory.length > 0;

  const openPinModal = () => {
    if (!hasAnyData) return;
    setPin("");
    setPinError("");
    setPinVisible(true);
    setTimeout(() => pinRef.current?.focus(), 150);
  };

  const submitPin = async (value: string) => {
    if (!pinLoaded || managerPin === null) return;
    if (value !== managerPin) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setPinError("Wrong PIN — try again.");
      setPin("");
      setTimeout(() => pinRef.current?.focus(), 80);
      return;
    }
    setPinVisible(false);
    setPin("");
    setPinError("");
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    await clearBooks();
    await clearInventory();
    await clearGuard();
  };

  const fs: Partial<typeof tabletStyles> = isTablet ? tabletStyles : {};

  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: Platform.OS === "web" ? 67 : 0 }]}>
      <FlatList
        data={displayed}
        keyExtractor={(item) => item.id}
        numColumns={isTablet ? 2 : 1}
        key={isTablet ? "tablet" : "phone"}
        columnWrapperStyle={isTablet ? { gap: 12 } : undefined}
        contentContainerStyle={[styles.content, fs.content, { paddingBottom: 110 + insets.bottom }]}
        ListHeaderComponent={
          <View style={[styles.header, fs.header]}>
            <View style={styles.headerTop}>
              <View>
                <Text style={[styles.eyebrow, fs.eyebrow, { color: colors.primary }]}>Book scan log</Text>
                <Text style={[styles.title, fs.title, { color: colors.foreground }]}>History</Text>
              </View>
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityRole="button"
                  testID="clear-history-button"
                  onPress={openPinModal}
                  style={({ pressed }) => [
                    styles.clearButton,
                    fs.clearButton,
                    { backgroundColor: colors.secondary, borderRadius: colors.radius, opacity: pressed ? 0.65 : hasAnyData ? 1 : 0.35 },
                  ]}
                >
                  <Feather name="trash-2" size={isTablet ? 24 : 18} color={colors.destructive} />
                </Pressable>
              </View>
            </View>
            <View style={styles.filterRow}>
              {(["all", 1, 2] as const).map((opt) => {
                const selected = filterShift === opt;
                return (
                  <Pressable
                    key={String(opt)}
                    onPress={() => setFilterShift(opt)}
                    style={({ pressed }) => [
                      styles.filterButton,
                      fs.filterButton,
                      { backgroundColor: selected ? colors.primary : colors.secondary, borderRadius: colors.radius, opacity: pressed ? 0.7 : 1 },
                    ]}
                  >
                    <Text style={[styles.filterText, fs.filterText, { color: selected ? colors.primaryForeground : colors.secondaryForeground }]}>
                      {opt === "all" ? "All shifts" : `Shift ${opt}`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={[styles.empty, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <Feather name="clock" size={isTablet ? 40 : 28} color={colors.primary} />
            <Text style={[styles.emptyTitle, fs.emptyTitle, { color: colors.foreground }]}>No books recorded yet</Text>
            <Text style={[styles.emptyText, fs.emptyText, { color: colors.mutedForeground }]}>Scan a book barcode on the Scan tab to start tracking sales.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={isTablet ? tabletStyles.cardWrapper : undefined}>
            <BookCard book={item} onDelete={() => deleteBook(item.id)} />
          </View>
        )}
        ItemSeparatorComponent={() => <View style={{ height: isTablet ? 14 : 10 }} />}
      />

      {/* PIN modal */}
      <Modal visible={pinVisible} transparent animationType="fade" onRequestClose={() => setPinVisible(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <View style={styles.modalHeader}>
              <Feather name="lock" size={22} color={colors.destructive} />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Clear all data</Text>
            </View>
            <Text style={[styles.modalSub, { color: colors.mutedForeground }]}>
              Enter PIN to delete all scan history and inventory.{"\n"}Game catalog will not be affected.
            </Text>

            <TextInput
              ref={pinRef}
              value={pin}
              onChangeText={(v) => { setPin(v); setPinError(""); }}
              placeholder="Enter PIN"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
              returnKeyType="go"
              blurOnSubmit={false}
              onSubmitEditing={() => submitPin(pin)}
              style={[styles.pinInput, { borderColor: pinError ? colors.destructive : colors.primary, color: colors.foreground, borderRadius: colors.radius }]}
            />

            {pinError ? (
              <Text style={[styles.pinError, { color: colors.destructive }]}>{pinError}</Text>
            ) : null}

            <View style={styles.modalBtns}>
              <Pressable
                onPress={() => { setPinVisible(false); setPin(""); setPinError(""); }}
                style={({ pressed }) => [styles.cancelBtn, { backgroundColor: colors.secondary, borderRadius: colors.radius, opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[styles.cancelBtnText, { color: colors.foreground }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={() => submitPin(pin)}
                style={({ pressed }) => [styles.deleteBtn, { backgroundColor: colors.destructive, borderRadius: colors.radius, opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[styles.deleteBtnText, { color: "#fff" }]}>Clear All</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 12, padding: 20 },
  header: { gap: 12, marginBottom: 8 },
  headerTop: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  headerActions: { flexDirection: "row", gap: 8 },
  eyebrow: { fontFamily: "Inter_700Bold", fontSize: 12, letterSpacing: 0.8, textTransform: "uppercase" },
  title: { fontFamily: "Inter_700Bold", fontSize: 30 },
  clearButton: { padding: 12 },
  filterRow: { flexDirection: "row", gap: 8 },
  filterButton: { paddingHorizontal: 14, paddingVertical: 8 },
  filterText: { fontFamily: "Inter_700Bold", fontSize: 13 },
  empty: { alignItems: "center", borderWidth: 1, gap: 8, marginTop: 32, padding: 26 },
  emptyTitle: { fontFamily: "Inter_700Bold", fontSize: 18 },
  emptyText: { fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 20, textAlign: "center" },
  overlay: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", flex: 1, justifyContent: "center", padding: 32 },
  modal: { borderWidth: 1, gap: 14, maxWidth: 400, padding: 24, width: "100%" },
  modalHeader: { alignItems: "center", flexDirection: "row", gap: 10 },
  modalTitle: { fontFamily: "Inter_700Bold", fontSize: 20 },
  modalSub: { fontFamily: "Inter_400Regular", fontSize: 14, lineHeight: 20 },
  pinInput: { borderWidth: 2, fontFamily: "Inter_700Bold", fontSize: 28, letterSpacing: 12, paddingHorizontal: 18, paddingVertical: 14, textAlign: "center" },
  pinError: { fontFamily: "Inter_600SemiBold", fontSize: 13, textAlign: "center" },
  modalBtns: { flexDirection: "row", gap: 10, marginTop: 4 },
  cancelBtn: { alignItems: "center", flex: 1, paddingVertical: 14 },
  cancelBtnText: { fontFamily: "Inter_700Bold", fontSize: 15 },
  deleteBtn: { alignItems: "center", flex: 1, paddingVertical: 14 },
  deleteBtnText: { fontFamily: "Inter_700Bold", fontSize: 15 },
});

const tabletStyles = StyleSheet.create({
  content: { padding: 28, gap: 14 },
  header: { gap: 16, marginBottom: 12 },
  eyebrow: { fontSize: 14 },
  title: { fontSize: 38 },
  clearButton: { padding: 16 },
  filterButton: { paddingHorizontal: 22, paddingVertical: 12 },
  filterText: { fontSize: 16 },
  emptyTitle: { fontSize: 22 },
  emptyText: { fontSize: 16 },
  cardWrapper: { flex: 1 },
});
