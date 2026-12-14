import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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

import gameCatalog, { GameCatalogEntry, bundleForPrice } from "@/constants/gameCatalog";
import { CatalogStatusLine } from "@/components/CatalogStatusLine";
import { masterListGames } from "@/utils/catalogMerge";
import { useUserCatalog } from "@/contexts/UserCatalogContext";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";

function fmtTs(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  const mo = d.getMonth() + 1, dd = d.getDate(), yy = d.getFullYear();
  const hh = d.getHours(), mm = String(d.getMinutes()).padStart(2, "0");
  const ampm = hh >= 12 ? "PM" : "AM";
  return `${mo}/${dd}/${yy} ${hh % 12 || 12}:${mm} ${ampm}`;
}

export default function MasterlistScreen() {
  const colors = useColors();
  const { isTablet } = useIsTablet();
  const insets = useSafeAreaInsets();
  const { userGames, addUserGame, removeUserGame, clearUserCatalog, syncFromGALottery } = useUserCatalog();
  React.useEffect(() => { console.log("GA-MASTERLIST-V4-LOADED"); }, []);

  const [syncing, setSyncing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const message = await syncFromGALottery();
      setSyncNotice(message);
      Alert.alert("Sync Complete", message);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      const detail = e instanceof Error ? e.message : "Could not reach GA Lottery";
      const message = detail.startsWith("Sync failed:") ? detail : `Sync failed: ${detail}`;
      setSyncNotice(message);
      Alert.alert("Sync Failed", message);
    } finally {
      setSyncing(false);
    }
  };

  const handleClear = () => {
    Alert.alert(
      "Clear Wrong Games",
      "This removes all synced/custom games and keeps only the 37 built-in GA games. Use this if wrong games (like DE games) appear in the list.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear Now", style: "destructive", onPress: async () => {
            setClearing(true);
            await clearUserCatalog();
            setClearing(false);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          }
        },
      ]
    );
  };

  // Edit form state
  const [selected, setSelected] = useState<{ game: GameCatalogEntry; idx: number } | null>(null);
  const [editName, setEditName] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editBundle, setEditBundle] = useState("");
  const [saving, setSaving] = useState(false);

  // Add new game state
  const [addModalVisible, setAddModalVisible] = useState(false);
  const [newLid, setNewLid] = useState("");
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [newBundle, setNewBundle] = useState("");
  const [addSaving, setAddSaving] = useState(false);

  const masterlist = useMemo(() => {
    const combined = masterListGames(userGames, gameCatalog);
    return Object.values(combined)
      .filter(g => /^\d{4,}$/.test(String(g.lid)))
      .sort((a, b) => Number(b.lid) - Number(a.lid));
  }, [userGames]);

  const openRecord = (game: GameCatalogEntry, idx: number) => {
    Haptics.selectionAsync();
    setSelected({ game, idx });
    setEditName(game.lname);
    setEditPrice(String(game.lprice));
    setEditBundle(String(game.lbundle));
  };

  const closeRecord = () => setSelected(null);

  const handleSave = async () => {
    if (!selected) return;
    const lprice = parseFloat(editPrice);
    const lbundle = parseInt(editBundle, 10);
    if (!editName.trim()) { Alert.alert("Name required"); return; }
    if (isNaN(lprice) || lprice <= 0) { Alert.alert("Invalid price"); return; }
    if (isNaN(lbundle) || lbundle <= 0) { Alert.alert("Invalid bundle"); return; }
    setSaving(true);
    await addUserGame({ lid: selected.game.lid, lname: editName.trim(), lprice, lbundle, ltop: selected.game.ltop });
    setSaving(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    closeRecord();
  };

  const handleDelete = () => {
    if (!selected) return;
    const isBuiltIn = !!gameCatalog[selected.game.lid] && !userGames[selected.game.lid];
    if (isBuiltIn) { Alert.alert("Cannot delete", "Built-in games cannot be removed."); return; }
    Alert.alert("Remove game", `Remove "${selected.game.lname}" from the Masterlist?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove", style: "destructive", onPress: async () => {
          await removeUserGame(selected.game.lid);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          closeRecord();
        }
      },
    ]);
  };

  const openAddModal = () => {
    setNewLid("");
    setNewName("");
    setNewPrice("");
    setNewBundle("");
    setAddModalVisible(true);
  };

  const handleNewPriceChange = (val: string) => {
    setNewPrice(val);
    const p = parseFloat(val);
    if (!isNaN(p) && p > 0) {
      setNewBundle(String(bundleForPrice(p)));
    }
  };

  const handleAddSave = async () => {
    const lid = newLid.trim();
    const lname = newName.trim();
    const lprice = parseFloat(newPrice);
    const lbundle = parseInt(newBundle, 10);
    if (!lid) { Alert.alert("Game ID required", "Enter a game number (e.g. 1234)"); return; }
    const allGames = masterListGames(userGames, gameCatalog);
    if (allGames[lid]) { Alert.alert("Already exists", `Game ${lid} is already in the masterlist.`); return; }
    if (!lname) { Alert.alert("Name required"); return; }
    if (isNaN(lprice) || lprice <= 0) { Alert.alert("Invalid price", "Enter a valid price like 1, 5, 10, 20"); return; }
    if (isNaN(lbundle) || lbundle <= 0) { Alert.alert("Invalid bundle"); return; }
    setAddSaving(true);
    await addUserGame({ lid, lname, lprice, lbundle, addedAt: new Date().toISOString() });
    setAddSaving(false);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setAddModalVisible(false);
  };

  const fs = isTablet ? tabletFs : phoneFs;
  const isUserGame = (lid: string) => !!userGames[lid];
  const isBuiltInOnly = selected ? !!gameCatalog[selected.game.lid] && !userGames[selected.game.lid] : false;

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 80 }]}>
      {/* Header */}
      <View style={[styles.header, { flexWrap: "wrap" }]}>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Text style={[styles.title, fs.title, { color: colors.foreground }]}>Masterlist</Text>
          <Text style={[styles.sub, fs.sub, { color: colors.mutedForeground }]}>
            {`${masterlist.length} games · tap row to view`}
          </Text>
          <Text style={[styles.sub, fs.sub, { color: colors.foreground }]}>
            New games include 1919, 1929, 1927, 1852, 1914, 1915, 1916, 1917, 1918
          </Text>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable
            onPress={handleSync}
            disabled={syncing}
            accessibilityRole="button"
            accessibilityLabel="Sync games"
            style={({ pressed }) => [{
              flexDirection: "row", alignItems: "center", gap: 6,
              backgroundColor: syncing ? "#6b7280" : colors.primary,
              paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8,
              opacity: pressed ? 0.7 : 1,
            }]}
          >
            {syncing
              ? <ActivityIndicator size="small" color="#fff" />
              : <Feather name="refresh-cw" size={18} color="#fff" />
            }
            <Text style={{ color: "#fff", fontWeight: "600", fontSize: 13 }}>
              {syncing ? "Syncing…" : "Sync GA"}
            </Text>
          </Pressable>
          <Pressable
            onPress={handleSync}
            disabled={syncing}
            accessibilityRole="button"
            accessibilityLabel="Recycle"
            style={({ pressed }) => [{
              alignItems: "center", justifyContent: "center",
              backgroundColor: syncing ? "#6b7280" : colors.primary,
              paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8,
              opacity: pressed ? 0.7 : 1,
            }]}
          >
            {syncing
              ? <ActivityIndicator size="small" color="#fff" />
              : <Feather name="refresh-cw" size={18} color="#fff" />
            }
          </Pressable>
          <Pressable
            onPress={openAddModal}
            style={({ pressed }) => [{
              flexDirection: "row", alignItems: "center", gap: 6,
              backgroundColor: "#16a34a",
              paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8,
              opacity: pressed ? 0.7 : 1,
            }]}
          >
            <Feather name="plus" size={14} color="#fff" />
            <Text style={{ color: "#fff", fontWeight: "600", fontSize: 13 }}>Add Game</Text>
          </Pressable>
          <Pressable
            onPress={handleClear}
            disabled={clearing}
            style={({ pressed }) => [{
              alignItems: "center", justifyContent: "center",
              backgroundColor: clearing ? "#aaa" : "#dc2626",
              paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8,
              opacity: pressed ? 0.7 : 1,
            }]}
          >
            {clearing
              ? <ActivityIndicator size="small" color="#fff" />
              : <Feather name="trash-2" size={14} color="#fff" />
            }
          </Pressable>
        </View>
      </View>

      <CatalogStatusLine />
      {syncNotice ? (
        <Text style={{ fontFamily: "Inter_600SemiBold", fontSize: 13, color: colors.foreground, marginBottom: 8 }}>
          {syncNotice}
        </Text>
      ) : null}

      {/* Table */}
      <ScrollView horizontal showsHorizontalScrollIndicator style={{ flex: 1 }}>
        <View style={{ flex: 1 }}>
          <View style={[styles.row, { backgroundColor: colors.primary }]}>
            <Text style={[styles.head, fs.cell, { color: colors.primaryForeground, width: 52 }]} numberOfLines={1}>ID</Text>
            <Text style={[styles.head, fs.cell, { color: colors.primaryForeground, width: 80 }]} numberOfLines={1}>Lid</Text>
            <Text style={[styles.head, fs.cell, { color: colors.primaryForeground, width: 240 }]} numberOfLines={1}>Lname</Text>
            <Text style={[styles.head, fs.cell, { color: colors.primaryForeground, width: 70 }]} numberOfLines={1}>Lprice</Text>
            <Text style={[styles.head, fs.cell, { color: colors.primaryForeground, width: 80 }]} numberOfLines={1}>Lbundle</Text>
            <Text style={[styles.head, fs.cell, { color: colors.primaryForeground, width: 100 }]} numberOfLines={1}>Top prize</Text>
            <Text style={[styles.head, fs.cell, { color: colors.primaryForeground, width: 150 }]} numberOfLines={1}>Timestamp</Text>
            <Text style={[styles.head, fs.cell, { color: colors.primaryForeground, width: 70 }]} numberOfLines={1}>Source</Text>
          </View>

          <ScrollView showsVerticalScrollIndicator style={{ flex: 1 }}>
            {masterlist.map((g, idx) => {
              const isSync = isUserGame(g.lid);
              const rowBg = idx % 2 === 0 ? colors.card : colors.secondary;
              return (
                <Pressable
                  key={g.lid}
                  onPress={() => openRecord(g, idx)}
                  style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.accent : rowBg }]}
                >
                  <Text style={[styles.cell, fs.cell, { color: colors.mutedForeground, width: 52 }]} numberOfLines={1}>{idx + 1}</Text>
                  <Text style={[styles.cell, fs.cell, { color: isSync ? colors.primary : colors.foreground, width: 80, fontWeight: isSync ? "700" : "400" }]} numberOfLines={1}>
                    {g.lid}
                  </Text>
                  <Text style={[styles.cell, fs.cell, { color: colors.foreground, width: 240 }]} numberOfLines={1}>{g.lname}</Text>
                  <Text style={[styles.cell, fs.cell, { color: colors.foreground, width: 70 }]} numberOfLines={1}>${g.lprice}</Text>
                  <Text style={[styles.cell, fs.cell, { color: colors.foreground, width: 80 }]} numberOfLines={1}>{g.lbundle}</Text>
                  <Text style={[styles.cell, fs.cell, { color: colors.foreground, width: 100 }]} numberOfLines={1}>
                    {g.ltop ? `$${g.ltop.toLocaleString()}` : "—"}
                  </Text>
                  <Text style={[styles.cell, { color: colors.mutedForeground, width: 150, fontSize: 10, fontFamily: "Inter_400Regular", paddingHorizontal: 4 }]} numberOfLines={1}>
                    {g.addedAt ? fmtTs(g.addedAt) : "—"}
                  </Text>
                  <Text style={[styles.cell, fs.cell, { color: isSync ? colors.primary : colors.mutedForeground, width: 70, fontSize: 11 }]} numberOfLines={1}>
                    {isSync ? "GA Sync" : "Built-in"}
                  </Text>
                </Pressable>
              );
            })}
            {masterlist.length === 0 && (
              <View style={styles.empty}>
                <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>No games found</Text>
              </View>
            )}
          </ScrollView>
        </View>
      </ScrollView>

      {/* Add New Game Modal */}
      <Modal visible={addModalVisible} transparent animationType="slide" onRequestClose={() => setAddModalVisible(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setAddModalVisible(false)} />
          <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <View style={[styles.formHeader, { backgroundColor: "#16a34a", borderTopLeftRadius: colors.radius, borderTopRightRadius: colors.radius }]}>
              <Text style={[styles.formTitle, { color: "#fff" }]}>Add New Game</Text>
              <Pressable onPress={() => setAddModalVisible(false)} hitSlop={12}>
                <Feather name="x" size={22} color="#fff" />
              </Pressable>
            </View>

            <ScrollView style={styles.formBody} keyboardShouldPersistTaps="handled">
              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Game ID</Text>
                <TextInput
                  style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: "#16a34a", borderRadius: 6 }]}
                  value={newLid}
                  onChangeText={setNewLid}
                  keyboardType="numeric"
                  placeholder="e.g. 1234"
                  placeholderTextColor={colors.mutedForeground}
                  maxLength={6}
                />
              </View>

              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Game Name</Text>
                <TextInput
                  style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: "#16a34a", borderRadius: 6 }]}
                  value={newName}
                  onChangeText={setNewName}
                  placeholder="e.g. LUCKY 7S"
                  placeholderTextColor={colors.mutedForeground}
                  autoCapitalize="characters"
                />
              </View>

              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Price ($)</Text>
                <TextInput
                  style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: "#16a34a", borderRadius: 6 }]}
                  value={newPrice}
                  onChangeText={handleNewPriceChange}
                  keyboardType="numeric"
                  placeholder="1, 2, 3, 5, 10, 20, 30, 50"
                  placeholderTextColor={colors.mutedForeground}
                />
              </View>

              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Bundle</Text>
                <TextInput
                  style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: "#16a34a", borderRadius: 6 }]}
                  value={newBundle}
                  onChangeText={setNewBundle}
                  keyboardType="numeric"
                  placeholder="Auto from price"
                  placeholderTextColor={colors.mutedForeground}
                />
              </View>

              <Text style={{ color: colors.mutedForeground, fontSize: 11, fontFamily: "Inter_400Regular", paddingHorizontal: 4, marginBottom: 8 }}>
                Bundle auto-fills when you enter price. You can adjust it manually.
              </Text>
            </ScrollView>

            <View style={[styles.formFooter, { borderTopColor: colors.border }]}>
              <View style={{ flex: 1 }} />
              <Pressable onPress={() => setAddModalVisible(false)} style={[styles.footerBtn, { backgroundColor: colors.secondary, borderRadius: 6 }]}>
                <Text style={[styles.footerBtnText, { color: colors.secondaryForeground }]}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleAddSave} disabled={addSaving} style={[styles.footerBtn, { backgroundColor: "#16a34a", borderRadius: 6, opacity: addSaving ? 0.6 : 1 }]}>
                {addSaving ? <ActivityIndicator size="small" color="#fff" /> : <Feather name="plus" size={16} color="#fff" />}
                <Text style={[styles.footerBtnText, { color: "#fff" }]}>Add Game</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Record Form Modal */}
      <Modal visible={!!selected} transparent animationType="slide" onRequestClose={closeRecord}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeRecord} />
          <View style={[styles.formCard, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            {/* Form header */}
            <View style={[styles.formHeader, { backgroundColor: colors.primary, borderTopLeftRadius: colors.radius, borderTopRightRadius: colors.radius }]}>
              <Text style={[styles.formTitle, { color: colors.primaryForeground }]}>
                Game Record
              </Text>
              <Pressable onPress={closeRecord} hitSlop={12}>
                <Feather name="x" size={22} color={colors.primaryForeground} />
              </Pressable>
            </View>

            <ScrollView style={styles.formBody} keyboardShouldPersistTaps="handled">
              {/* ID (read-only) */}
              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>ID</Text>
                <View style={[styles.fieldValueBox, { backgroundColor: colors.secondary, borderColor: colors.border, borderRadius: 6 }]}>
                  <Text style={[styles.fieldValue, { color: colors.mutedForeground }]}>{selected ? selected.idx + 1 : ""}</Text>
                </View>
              </View>

              {/* Lid (read-only) */}
              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Lid</Text>
                <View style={[styles.fieldValueBox, { backgroundColor: colors.secondary, borderColor: colors.border, borderRadius: 6 }]}>
                  <Text style={[styles.fieldValue, { color: colors.foreground, fontWeight: "700" }]}>{selected?.game.lid}</Text>
                </View>
              </View>

              {/* Lname (editable) */}
              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Lname</Text>
                <TextInput
                  style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.primary, borderRadius: 6 }]}
                  value={editName}
                  onChangeText={setEditName}
                  placeholder="Game name"
                  placeholderTextColor={colors.mutedForeground}
                />
              </View>

              {/* Lprice (editable) */}
              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Lprice ($)</Text>
                <TextInput
                  style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.primary, borderRadius: 6 }]}
                  value={editPrice}
                  onChangeText={setEditPrice}
                  keyboardType="numeric"
                  placeholder="Price"
                  placeholderTextColor={colors.mutedForeground}
                />
              </View>

              {/* Lbundle (editable) */}
              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Lbundle</Text>
                <TextInput
                  style={[styles.fieldInput, { color: colors.foreground, backgroundColor: colors.background, borderColor: colors.primary, borderRadius: 6 }]}
                  value={editBundle}
                  onChangeText={setEditBundle}
                  keyboardType="numeric"
                  placeholder="Bundle size"
                  placeholderTextColor={colors.mutedForeground}
                />
              </View>

              {selected?.game.ltop ? (
                <View style={styles.fieldRow}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Top prize</Text>
                  <View style={[styles.fieldValueBox, { backgroundColor: colors.secondary, borderColor: colors.border, borderRadius: 6 }]}>
                    <Text style={[styles.fieldValue, { color: colors.foreground }]}>${selected.game.ltop.toLocaleString()}</Text>
                  </View>
                </View>
              ) : null}

              {/* Timestamp (read-only) */}
              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Timestamp</Text>
                <View style={[styles.fieldValueBox, { backgroundColor: colors.secondary, borderColor: colors.border, borderRadius: 6 }]}>
                  <Text style={[styles.fieldValue, { color: colors.mutedForeground }]}>
                    {selected?.game.addedAt ? fmtTs(selected.game.addedAt) : "—"}
                  </Text>
                </View>
              </View>

              {/* Source (read-only) */}
              <View style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>Source</Text>
                <View style={[styles.fieldValueBox, { backgroundColor: colors.secondary, borderColor: colors.border, borderRadius: 6 }]}>
                  <Text style={[styles.fieldValue, { color: selected && isUserGame(selected.game.lid) ? colors.primary : colors.mutedForeground }]}>
                    {selected && isUserGame(selected.game.lid) ? "GA Sync" : "Built-in"}
                  </Text>
                </View>
              </View>
            </ScrollView>

            {/* Action buttons */}
            <View style={[styles.formFooter, { borderTopColor: colors.border }]}>
              {!isBuiltInOnly && (
                <Pressable onPress={handleDelete} style={[styles.footerBtn, { backgroundColor: colors.destructive, borderRadius: 6 }]}>
                  <Feather name="trash-2" size={16} color="#fff" />
                  <Text style={[styles.footerBtnText, { color: "#fff" }]}>Remove</Text>
                </Pressable>
              )}
              <View style={{ flex: 1 }} />
              <Pressable onPress={closeRecord} style={[styles.footerBtn, { backgroundColor: colors.secondary, borderRadius: 6 }]}>
                <Text style={[styles.footerBtnText, { color: colors.secondaryForeground }]}>Cancel</Text>
              </Pressable>
              <Pressable onPress={handleSave} disabled={saving} style={[styles.footerBtn, { backgroundColor: colors.primary, borderRadius: 6, opacity: saving ? 0.6 : 1 }]}>
                {saving ? <ActivityIndicator size="small" color={colors.primaryForeground} /> : <Feather name="save" size={16} color={colors.primaryForeground} />}
                <Text style={[styles.footerBtnText, { color: colors.primaryForeground }]}>Save</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const tabletFs = StyleSheet.create({
  title: { fontSize: 22 },
  sub: { fontSize: 13 },
  cell: { fontSize: 14 },
});

const phoneFs = StyleSheet.create({
  title: { fontSize: 18 },
  sub: { fontSize: 11 },
  cell: { fontSize: 12 },
});

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 12 },
  header: { flexDirection: "row", alignItems: "center", marginBottom: 10, gap: 10 },
  title: { fontFamily: "Inter_700Bold" },
  sub: { fontFamily: "Inter_400Regular", marginTop: 2 },
  row: { flexDirection: "row", paddingVertical: 7, paddingHorizontal: 4, alignItems: "center" },
  head: { fontFamily: "Inter_700Bold", paddingHorizontal: 4, fontSize: 11 },
  cell: { fontFamily: "Inter_400Regular", paddingHorizontal: 4, fontSize: 11 },
  empty: { padding: 32, alignItems: "center" },
  emptyText: { fontFamily: "Inter_400Regular", fontSize: 14 },

  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" },
  formCard: { borderWidth: 1, marginHorizontal: 0, maxHeight: "80%" },
  formHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingVertical: 14 },
  formTitle: { fontFamily: "Inter_700Bold", fontSize: 17 },
  formBody: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 4 },
  fieldRow: { flexDirection: "row", alignItems: "center", marginBottom: 14, gap: 10 },
  fieldLabel: { fontFamily: "Inter_600SemiBold", fontSize: 14, width: 90 },
  fieldValueBox: { flex: 1, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
  fieldValue: { fontFamily: "Inter_400Regular", fontSize: 14 },
  fieldInput: { flex: 1, borderWidth: 1.5, paddingHorizontal: 10, paddingVertical: 8, fontFamily: "Inter_400Regular", fontSize: 14 },
  formFooter: { flexDirection: "row", alignItems: "center", gap: 8, padding: 12, borderTopWidth: 1 },
  footerBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 16, paddingVertical: 9 },
  footerBtnText: { fontFamily: "Inter_600SemiBold", fontSize: 14 },
});
