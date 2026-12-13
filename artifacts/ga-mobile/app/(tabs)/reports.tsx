import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import React, { useMemo, useState } from "react";
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useInventory } from "@/contexts/InventoryContext";
import { useTickets } from "@/contexts/TicketContext";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";
import { useRouter } from "expo-router";

type ReportTab = "missed" | "lookup";

function fmtDt(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  const mo = d.getMonth() + 1;
  const dd = d.getDate();
  const yy = d.getFullYear();
  const hh = d.getHours();
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ampm = hh >= 12 ? "PM" : "AM";
  return `${mo}/${dd}/${yy}  ${hh % 12 || 12}:${mm} ${ampm}`;
}

function fmtShiftDt(iso: string): string {
  return fmtDt(iso);
}

export default function ReportsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isTablet } = useIsTablet();
  const router = useRouter();
  const { inventory } = useInventory();
  const { books } = useTickets();

  const [activeTab, setActiveTab] = useState<ReportTab>("missed");
  const [lookupInput, setLookupInput] = useState("");
  const [lookupInstId, setLookupInstId] = useState("");

  const fs = useMemo(() => {
    if (isTablet) {
      return {
        title: 20,
        sub: 14,
        label: 13,
        value: 15,
        badge: 12,
        tabLabel: 14,
        header: 22,
        emptyText: 15,
      };
    }
    return {
      title: 16,
      sub: 12,
      label: 11,
      value: 13,
      badge: 11,
      tabLabel: 13,
      header: 18,
      emptyText: 13,
    };
  }, [isTablet]);

  const scannedInstIds = useMemo(() => new Set(books.map((b) => b.instId)), [books]);

  const missedBundles = useMemo(() => {
    return inventory
      .filter((e) => e.active && !e.sold && !scannedInstIds.has(e.instId))
      .sort((a, b) => new Date(a.addedAt).getTime() - new Date(b.addedAt).getTime());
  }, [inventory, scannedInstIds]);

  const lookupResult = useMemo(() => {
    if (!lookupInstId) return null;
    const id = lookupInstId.trim().toUpperCase();
    const inv = inventory.find(
      (e) => e.instId.toUpperCase() === id
    );
    const shiftScans = books
      .filter((b) => b.instId.toUpperCase() === id)
      .sort((a, b) => new Date(a.scannedAt).getTime() - new Date(b.scannedAt).getTime());
    return { inv, shiftScans };
  }, [lookupInstId, inventory, books]);

  function handleLookup() {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setLookupInstId(lookupInput.trim());
  }

  const tabPad = insets.bottom + 16;

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* Header */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 12,
            backgroundColor: colors.background,
            borderBottomColor: colors.border,
          },
        ]}
      >
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1, marginRight: 10 })}
        >
          <Feather name="arrow-left" size={22} color={colors.foreground} />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.foreground, fontSize: fs.header }]}>
          Bundle Reports
        </Text>
      </View>

      {/* Tab selector */}
      <View
        style={[
          styles.tabBar,
          {
            backgroundColor: colors.card,
            borderBottomColor: colors.border,
          },
        ]}
      >
        {(["missed", "lookup"] as ReportTab[]).map((t) => {
          const isActive = t === activeTab;
          const label = t === "missed" ? "Missed Bundles" : "Bundle Lookup";
          return (
            <Pressable
              key={t}
              onPress={() => {
                Haptics.selectionAsync();
                setActiveTab(t);
              }}
              style={[
                styles.tabBtn,
                {
                  borderBottomWidth: isActive ? 2 : 0,
                  borderBottomColor: isActive ? colors.primary : "transparent",
                },
              ]}
            >
              <Text
                style={[
                  styles.tabLabel,
                  {
                    fontSize: fs.tabLabel,
                    color: isActive ? colors.primary : colors.mutedForeground,
                    fontFamily: isActive ? "Inter_600SemiBold" : "Inter_400Regular",
                  },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Content */}
      {activeTab === "missed" ? (
        <MissedBundlesTab
          missed={missedBundles}
          colors={colors}
          fs={fs}
          tabPad={tabPad}
        />
      ) : (
        <BundleLookupTab
          lookupInput={lookupInput}
          setLookupInput={setLookupInput}
          onLookup={handleLookup}
          result={lookupResult}
          colors={colors}
          fs={fs}
          tabPad={tabPad}
        />
      )}
    </View>
  );
}

type Colors = ReturnType<typeof useColors>;
type Fs = {
  title: number;
  sub: number;
  label: number;
  value: number;
  badge: number;
  tabLabel: number;
  header: number;
  emptyText: number;
};

function MissedBundlesTab({
  missed,
  colors,
  fs,
  tabPad,
}: {
  missed: ReturnType<typeof useInventory>["inventory"];
  colors: Colors;
  fs: Fs;
  tabPad: number;
}) {
  return (
    <FlatList
      data={missed}
      keyExtractor={(item) => item.id}
      contentContainerStyle={[
        styles.listContent,
        { paddingBottom: tabPad },
      ]}
      ListHeaderComponent={
        <View style={styles.sectionNote}>
          <Feather name="alert-circle" size={14} color={colors.mutedForeground} />
          <Text style={[styles.noteText, { color: colors.mutedForeground, fontSize: fs.sub }]}>
            {"  "}Active bundles that were never scanned in any shift.
          </Text>
        </View>
      }
      ListEmptyComponent={
        <View style={styles.emptyWrap}>
          <Feather name="check-circle" size={36} color={colors.mutedForeground} />
          <Text style={[styles.emptyText, { color: colors.mutedForeground, fontSize: fs.emptyText, marginTop: 12 }]}>
            No missed bundles — all active bundles have been scanned.
          </Text>
        </View>
      }
      renderItem={({ item }) => (
        <View
          style={[
            styles.card,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: typeof colors.radius === "number" ? colors.radius : 10,
            },
          ]}
        >
          <View style={styles.cardRow}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.cardTitle, { color: colors.foreground, fontSize: fs.title }]}>
                {item.lname}
              </Text>
              <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub }]}>
                Inst ID: {item.instId}
              </Text>
              <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub }]}>
                ${item.lprice.toFixed(2)} · {item.lbundle}-book bundle
              </Text>
            </View>
            <View style={styles.badgeCol}>
              <View style={[styles.badge, { backgroundColor: colors.primary + "22" }]}>
                <Text style={[styles.badgeText, { color: colors.primary, fontSize: fs.badge }]}>
                  ACTIVE
                </Text>
              </View>
              <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub, marginTop: 6, textAlign: "right" }]}>
                {fmtDt(item.addedAt)}
              </Text>
            </View>
          </View>
        </View>
      )}
    />
  );
}

