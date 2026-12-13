import React, { useState } from "react";
import {
  Alert,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useTrial } from "@/contexts/TrialContext";

export function TrialGate({ children }: { children: React.ReactNode }) {
  const { isLoading, isExpired, daysRemaining, isUnlocked } = useTrial();
  const { unlock } = useTrial();

  const [codeModalVisible, setCodeModalVisible] = useState(false);
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (isLoading) return null;
  if (!isExpired) return <>{children}</>;

  const handleUnlock = async () => {
    if (!code.trim()) return;
    setSubmitting(true);
    const success = await unlock(code);
    setSubmitting(false);
    if (success) {
      setCodeModalVisible(false);
    } else {
      Alert.alert("Invalid Code", "That code is incorrect. Please contact us to get your unlock code.");
      setCode("");
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.icon}>🔒</Text>
        <Text style={styles.title}>Free Trial Expired</Text>
        <Text style={styles.subtitle}>
          Your 30-day free trial has ended.{"\n"}
          Please contact us to continue using{"\n"}
          GA Scratch Counter.
        </Text>

        <View style={styles.contactBox}>
          <Text style={styles.contactLabel}>CONTACT</Text>
          <Text style={styles.contactLine}>📞  (732) 300-0560</Text>
          <Text style={styles.contactLine}>✉️  rashpatel17@gmail.com</Text>
        </View>

        <Text style={styles.trialNote}>
          Ask about our affordable monthly plan.
        </Text>
      </View>

      <TouchableOpacity
        style={styles.codeButton}
        onPress={() => setCodeModalVisible(true)}
      >
        <Text style={styles.codeButtonText}>Enter Unlock Code</Text>
      </TouchableOpacity>

      <Modal
        visible={codeModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCodeModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Enter Unlock Code</Text>
            <Text style={styles.modalSub}>
              Enter the code provided after purchase.
            </Text>
            <TextInput
              style={styles.input}
              placeholder="e.g. XXXX0000"
              placeholderTextColor="#aaa"
              autoCapitalize="characters"
              autoCorrect={false}
              value={code}
              onChangeText={setCode}
            />
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={[styles.modalBtn, styles.cancelBtn]}
                onPress={() => {
                  setCodeModalVisible(false);
                  setCode("");
                }}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalBtn, styles.unlockBtn]}
                onPress={handleUnlock}
                disabled={submitting}
              >
                <Text style={styles.unlockText}>
                  {submitting ? "Checking…" : "Unlock"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0f172a",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  card: {
    backgroundColor: "#1e293b",
    borderRadius: 20,
    padding: 32,
    alignItems: "center",
    width: "100%",
    maxWidth: 480,
    borderWidth: 1,
    borderColor: "#ef4444",
  },
  icon: {
    fontSize: 56,
    marginBottom: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: "800",
    color: "#ef4444",
    marginBottom: 12,
    textAlign: "center",
  },
  subtitle: {
    fontSize: 16,
    color: "#cbd5e1",
    textAlign: "center",
    lineHeight: 26,
    marginBottom: 28,
  },
  contactBox: {
    backgroundColor: "#0f172a",
    borderRadius: 12,
    padding: 20,
    width: "100%",
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#334155",
  },
  contactLabel: {
    fontSize: 11,
    color: "#64748b",
    fontWeight: "700",
    letterSpacing: 1.5,
    marginBottom: 10,
  },
  contactLine: {
    fontSize: 15,
    color: "#f1f5f9",
    marginBottom: 6,
    fontWeight: "600",
  },
  trialNote: {
    fontSize: 13,
    color: "#64748b",
    textAlign: "center",
    fontStyle: "italic",
  },
  codeButton: {
    marginTop: 28,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  codeButtonText: {
    fontSize: 13,
    color: "#475569",
    textDecorationLine: "underline",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.75)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  modalCard: {
    backgroundColor: "#1e293b",
    borderRadius: 16,
    padding: 28,
    width: "100%",
    maxWidth: 420,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: "#f1f5f9",
    marginBottom: 8,
    textAlign: "center",
  },
  modalSub: {
    fontSize: 14,
    color: "#94a3b8",
    textAlign: "center",
    marginBottom: 20,
  },
  input: {
    backgroundColor: "#0f172a",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#334155",
    color: "#f1f5f9",
    fontSize: 18,
    fontWeight: "700",
    padding: 14,
    textAlign: "center",
    letterSpacing: 3,
    marginBottom: 20,
  },
  modalButtons: {
    flexDirection: "row",
    gap: 12,
  },
  modalBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: "center",
  },
  cancelBtn: {
    backgroundColor: "#334155",
  },
  cancelText: {
    color: "#94a3b8",
    fontWeight: "700",
    fontSize: 15,
  },
  unlockBtn: {
    backgroundColor: "#22c55e",
  },
  unlockText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 15,
  },
});
