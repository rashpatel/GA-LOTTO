import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function StateBanner() {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.container, { top: insets.top }]}
      pointerEvents="none"
    >
      <View style={styles.banner}>
        <Text style={styles.text}>🍑  GEORGIA LOTTERY</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 9999,
  },
  banner: {
    backgroundColor: "#C8102E",
    height: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  text: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
});