type LookupResult = {
  inv: ReturnType<typeof useInventory>["inventory"][0] | undefined;
  shiftScans: ReturnType<typeof useTickets>["books"];
} | null;

function BundleLookupTab({
  lookupInput,
  setLookupInput,
  onLookup,
  result,
  colors,
  fs,
  tabPad,
}: {
  lookupInput: string;
  setLookupInput: (v: string) => void;
  onLookup: () => void;
  result: LookupResult;
  colors: Colors;
  fs: Fs;
  tabPad: number;
}) {
  const radius = typeof colors.radius === "number" ? colors.radius : 10;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <ScrollView
        contentContainerStyle={[styles.listContent, { paddingBottom: tabPad }]}
        keyboardShouldPersistTaps="handled"
      >
        {/* Search bar */}
        <View
          style={[
            styles.searchRow,
            {
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: radius,
            },
          ]}
        >
          <TextInput
            style={[
              styles.searchInput,
              { color: colors.foreground, fontSize: fs.value },
            ]}
            placeholder="Enter Bundle Inst ID…"
            placeholderTextColor={colors.mutedForeground}
            value={lookupInput}
            onChangeText={setLookupInput}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={onLookup}
          />
          <Pressable
            onPress={onLookup}
            style={({ pressed }) => [
              styles.searchBtn,
              {
                backgroundColor: colors.primary,
                borderRadius: radius,
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Feather name="search" size={18} color="#fff" />
          </Pressable>
        </View>

        {/* Results */}
        {result && (
          result.inv == null && result.shiftScans.length === 0 ? (
            <View style={styles.emptyWrap}>
              <Feather name="package" size={36} color={colors.mutedForeground} />
              <Text style={[styles.emptyText, { color: colors.mutedForeground, fontSize: fs.emptyText, marginTop: 12 }]}>
                No record found for that Inst ID.
              </Text>
            </View>
          ) : (
            <View style={styles.timelineWrap}>
              {/* Inventory card */}
              {result.inv && (
                <View
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderRadius: radius,
                    },
                  ]}
                >
                  <Text style={[styles.sectionLabel, { color: colors.mutedForeground, fontSize: fs.label }]}>
                    BUNDLE INFO
                  </Text>
                  <Text style={[styles.cardTitle, { color: colors.foreground, fontSize: fs.title, marginTop: 4 }]}>
                    {result.inv.lname}
                  </Text>
                  <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub }]}>
                    Inst ID: {result.inv.instId}
                  </Text>
                  <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub }]}>
                    ${result.inv.lprice.toFixed(2)} · {result.inv.lbundle}-book bundle
                  </Text>

                  <View style={[styles.divider, { backgroundColor: colors.border }]} />

                  <TimelineRow
                    icon="plus-circle"
                    color={colors.primary}
                    label="Received / Added to Inventory"
                    value={fmtDt(result.inv.addedAt)}
                    colors={colors}
                    fs={fs}
                  />

                  <TimelineRow
                    icon={result.inv.active ? "check-circle" : "clock"}
                    color={result.inv.active ? "#22c55e" : colors.mutedForeground}
                    label="Status on Floor"
                    value={result.inv.active ? "Active (on floor)" : result.inv.inStock ? "In Stockroom" : "Not active"}
                    colors={colors}
                    fs={fs}
                  />

                  {result.inv.sold && (
                    <TimelineRow
                      icon="x-circle"
                      color="#ef4444"
                      label="Sold Out"
                      value={fmtDt(result.inv.soldAt)}
                      colors={colors}
                      fs={fs}
                    />
                  )}
                </View>
              )}

              {/* Shift scan history */}
              <Text style={[styles.sectionLabel, { color: colors.mutedForeground, fontSize: fs.label, marginTop: 16, marginBottom: 4, paddingHorizontal: 4 }]}>
                SHIFT SCAN HISTORY  ({result.shiftScans.length})
              </Text>

              {result.shiftScans.length === 0 ? (
                <View
                  style={[
                    styles.card,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      borderRadius: radius,
                    },
                  ]}
                >
                  <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub, textAlign: "center", paddingVertical: 8 }]}>
                    Never scanned in any shift.
                  </Text>
                </View>
              ) : (
                result.shiftScans.map((scan, idx) => {
                  const qty = scan.endSerial - scan.startSerial;
                  const dollars = qty > 0 ? qty * scan.lprice : 0;
                  return (
                    <View
                      key={scan.id}
                      style={[
                        styles.card,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                          borderRadius: radius,
                          marginBottom: 8,
                        },
                      ]}
                    >
                      <View style={styles.cardRow}>
                        <View
                          style={[
                            styles.shiftBadge,
                            { backgroundColor: colors.primary + "22", borderRadius: 6 },
                          ]}
                        >
                          <Text style={[styles.shiftBadgeText, { color: colors.primary, fontSize: fs.badge }]}>
                            S{scan.shift}
                          </Text>
                        </View>
                        <View style={{ flex: 1, marginLeft: 10 }}>
                          <Text style={[styles.cardTitle, { color: colors.foreground, fontSize: fs.value }]}>
                            Shift {scan.shift}  ·  #{idx + 1}
                          </Text>
                          <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub }]}>
                            Scanned: {fmtShiftDt(scan.scannedAt)}
                          </Text>
                          <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub }]}>
                            Books sold: {qty > 0 ? qty : 0}  ·  ${dollars > 0 ? dollars.toFixed(2) : "0.00"}
                          </Text>
                          <Text style={[styles.cardSub, { color: colors.mutedForeground, fontSize: fs.sub }]}>
                            Serial {scan.startSerial} → {scan.endSerial}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          )
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function TimelineRow({
  icon,
  color,
  label,
  value,
  colors,
  fs,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  color: string;
  label: string;
  value: string;
  colors: Colors;
  fs: Fs;
}) {
  return (
    <View style={styles.timelineRow}>
      <Feather name={icon} size={16} color={color} style={{ marginTop: 1 }} />
      <View style={{ marginLeft: 10, flex: 1 }}>
        <Text style={[styles.timelineLabel, { color: colors.mutedForeground, fontSize: fs.label }]}>
          {label}
        </Text>
        <Text style={[styles.timelineValue, { color: colors.foreground, fontSize: fs.value }]}>
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: {
    fontFamily: "Inter_700Bold",
  },
  tabBar: {
    flexDirection: "row",
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabBtn: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
  },
  tabLabel: {},
  listContent: {
    padding: 16,
    gap: 10,
  },
  sectionNote: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  noteText: {
    fontFamily: "Inter_400Regular",
    flexShrink: 1,
  },
  emptyWrap: {
    alignItems: "center",
    paddingTop: 60,
    paddingHorizontal: 32,
  },
  emptyText: {
    fontFamily: "Inter_400Regular",
    textAlign: "center",
    lineHeight: 22,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
  },
  cardRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  cardTitle: {
    fontFamily: "Inter_600SemiBold",
    marginBottom: 3,
  },
  cardSub: {
    fontFamily: "Inter_400Regular",
    lineHeight: 18,
  },
  badgeCol: {
    alignItems: "flex-end",
    marginLeft: 10,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  badgeText: {
    fontFamily: "Inter_700Bold",
    letterSpacing: 0.5,
  },
  sectionLabel: {
    fontFamily: "Inter_600SemiBold",
    letterSpacing: 0.8,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 10,
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 8,
  },
  timelineLabel: {
    fontFamily: "Inter_400Regular",
  },
  timelineValue: {
    fontFamily: "Inter_600SemiBold",
    marginTop: 1,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
    marginBottom: 6,
  },
  searchInput: {
    flex: 1,
    fontFamily: "Inter_400Regular",
    paddingVertical: 8,
    minHeight: 40,
  },
  searchBtn: {
    padding: 10,
  },
  timelineWrap: {
    gap: 0,
  },
  shiftBadge: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  shiftBadgeText: {
    fontFamily: "Inter_700Bold",
  },
});
