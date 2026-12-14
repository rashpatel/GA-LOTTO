import { Feather } from "@expo/vector-icons";
import { Audio } from "expo-av";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import * as Print from "expo-print";
import { useRouter, useFocusEffect } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, BackHandler, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { VALID_PRICES, bundleForPrice } from "@/constants/gameCatalog";
import { localDateStr } from "@/utils/dateUtils";
import { buildShiftReport, buildShiftEmailBody } from "@/utils/reportGenerator";
import { getEmailConfig, saveEmailConfig } from "@/utils/managerEmail";
import { sendEmailJS } from "@/utils/emailjsClient";
import { playErrorSound, playSuccessSound } from "@/utils/sounds";
import { parseBarcode } from "@/utils/barcodeParser";
import { appendScanLog } from "@/utils/scanLog";
import { useLogicGuard } from "@/contexts/LogicGuardContext";
import { useInventory } from "@/contexts/InventoryContext";
import type { InventoryEntry } from "@/contexts/InventoryContext";
import { useStoreState } from "@/contexts/StateContext";
import { UnknownGameError, useTickets } from "@/contexts/TicketContext";
import type { ShiftNumber } from "@/contexts/TicketContext";
import { useUserCatalog, makeGameEntry } from "@/contexts/UserCatalogContext";
import { useColors } from "@/hooks/useColors";
import { useIsTablet } from "@/hooks/useIsTablet";
import { CatalogStatusLine } from "@/components/CatalogStatusLine";

export default function ScanScreen() {
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isTablet } = useIsTablet();
  const { stateName } = useStoreState();
  const { scanBarcode, books, currentShift, setCurrentShift, recordBookFinished } = useTickets();
  const { addBook, findByInstId, findSoldByInstId, updateLastNo, markSoldOut, moveToFloor, floorBooks, soldBooks } = useInventory();
  const { guardRecords, todayStr, isShiftLocked, lockShift } = useLogicGuard();
  const [barcode, setBarcode] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [endShiftVisible, setEndShiftVisible] = useState(false);
  const [cameraVisible, setCameraVisible] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);
  const [scanResultDialog, setScanResultDialog] = useState<{ success: boolean; title: string; msg: string; onOk: () => void } | null>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const scannedRef = useRef(false);
  const inputRef = useRef<TextInput>(null);
  const scanScreenFocusedRef = useRef(false);
  const clearBarcode = () => { barcodeRef.current = ""; setBarcode(""); };
  const statusTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const returnToEndShift = useRef(false);
  const scanningRef = useRef(false);
  const pendingScanTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barcodeRef = useRef("");
  const beepSuccessRef = useRef<Audio.Sound | null>(null);
  const beepErrorRef = useRef<Audio.Sound | null>(null);

  // "Add New Game" modal — shown when a scanned game ID is not in any catalog
  const [addGameVisible, setAddGameVisible] = useState(false);
  const [pendingGameId, setPendingGameId] = useState("");
  const [pendingBarcode, setPendingBarcode] = useState("");
  const [newGameName, setNewGameName] = useState("");
  const [newGamePrice, setNewGamePrice] = useState<number>(5);
  const [savingGame, setSavingGame] = useState(false);

  // Report / email state — shown after shift is locked
  const [reportVisible, setReportVisible] = useState(false);
  const [reportShift, setReportShift] = useState<1|2>(1);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewText, setPreviewText] = useState("");
  const [emailFrom, setEmailFrom] = useState("");
  const [emailTo, setEmailTo] = useState("");
  const [emailSetupVisible, setEmailSetupVisible] = useState(false);
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const [sendingEmail, setSendingEmail] = useState(false);
  const [printing, setPrinting] = useState(false);

  // Book Finished inline modal (accessible from End Shift unscanned list)
  const [finishingBook, setFinishingBook] = useState<{ instId: string; name: string; gameId: string; startSerial: number; inv: InventoryEntry | null } | null>(null);
  const [finalSerial, setFinalSerial] = useState("");
  const [finishing, setFinishing] = useState(false);

  const shiftLocked = isShiftLocked(currentShift);

  // Auto-select the correct shift when the tab loads or after a shift is locked.
  // Logic: no guard data today → Shift 1; Shift 1 locked today → Shift 2; both locked → no change.
  useEffect(() => {
    const s1Locked = isShiftLocked(1);
    const s2Locked = isShiftLocked(2);
    if (!s1Locked && !s2Locked) {
      setCurrentShift(1);
    } else if (s1Locked && !s2Locked) {
      setCurrentShift(2);
    }
    // Both locked: leave current selection as-is (both will appear grayed)
  }, [guardRecords, todayStr]); // eslint-disable-line react-hooks/exhaustive-deps

  // Block Android hardware back button while a shift is active (not locked).
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!shiftLocked) {
        // Shift running — swallow the back press, do nothing
        return true;
      }
      return false; // Let system handle (navigate away) once shift is locked
    });
    return () => handler.remove();
  }, [shiftLocked]);

  // Load saved email config on mount
  useEffect(() => {
    getEmailConfig().then(cfg => {
      if (cfg.from) setEmailFrom(cfg.from);
      if (cfg.to) setEmailTo(cfg.to);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Always keep focus on the barcode field unless a modal is open
  const anyModalOpen = addGameVisible || endShiftVisible || cameraVisible;
  const refocus = () => setTimeout(() => {
    if (scanScreenFocusedRef.current && !anyModalOpen) inputRef.current?.focus();
  }, 100);

  // Refocus when tab becomes active (switching back from Dashboard/Settings)
  useFocusEffect(
    useCallback(() => {
      scanScreenFocusedRef.current = true;
      const t = setTimeout(() => {
        if (!anyModalOpen) inputRef.current?.focus();
      }, 150);
      return () => {
        scanScreenFocusedRef.current = false;
        clearTimeout(t);
      };
    }, [anyModalOpen])
  );

  // Refocus when app comes back from background
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && scanScreenFocusedRef.current && !anyModalOpen) {
        setTimeout(() => inputRef.current?.focus(), 300);
      }
    });
    return () => sub.remove();
  }, [anyModalOpen]);

  const openEmailSetup = () => {
    setDraftFrom(emailFrom);
    setDraftTo(emailTo);
    setEmailSetupVisible(true);
  };

  const saveEmailSetup = async () => {
    await saveEmailConfig(draftFrom, draftTo);
    setEmailFrom(draftFrom.trim());
    setEmailTo(draftTo.trim());
    setEmailSetupVisible(false);
  };

  const doSendEmail = async (shift: 1|2) => {
    setSendingEmail(true);
    try {
      const cfg = await getEmailConfig();
      const to = cfg.to?.trim() || emailTo.trim();
      if (!to) { showStatus(false, "No email configured — go to Settings."); return; }
      const lockedRecord = guardRecords
        .filter(r => r.shift === shift)
        .sort((a, b) => new Date(b.lockedAt).getTime() - new Date(a.lockedAt).getTime())[0];
      const reportDate = lockedRecord?.date ?? todayStr;
      const subject = `GA Scratch — Shift ${shift} Report — ${reportDate}`;
      const message = buildShiftEmailBody({ date: reportDate, shift, books });
      await sendEmailJS({ to_email: to, subject, message });
      showStatus(true, `Report emailed to ${to}`);
    } catch (err) {
      showStatus(false, err instanceof Error ? err.message : "Could not send email.");
    } finally {
      setSendingEmail(false);
    }
  };

  const doPreview = (shift: 1|2) => {
    const lockedRecord = guardRecords
      .filter(r => r.shift === shift)
      .sort((a, b) => new Date(b.lockedAt).getTime() - new Date(a.lockedAt).getTime())[0];
    const reportDate = lockedRecord?.date ?? todayStr;
    setPreviewText(buildShiftEmailBody({ date: reportDate, shift, books }));
    setPreviewVisible(true);
  };

  const doPrint = async (shift: 1|2) => {
    setPrinting(true);
    try {
      const lockedRecord = guardRecords
        .filter(r => r.shift === shift)
        .sort((a, b) => new Date(b.lockedAt).getTime() - new Date(a.lockedAt).getTime())[0];
      const reportDate = lockedRecord?.date ?? todayStr;
      const html = buildShiftReport({ date: reportDate, shift, books });
      if (Platform.OS === "web") {
        const w = window.open("", "_blank");
        if (w) { w.document.write(html); w.document.close(); w.print(); }
      } else {
        await Print.printAsync({ html });
      }
    } catch (err) {
      showStatus(false, err instanceof Error ? err.message : "Could not print.");
    } finally {
      setPrinting(false);
    }
  };

  const lastScanMsgRef = useRef<{ ok: boolean; msg: string } | null>(null);
  const showStatus = (ok: boolean, msg: string) => {
    if (statusTimer.current) clearTimeout(statusTimer.current);
    setStatus({ ok, msg });
    lastScanMsgRef.current = { ok, msg };
    if (!ok) playErrorSound();
    statusTimer.current = setTimeout(() => setStatus(null), 3500);
  };

  useEffect(() => {
    Audio.setAudioModeAsync({
      playsInSilentModeIOS: true,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
      staysActiveInBackground: false,
    }).catch(() => {});
    Audio.Sound.createAsync(require("@/assets/sounds/beep_success.wav")).then(({ sound }) => { beepSuccessRef.current = sound; }).catch(() => {});
    Audio.Sound.createAsync(require("@/assets/sounds/beep_error.wav")).then(({ sound }) => { beepErrorRef.current = sound; }).catch(() => {});
    return () => {
      beepSuccessRef.current?.unloadAsync().catch(() => {});
      beepErrorRef.current?.unloadAsync().catch(() => {});
    };
  }, []);

  const playBeep = (type: "success" | "error") => {
    const sound = type === "success" ? beepSuccessRef.current : beepErrorRef.current;
    if (sound) sound.replayAsync().catch(() => {});
    else {
      Audio.Sound.createAsync(
        type === "success" ? require("@/assets/sounds/beep_success.wav") : require("@/assets/sounds/beep_error.wav"),
        { shouldPlay: true },
      ).then(({ sound: fallbackSound }) => {
        fallbackSound.setOnPlaybackStatusUpdate((status) => {
          if (status.isLoaded && status.didJustFinish) fallbackSound.unloadAsync().catch(() => {});
        });
      }).catch(() => {});
    }
    if (type === "success") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    else Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  };

  const parsedPreview = useMemo(() => {
    if (!barcode.trim()) return null;
    try { return parseBarcode(barcode); } catch { return null; }
  }, [barcode]);

  const { addUserGame, findGame: findGameCombined } = useUserCatalog();
  const gamePreview = parsedPreview ? findGameCombined(parsedPreview.gameId) : undefined;

  const inventoryEntry = useMemo(() => {
    if (!parsedPreview) return null;
    return findByInstId(parsedPreview.instId) ?? null;
  }, [parsedPreview, findByInstId]);

  const startSerial = useMemo(() => {
    if (!parsedPreview) return 0;
    const instId = parsedPreview.instId;

    // Use Books table: most recent scan for this instId gives the last endSerial,
    // which becomes the startSerial for the next scan (mirrors Access tblLOGICguard rollover).
    const prevBook = [...books]
      .filter(b => b.instId === instId)
      .sort((a, b) => new Date(b.scannedAt).getTime() - new Date(a.scannedAt).getTime())[0];
    if (prevBook) return prevBook.endSerial;

    // Fallback: inventory lastNo
    if (inventoryEntry && inventoryEntry.lastNo > 0) return inventoryEntry.lastNo;

    return 0;
  }, [parsedPreview, books, inventoryEntry]);

  const alreadyScanned = useMemo(() => {
    if (!parsedPreview) return false;
    return books.some((b) => b.instId === parsedPreview.instId && b.shift === currentShift && localDateStr(b.scannedAt) === todayStr);
  }, [parsedPreview, books, currentShift, todayStr]);

  // Books logged for the current shift TODAY (local date, not UTC slice)
  const shiftBooks = useMemo(
    () => books.filter((b) => b.shift === currentShift && localDateStr(b.scannedAt) === todayStr),
    [books, currentShift, todayStr],
  );

  const shiftBooksCount = shiftBooks.length;

  // Books not yet scanned this shift today — floor inventory + today's other-shift history
  const unscannedBooks = useMemo(() => {
    const scannedIds = new Set(shiftBooks.map((b) => b.instId));
    const seen = new Set<string>();
    const result: { instId: string; name: string; source: "inventory" | "history" }[] = [];

    // 1. Floor inventory books not yet scanned this shift.
    //    Skip fully-used books (lastNo >= lbundle) — no tickets remain.
    for (const b of floorBooks) {
      const fullyUsed = b.lbundle > 0 && b.lastNo >= b.lbundle;
      if (!scannedIds.has(b.instId) && !fullyUsed) {
        seen.add(b.instId);
        result.push({ instId: b.instId, name: b.lname, source: "inventory" });
      }
    }

    // 2. Books from OTHER shifts in today's scan history not scanned this shift.
    //    Bug 1 fix: skip books that are already sold out in inventory.
    const soldInstIds = new Set(soldBooks.map((s) => s.instId));
    for (const b of books) {
      if (
        b.shift !== currentShift &&
        localDateStr(b.scannedAt) === todayStr &&
        !scannedIds.has(b.instId) &&
        !seen.has(b.instId) &&
        !soldInstIds.has(b.instId)
      ) {
        seen.add(b.instId);
        result.push({ instId: b.instId, name: b.displayName, source: "history" });
      }
    }

    return result;
  }, [floorBooks, shiftBooks, books, currentShift, todayStr, soldBooks]);

  // Badge count: only floor books with tickets still remaining
  const ticketsLeft = useMemo(() => {
    const scannedIds = new Set(shiftBooks.map((b) => b.instId));
    return floorBooks.filter((b) => !scannedIds.has(b.instId) && !(b.lbundle > 0 && b.lastNo >= b.lbundle)).length;
  }, [floorBooks, shiftBooks]);

  // Auto-mark floor books as sold-out when lastNo >= lbundle (no tickets remaining).
  useEffect(() => {
    const fullyUsed = floorBooks.filter((b) => b.lbundle > 0 && b.lastNo >= b.lbundle);
    for (const b of fullyUsed) {
      markSoldOut(b.id).catch(() => undefined);
    }
  }, [floorBooks]); // eslint-disable-line react-hooks/exhaustive-deps

  const shiftTotals = useMemo(() => {
    let qty = 0;
    let dollars = 0;
    for (const b of shiftBooks) {
      const q = b.endSerial - b.startSerial;
      if (q >= 0) { qty += q; dollars += q * b.lprice; }
    }
    return { qty, dollars };
  }, [shiftBooks]);

  const openAddGameModal = (gameId: string, barcode: string) => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setPendingGameId(gameId);
    setPendingBarcode(barcode);
    setNewGameName("");
    setNewGamePrice(5);
    clearBarcode();
    setAddGameVisible(true);
  };

  const doScan = async (value: string) => {
    if (scanningRef.current) {
      appendScanLog({ event: "SKIPPED", digits: value.trim().length, value: value.trim(), shift: currentShift, detail: "Already scanning" });
      return;
    }
    scanningRef.current = true;
    try {
      const trimmed = value.trim();
      if (!trimmed) return;

      appendScanLog({ event: "RECEIVED", digits: trimmed.length, value: trimmed, shift: currentShift });

      if (shiftLocked) {
        appendScanLog({ event: "SHIFT_LOCKED", digits: trimmed.length, value: trimmed, shift: currentShift });
        showStatus(false, `Shift ${currentShift} is already locked for today. Cannot scan.`);
        clearBarcode();
        refocus();
        return;
      }

      let parsed: ReturnType<typeof parseBarcode> | null = null;
      try { parsed = parseBarcode(trimmed); }
      catch {
        appendScanLog({ event: "PARSE_FAIL", digits: trimmed.length, value: trimmed, shift: currentShift, detail: "GA needs 24 digits" });
        showStatus(false, "Invalid barcode — GA needs 24 digits.");
        clearBarcode();
        refocus();
        return;
      }

      const soldEntry = findSoldByInstId(parsed.instId);
      if (soldEntry) {
        appendScanLog({ event: "SOLD_OUT", digits: trimmed.length, value: trimmed, shift: currentShift, detail: `InstId ${parsed.instId}` });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        showStatus(false, `SOLD OUT — This book was already sold out. Do not scan again.`);
        clearBarcode();
        refocus();
        return;
      }

      let invEntry = findByInstId(parsed.instId) ?? null;

      if (!invEntry) {
        try {
          invEntry = await addBook(trimmed, { onTheFly: true });
        } catch (err) {
          if (err instanceof UnknownGameError) {
            openAddGameModal(err.gameId, trimmed);
            return;
          }
          invEntry = findByInstId(parsed.instId) ?? null;
        }
      }

      // If book is in stockroom, move it to the floor now that it's being sold
      if (invEntry?.inStock) {
        await moveToFloor(invEntry.id);
        invEntry = findByInstId(parsed.instId) ?? invEntry;
      }

      try {
        const result = await scanBarcode(trimmed, { shift: currentShift });
        if (invEntry) await updateLastNo(invEntry.id, result.book.endSerial);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        const qty = result.book.endSerial - result.book.startSerial;
        appendScanLog({ event: "SCAN_OK", digits: trimmed.length, value: trimmed, shift: currentShift, detail: `${result.book.displayName} qty=${qty}` });
        showStatus(true, `${result.book.displayName}  •  ${String(result.book.startSerial).padStart(3, "0")}→${String(result.book.endSerial).padStart(3, "0")}  Qty ${qty}  $${(qty * result.book.lprice).toFixed(0)}`);
        clearBarcode();
        refocus();
      } catch (error) {
        if (error instanceof UnknownGameError) {
          openAddGameModal(error.gameId, trimmed);
          return;
        }
        const errMsg = error instanceof Error ? error.message : "Try again.";
        appendScanLog({ event: "SCAN_FAIL", digits: trimmed.length, value: trimmed, shift: currentShift, detail: errMsg });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        showStatus(false, errMsg);
        clearBarcode();
        refocus();
      }
    } finally {
      scanningRef.current = false;
    }
  };

  const saveNewGame = async () => {
    if (!newGameName.trim()) return;
    setSavingGame(true);
    try {
      const entry = makeGameEntry(pendingGameId, newGameName.trim(), newGamePrice);
      await addUserGame(entry);
      setAddGameVisible(false);
      // Retry the scan now that game is in catalog
      await doScan(pendingBarcode);
    } catch (err) {
      showStatus(false, err instanceof Error ? err.message : "Could not save game.");
    } finally {
      setSavingGame(false);
    }
  };

  // Opens the Book Finished modal for an unscanned book.
  // IMPORTANT: closes the End Shift modal first when it is open — Android crashes with two modals stacked.
  const openFinishFromScan = (b: { instId: string; name: string; source: string }) => {
    const inv = findByInstId(b.instId) ?? null;

    // Bug fix: "history" books are not in active inventory — fall back to TicketContext books for gameId
    const historyBook = books.find((bk) => bk.instId === b.instId);
    const gameId = inv?.lid ?? historyBook?.gameId ?? "";

    // startSerial: most recent Books entry for this instId → inventory lastNo → 0
    const prevBook = [...books]
      .filter(bk => bk.instId === b.instId)
      .sort((a, z) => new Date(z.scannedAt).getTime() - new Date(a.scannedAt).getTime())[0];
    const resolvedStart = prevBook?.endSerial ?? (inv && inv.lastNo > 0 ? inv.lastNo : (historyBook?.endSerial ?? 0));

    // finalSerial pre-fill: lbundle = total tickets per book = expected final serial when book is sold out
    const lbundle = inv?.lbundle ?? historyBook?.lbundle ?? 0;
    const lastNoValue = lbundle > resolvedStart ? lbundle : resolvedStart;

    // Bug fix: only re-open End Shift modal if it was actually open when this was triggered
    returnToEndShift.current = endShiftVisible;
    setEndShiftVisible(false);          // Close End Shift modal (no-op if already closed)

    setFinishingBook({ instId: b.instId, name: b.name, gameId, startSerial: resolvedStart, inv });
    setFinalSerial(String(lastNoValue).padStart(3, "0"));
    setFinishing(false);
  };

  const closeFinishModal = () => {
    setFinishingBook(null);
    if (returnToEndShift.current) {
      returnToEndShift.current = false;
      setEndShiftVisible(true);   // Return to End Shift modal
    }
  };

  const confirmBookFinished = async () => {
    if (!finishingBook) return;
    const serial = Number(finalSerial.trim());
    if (isNaN(serial) || serial < 0 || serial > 999) {
      showStatus(false, "Enter a valid serial number (000–999).");
      return;
    }
    if (serial < finishingBook.startSerial) {
      showStatus(false, `Final serial (${String(serial).padStart(3,"0")}) is less than start serial (${String(finishingBook.startSerial).padStart(3,"0")}).`);
      return;
    }
    setFinishing(true);
    try {
      const book = await recordBookFinished({
        instId: finishingBook.instId,
        gameId: finishingBook.gameId,
        shift: currentShift,
        startSerial: finishingBook.startSerial,
        endSerial: serial,
      });
      if (finishingBook.inv) {
        await updateLastNo(finishingBook.inv.id, serial);
        await markSoldOut(finishingBook.inv.id);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      playSuccessSound();
      const qty = book.endSerial - book.startSerial;
      showStatus(true, `Finished  ${book.displayName}  •  ${String(book.startSerial).padStart(3,"0")}→${String(book.endSerial).padStart(3,"0")}  Qty ${qty}  $${(qty * book.lprice).toFixed(0)}`);
      closeFinishModal();   // Re-opens End Shift modal with updated unscanned list
    } catch (err) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showStatus(false, err instanceof Error ? err.message : "Try again.");
    } finally {
      setFinishing(false);
    }
  };

  const doEndShift = () => {
    setEndShiftVisible(true);
  };

  const confirmEndShift = async () => {
    const lockedShift = currentShift;
    setEndShiftVisible(false);
    try {
      await lockShift(lockedShift);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setReportShift(lockedShift);
      setReportVisible(true);
      doSendEmail(lockedShift).catch(() => {});
    } catch (error) {
      showStatus(false, error instanceof Error ? error.message : "Could not lock shift.");
    }
  };

  const closeReport = () => {
    setReportVisible(false);
    router.push({ pathname: "/(tabs)/cash", params: { shift: String(reportShift), fresh: "1" } });
  };

  const openCamera = async () => {
    if (shiftLocked) { showStatus(false, `Shift ${currentShift} is locked.`); return; }
    if (!cameraPermission?.granted) {
      const { granted } = await requestCameraPermission();
      if (!granted) { Alert.alert("Camera access needed", "Please allow camera access to scan barcodes."); return; }
    }
    scannedRef.current = false;
    setCameraVisible(true);
  };

  const handleCameraScan = ({ data }: { data: string }) => {
    if (scannedRef.current) return;
    if (data.replace(/\D/g, "").length !== 24) return;
    scannedRef.current = true;
    setCameraVisible(false);
    void (async () => {
      await doScan(data);
      const captured = lastScanMsgRef.current;
      const success = captured?.ok !== false;
      if (success) {
        playBeep("success");
        setScanResultDialog({
          success: true,
          title: "Scan Recorded",
          msg: captured?.msg ?? "Book recorded for this shift.",
          onOk: () => {
            scannedRef.current = false;
            setScanResultDialog(null);
            setCameraKey(k => k + 1);
            setCameraVisible(true);
          },
        });
      } else {
        playBeep("error");
        setScanResultDialog({
          success: false,
          title: "Scan Error",
          msg: captured?.msg ?? "Please try again.",
          onOk: () => {
            scannedRef.current = false;
            setScanResultDialog(null);
            setCameraKey(k => k + 1);
            setCameraVisible(true);
          },
        });
      }
    })();
  };

  const fs: Partial<typeof tabletStyles> = isTablet ? tabletStyles : {};

  return (
    <View style={{ flex: 1 }}>
    <ScrollView
      style={[styles.screen, { backgroundColor: colors.background }]}
      contentContainerStyle={[styles.content, isTablet && styles.contentTablet, { paddingTop: Platform.OS === "web" ? 80 : 20, paddingBottom: 100 + insets.bottom }]}
      keyboardShouldPersistTaps="handled"
    >
      {/* Header */}
      <View style={styles.hero}>
        <View>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>{stateName} Scratch</Text>
          <Text style={[styles.title, isTablet && styles.titleTablet, { color: colors.foreground }]}>Start Shift</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Pressable
            onPress={() => router.push("/(tabs)/dashboard")}
            style={({ pressed }) => ({
              alignItems: "center",
              backgroundColor: colors.card,
              borderRadius: colors.radius,
              borderWidth: 1,
              borderColor: colors.border,
              paddingVertical: 6,
              paddingHorizontal: 10,
              opacity: pressed ? 0.7 : 1,
              flexDirection: "row",
              gap: 4,
            })}
          >
            <Feather name="grid" size={16} color={colors.primary} />
            <Text style={{ color: colors.primary, fontFamily: "Inter_700Bold", fontSize: 13 }}>Dashboard</Text>
          </Pressable>
          <View style={[styles.bubble, { backgroundColor: shiftLocked ? colors.destructive : colors.accent }]}>
            <Text style={[styles.bubbleNum, isTablet && styles.bubbleNumTablet, { color: shiftLocked ? "#fff" : colors.accentForeground }]}>{shiftBooksCount}</Text>
            <Text style={[styles.bubbleLabel, { color: shiftLocked ? "#fff" : colors.accentForeground }]}>S{currentShift}</Text>
          </View>
        </View>
      </View>

      {/* Shift locked banner */}
      {shiftLocked && (
        <View style={[styles.lockBanner, { backgroundColor: colors.destructive, borderRadius: colors.radius }]}>
          <Feather name="lock" size={16} color="#fff" />
          <Text style={[styles.lockBannerText, { color: "#fff" }]}>
            Shift {currentShift} is locked for today — scanning blocked
          </Text>
        </View>
      )}

      {/* Status banner */}
      {status && (
        <View style={[styles.banner, { backgroundColor: status.ok ? colors.success : colors.destructive, borderRadius: colors.radius }]}>
          <Feather name={status.ok ? "check-circle" : "alert-circle"} size={16} color={status.ok ? colors.foreground : "#fff"} />
          <Text style={[styles.bannerText, { color: status.ok ? colors.foreground : "#fff" }]} numberOfLines={2}>{status.msg}</Text>
        </View>
      )}

      {/* Shift selector */}
      <View style={[styles.card, fs.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
        <View style={styles.rowBetween}>
          <Text style={[styles.label, fs.label, { color: colors.foreground }]}>Shift</Text>
          <View style={styles.statsRow}>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>{shiftBooksCount} scanned</Text>
            {ticketsLeft > 0 && !shiftLocked && (
              <View style={[styles.leftBadge, { backgroundColor: colors.accent }]}>
                <Text style={[styles.leftBadgeText, { color: colors.accentForeground }]}>{ticketsLeft} left</Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.segRow}>
          {([1, 2] as ShiftNumber[]).map((shift) => {
            const selected = currentShift === shift;
            const locked = isShiftLocked(shift);
            const shift1Locked = isShiftLocked(1);

            // Hide Shift 2 button entirely while Shift 1 is still running
            if (shift === 2 && !shift1Locked) return null;

            const btnBg = locked ? "#9ca3af" : selected ? colors.primary : colors.secondary;
            const btnColor = locked ? "#fff" : selected ? colors.primaryForeground : colors.secondaryForeground;
            return (
              <Pressable
                key={shift}
                disabled={locked}
                onPress={() => { Haptics.selectionAsync(); setCurrentShift(shift); }}
                style={({ pressed }) => [styles.segBtn, fs.segBtn, {
                  backgroundColor: btnBg,
                  borderRadius: colors.radius,
                  opacity: locked ? 0.6 : pressed ? 0.75 : 1,
                }]}
              >
                <Feather name={locked ? "lock" : "unlock"} size={13} color={btnColor} />
                <Text style={[styles.segText, fs.segText, { color: btnColor }]}>
                  Shift {shift}
                </Text>
              </Pressable>
            );
          })}
        </View>

      </View>

      {/* End Shift button — always visible when shift is not locked */}
      {!shiftLocked && (
        <Pressable
          onPress={doEndShift}
          style={({ pressed }) => [styles.endShiftBtn, fs.endShiftBtn, { backgroundColor: colors.destructive, borderRadius: colors.radius, opacity: pressed ? 0.75 : 1 }]}
        >
          <Feather name="flag" size={isTablet ? 22 : 18} color="#fff" />
          <View style={{ flex: 1 }}>
            <Text style={[styles.endShiftText, fs.endShiftText, { color: "#fff" }]}>
              End Shift {currentShift}
            </Text>
            <Text style={[styles.endShiftSub, { color: "rgba(255,255,255,0.8)" }]}>
              {shiftBooksCount} books  •  ${shiftTotals.dollars.toFixed(0)} total
            </Text>
          </View>
          <Feather name="chevron-right" size={isTablet ? 22 : 18} color="#fff" />
        </Pressable>
      )}

      {/* Barcode input — hidden when locked */}
      {!shiftLocked && (
        <View style={[styles.card, fs.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.label, fs.label, { color: colors.foreground }]}>Barcode</Text>
            <Pressable
              onPress={openCamera}
              style={({ pressed }) => [styles.cameraBtn, { backgroundColor: colors.primary, borderRadius: colors.radius, opacity: pressed ? 0.75 : 1 }]}
            >
              <Feather name="camera" size={isTablet ? 20 : 16} color={colors.primaryForeground} />
              <Text style={[styles.cameraBtnText, { color: colors.primaryForeground }]}>Camera</Text>
            </Pressable>
          </View>
          <TextInput
            ref={inputRef}
            value={barcode}
            onChangeText={(val) => {
              const digits = val.replace(/\D/g, "").slice(0, 24);
              barcodeRef.current = digits;
              setBarcode(digits);
              if (digits.length === 24) {
                if (pendingScanTimeout.current) clearTimeout(pendingScanTimeout.current);
                pendingScanTimeout.current = setTimeout(() => {
                  pendingScanTimeout.current = null;
                  doScan(digits);
                }, 50);
              }
            }}
            placeholder="Scan barcode here"
            placeholderTextColor={colors.mutedForeground}
            autoCorrect={false}
            blurOnSubmit={false}
            showSoftInputOnFocus={false}
            keyboardType="number-pad"
            returnKeyType="go"
            maxLength={24}
            onSubmitEditing={() => {
              if (pendingScanTimeout.current) { clearTimeout(pendingScanTimeout.current); pendingScanTimeout.current = null; }
              doScan(barcodeRef.current);
            }}
            onBlur={() => {
              setTimeout(() => {
                if (scanScreenFocusedRef.current && !anyModalOpen) inputRef.current?.focus();
              }, 150);
            }}
            style={[styles.input, fs.input, { borderColor: colors.primary, color: colors.foreground, borderRadius: colors.radius }]}
          />

          {barcode.length > 0 && (
            <View style={[styles.preview, { backgroundColor: colors.success, borderRadius: colors.radius }]}>
              {parsedPreview && gamePreview ? (
                <>
                  <Text style={[styles.previewName, fs.previewName, { color: colors.foreground }]}>{gamePreview.lname}</Text>
                  <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                    INSTid {parsedPreview.instId}  •  ${gamePreview.lprice}  •  Start {String(startSerial).padStart(3, "0")} → End {String(parsedPreview.serialNo).padStart(3, "0")}  •  Qty {parsedPreview.serialNo - startSerial}
                  </Text>
                  {alreadyScanned && (
                    <Text style={[styles.hint, { color: colors.destructive }]}>Already scanned for Shift {currentShift}</Text>
                  )}
                </>
              ) : parsedPreview ? (
                <Text style={[styles.hint, { color: colors.destructive }]}>Game {parsedPreview.gameId} not in table</Text>
              ) : (
                <Text style={[styles.hint, { color: colors.mutedForeground }]}>{barcode.length}/24 digits…</Text>
              )}
            </View>
          )}
        </View>
      )}

      {/* Live checklist — all books that still need scanning this shift */}
      {!shiftLocked && (floorBooks.length > 0 || unscannedBooks.length > 0) && (
        <View style={[styles.card, fs.card, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
          <View style={styles.rowBetween}>
            <Text style={[styles.label, fs.label, { color: colors.foreground }]}>Books to scan</Text>
            {unscannedBooks.length > 0 ? (
              <View style={[styles.leftBadge, { backgroundColor: colors.accent }]}>
                <Text style={[styles.leftBadgeText, { color: colors.accentForeground }]}>{unscannedBooks.length} left</Text>
              </View>
            ) : (
              <Feather name="check-circle" size={18} color={colors.primary} />
            )}
          </View>

          {unscannedBooks.length === 0 ? (
            <View style={[styles.allDoneRow, { backgroundColor: colors.success, borderRadius: colors.radius }]}>
              <Feather name="check-circle" size={16} color={colors.foreground} />
              <Text style={[styles.allDoneText, { color: colors.foreground }]}>All books scanned for Shift {currentShift}!</Text>
            </View>
          ) : (
            unscannedBooks.map((b, i) => (
              <Pressable
                key={b.instId}
                onPress={() => openFinishFromScan(b)}
                style={({ pressed }) => [styles.checkRow, {
                  borderBottomColor: colors.border,
                  borderBottomWidth: i < unscannedBooks.length - 1 ? 1 : 0,
                  backgroundColor: pressed ? colors.accent : "transparent",
                  borderRadius: pressed ? colors.radius : 0,
                }]}
              >
                <Feather name="square" size={16} color={colors.mutedForeground} style={{ marginTop: 1 }} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.checkName, { color: colors.foreground }]} numberOfLines={1}>{b.name}</Text>
                  <Text style={[styles.checkMeta, { color: colors.mutedForeground }]}>INSTid {b.instId}</Text>
                </View>
                {b.source === "history" && (
                  <View style={[styles.leftBadge, { backgroundColor: colors.muted, marginRight: 6 }]}>
                    <Text style={[styles.leftBadgeText, { color: colors.mutedForeground }]}>prev</Text>
                  </View>
                )}
                <View style={[styles.checkFlagBtn, { backgroundColor: colors.primary, borderRadius: colors.radius }]}>
                  <Feather name="check" size={13} color="#fff" />
                  <Text style={[styles.checkFlagLabel, { color: "#fff" }]}>Finish</Text>
                </View>
              </Pressable>
            ))
          )}
        </View>
      )}

      {/* End Shift confirmation modal */}
      <Modal visible={endShiftVisible} transparent animationType="fade" onRequestClose={() => setEndShiftVisible(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <View style={styles.modalHeader}>
              <Feather name="flag" size={22} color={colors.warning} />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>End Shift {currentShift}?</Text>
            </View>

            {/* Unscanned books warning — mirrors VBA ScannedYesNo=False check */}
            {unscannedBooks.length > 0 && (
              <View style={[styles.warnBox, { backgroundColor: colors.warning, borderRadius: colors.radius }]}>
                <View style={styles.warnHeader}>
                  <Feather name="alert-triangle" size={16} color={colors.accentForeground} />
                  <Text style={[styles.warnTitle, { color: colors.accentForeground }]}>
                    {unscannedBooks.length} book{unscannedBooks.length !== 1 ? "s" : ""} not scanned this shift:
                  </Text>
                </View>
                {unscannedBooks.map((b) => (
                  <View key={b.instId} style={styles.warnRow}>
                    <Text style={[styles.warnItem, { color: colors.accentForeground, flex: 1 }]}>
                      • {b.instId}  —  {b.name}
                    </Text>
                    {b.source === "history" && (
                      <Text style={[styles.warnBadge, { color: colors.accentForeground }]}>prev</Text>
                    )}
                    <Pressable
                      onPress={() => openFinishFromScan(b)}
                      style={({ pressed }) => [styles.warnFlagBtn, { backgroundColor: colors.destructive, opacity: pressed ? 0.7 : 1 }]}
                    >
                      <Feather name="flag" size={13} color="#fff" />
                    </Pressable>
                  </View>
                ))}
                <Text style={[styles.warnQuestion, { color: colors.accentForeground }]}>
                  Scan each book, or tap the flag to manually close it.
                </Text>
              </View>
            )}

            {/* Shift summary — always shown */}
            <View style={[styles.summaryBox, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>Books scanned</Text>
                <Text style={[styles.summaryVal, { color: colors.foreground }]}>{shiftBooksCount}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>Qty sold</Text>
                <Text style={[styles.summaryVal, { color: colors.foreground }]}>{shiftTotals.qty}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>Total sales</Text>
                <Text style={[styles.summaryValBig, { color: colors.primary }]}>${shiftTotals.dollars.toFixed(0)}</Text>
              </View>
            </View>

            {/* Mirrors VBA: vbYesNo — cashier can still end shift despite unscanned books */}
            <Pressable
              onPress={() => {
                returnToEndShift.current = true;
                setEndShiftVisible(false);
                doPreview(currentShift);
              }}
              style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 10, borderRadius: colors.radius, backgroundColor: colors.secondary, marginBottom: 8, opacity: pressed ? 0.7 : 1 }]}
            >
              <Feather name="eye" size={16} color={colors.foreground} />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: colors.foreground }}>Preview Report</Text>
            </Pressable>
            <View style={styles.modalBtns}>
              <Pressable
                onPress={() => setEndShiftVisible(false)}
                style={({ pressed }) => [styles.cancelBtn, { backgroundColor: colors.secondary, borderRadius: colors.radius, opacity: pressed ? 0.7 : 1 }]}
              >
                <Text style={[styles.cancelBtnText, { color: colors.foreground }]}>
                  {unscannedBooks.length > 0 ? "No, Go Back" : "Cancel"}
                </Text>
              </Pressable>
              <Pressable
                onPress={confirmEndShift}
                style={({ pressed }) => [styles.lockBtn, { backgroundColor: unscannedBooks.length > 0 ? colors.destructive : colors.warning, borderRadius: colors.radius, opacity: pressed ? 0.7 : 1 }]}
              >
                <Feather name="lock" size={16} color={unscannedBooks.length > 0 ? "#fff" : colors.accentForeground} />
                <Text style={[styles.lockBtnText, { color: unscannedBooks.length > 0 ? "#fff" : colors.accentForeground }]}>
                  {unscannedBooks.length > 0 ? "Yes, End Shift" : "Lock Shift"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Book Finished modal — opened from the unscanned list in End Shift */}
      <Modal visible={!!finishingBook} transparent animationType="fade" onRequestClose={closeFinishModal}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <View style={styles.modalHeader}>
              <Feather name="flag" size={22} color={colors.destructive} />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Book Finished</Text>
            </View>

            <Text style={[styles.label, { color: colors.foreground }]} numberOfLines={2}>{finishingBook?.name}</Text>
            <Text style={[styles.hint, { color: colors.mutedForeground }]}>
              INSTid {finishingBook?.instId}  •  Start serial: {String(finishingBook?.startSerial ?? 0).padStart(3, "0")}
            </Text>

            <Text style={[styles.label, { color: colors.foreground, marginTop: 6 }]}>Final serial number (last ticket sold)</Text>
            <TextInput
              value={finalSerial}
              onChangeText={setFinalSerial}
              keyboardType="number-pad"
              maxLength={3}
              placeholder="000"
              placeholderTextColor={colors.mutedForeground}
              style={[styles.input, { borderColor: colors.primary, color: colors.foreground, borderRadius: colors.radius }]}
              autoFocus
              showSoftInputOnFocus={false}
            />

            <View style={styles.modalBtns}>
              <Pressable
                onPress={closeFinishModal}
                style={({ pressed }) => [styles.cancelBtn, { backgroundColor: colors.secondary, borderRadius: colors.radius, opacity: pressed ? 0.75 : 1 }]}
              >
                <Text style={[styles.cancelBtnText, { color: colors.foreground }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={confirmBookFinished}
                disabled={finishing}
                style={({ pressed }) => [styles.lockBtn, { backgroundColor: colors.destructive, borderRadius: colors.radius, opacity: (pressed || finishing) ? 0.75 : 1 }]}
              >
                <Feather name="flag" size={16} color="#fff" />
                <Text style={[styles.lockBtnText, { color: "#fff" }]}>{finishing ? "Saving…" : "Book Finished"}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Add New Game modal ── shown when scanned game ID not in catalog */}
      <Modal visible={addGameVisible} transparent animationType="fade" onRequestClose={() => setAddGameVisible(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <View style={styles.modalHeader}>
              <Feather name="plus-circle" size={22} color={colors.primary} />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>New Game</Text>
            </View>

            <Text style={[styles.hint, { color: colors.mutedForeground }]}>
              Game #{pendingGameId} is not in the catalog. Enter the name and price to add it permanently.
            </Text>

            <Text style={[styles.label, { color: colors.foreground, marginTop: 4 }]}>Game Name</Text>
            <TextInput
              value={newGameName}
              onChangeText={setNewGameName}
              placeholder="e.g. Lucky 7s"
              placeholderTextColor={colors.mutedForeground}
              autoFocus
              showSoftInputOnFocus={false}
              style={[styles.input, { borderColor: colors.primary, color: colors.foreground, borderRadius: colors.radius }]}
            />

            <Text style={[styles.label, { color: colors.foreground }]}>Ticket Price</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {VALID_PRICES.map(p => (
                <Pressable
                  key={p}
                  onPress={() => setNewGamePrice(p)}
                  style={[styles.priceBtn, {
                    backgroundColor: newGamePrice === p ? colors.primary : colors.secondary,
                    borderRadius: colors.radius,
                  }]}
                >
                  <Text style={[styles.priceBtnText, { color: newGamePrice === p ? colors.primaryForeground : colors.secondaryForeground }]}>
                    ${p}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={[styles.priceSummary, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}>
              <Text style={[styles.hint, { color: colors.mutedForeground }]}>Bundle size (auto)</Text>
              <Text style={[styles.label, { color: colors.foreground }]}>{bundleForPrice(newGamePrice)} tickets / book</Text>
            </View>

            <View style={styles.modalBtns}>
              <Pressable
                onPress={() => setAddGameVisible(false)}
                style={[styles.modalBtn, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}
              >
                <Text style={[styles.modalBtnText, { color: colors.secondaryForeground }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={saveNewGame}
                disabled={!newGameName.trim() || savingGame}
                style={[styles.modalBtn, { backgroundColor: colors.primary, borderRadius: colors.radius, opacity: !newGameName.trim() || savingGame ? 0.5 : 1 }]}
              >
                <Text style={[styles.modalBtnText, { color: colors.primaryForeground }]}>
                  {savingGame ? "Saving…" : "Save & Scan"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      {/* ── Shift Ended Report Modal ── */}
      <Modal visible={reportVisible} transparent animationType="fade" onRequestClose={closeReport}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <View style={[styles.modalHeader, { marginBottom: 4 }]}>
              <Feather name="check-circle" size={24} color={colors.primary} />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Shift {reportShift} Ended</Text>
            </View>
            <Text style={[styles.hint, { color: colors.mutedForeground, marginBottom: 12 }]}>
              {todayStr}  ·  Shift locked
            </Text>

            {/* Email row */}
            <View style={{ gap: 6, marginBottom: 10 }}>
              <Text style={[styles.label, { color: colors.foreground, fontSize: 12 }]}>Send to manager</Text>
              <Text style={[styles.hint, { color: emailTo ? colors.primary : colors.mutedForeground }]}>
                {emailTo ? `To: ${emailTo}` : "No email configured — tap Email Setup"}
              </Text>
            </View>

            <Pressable
              onPress={() => doSendEmail(reportShift)}
              disabled={sendingEmail}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.primary, borderRadius: colors.radius, padding: 13, opacity: (pressed || sendingEmail) ? 0.7 : 1, marginBottom: 8 })}
            >
              <Feather name="mail" size={18} color={colors.primaryForeground} />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: colors.primaryForeground }}>
                {sendingEmail ? "Sending…" : "Email Report"}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => doPrint(reportShift)}
              disabled={printing}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 13, opacity: (pressed || printing) ? 0.7 : 1, marginBottom: 8 })}
            >
              <Feather name="printer" size={18} color={colors.foreground} />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: colors.foreground }}>
                {printing ? "Opening…" : "Print Hard Copy"}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => doPreview(reportShift)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.secondary, borderRadius: colors.radius, padding: 13, opacity: pressed ? 0.7 : 1, marginBottom: 8 })}
            >
              <Feather name="eye" size={18} color={colors.foreground} />
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 15, color: colors.foreground }}>Preview Report</Text>
            </Pressable>

            <Pressable
              onPress={openEmailSetup}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, padding: 10, opacity: pressed ? 0.7 : 1, marginBottom: 8 })}
            >
              <Feather name="settings" size={15} color={colors.mutedForeground} />
              <Text style={{ fontFamily: "Inter_400Regular", fontSize: 13, color: colors.mutedForeground }}>Email Setup</Text>
            </Pressable>

            <Pressable
              onPress={closeReport}
              style={({ pressed }) => ({ alignItems: "center", padding: 12, borderRadius: colors.radius, backgroundColor: colors.destructive, opacity: pressed ? 0.7 : 1 })}
            >
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>View Totals</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Preview Report Modal ── */}
      <Modal visible={previewVisible} transparent animationType="fade" onRequestClose={() => {
        setPreviewVisible(false);
        if (returnToEndShift.current) { returnToEndShift.current = false; setTimeout(() => setEndShiftVisible(true), 300); }
      }}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius, maxHeight: "85%" }]}>
            <View style={[styles.modalHeader, { marginBottom: 8 }]}>
              <Feather name="eye" size={22} color={colors.primary} />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Report Preview</Text>
            </View>
            <ScrollView showsVerticalScrollIndicator style={{ flex: 1, backgroundColor: "#fff", borderRadius: 6 }}>
              <Text style={{ fontFamily: "Inter_400Regular", fontSize: 12, color: "#000", lineHeight: 18, padding: 10 }}>
                {previewText}
              </Text>
            </ScrollView>
            <Pressable
              onPress={() => {
                setPreviewVisible(false);
                if (returnToEndShift.current) { returnToEndShift.current = false; setTimeout(() => setEndShiftVisible(true), 300); }
              }}
              style={({ pressed }) => ({ marginTop: 14, alignItems: "center", padding: 12, borderRadius: colors.radius, backgroundColor: colors.primary, opacity: pressed ? 0.7 : 1 })}
            >
              <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: colors.primaryForeground }}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* ── Email Setup Modal ── */}
      <Modal visible={emailSetupVisible} transparent animationType="fade" onRequestClose={() => setEmailSetupVisible(false)}>
        <View style={styles.overlay}>
          <View style={[styles.modal, { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius }]}>
            <View style={styles.modalHeader}>
              <Feather name="mail" size={22} color={colors.primary} />
              <Text style={[styles.modalTitle, { color: colors.foreground }]}>Email Setup</Text>
            </View>

            <Text style={[styles.label, { color: colors.foreground, fontSize: 12 }]}>Sender Email (From)</Text>
            <TextInput
              value={draftFrom}
              onChangeText={setDraftFrom}
              placeholder="store@example.com"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              showSoftInputOnFocus={false}
              style={[styles.input, { borderColor: colors.border, color: colors.foreground, borderRadius: colors.radius }]}
            />

            <Text style={[styles.label, { color: colors.foreground, fontSize: 12 }]}>Manager Email (To)</Text>
            <TextInput
              value={draftTo}
              onChangeText={setDraftTo}
              placeholder="manager@example.com"
              placeholderTextColor={colors.mutedForeground}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              showSoftInputOnFocus={false}
              style={[styles.input, { borderColor: colors.primary, color: colors.foreground, borderRadius: colors.radius }]}
            />

            <Text style={[styles.hint, { color: colors.mutedForeground }]}>
              The report will be sent from your device's email app using these addresses.
            </Text>

            <View style={styles.modalBtns}>
              <Pressable
                onPress={() => setEmailSetupVisible(false)}
                style={[styles.cancelBtn, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}
              >
                <Text style={[styles.cancelBtnText, { color: colors.foreground }]}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={saveEmailSetup}
                disabled={!draftTo.trim()}
                style={[styles.lockBtn, { backgroundColor: colors.primary, borderRadius: colors.radius, opacity: !draftTo.trim() ? 0.5 : 1 }]}
              >
                <Feather name="save" size={15} color={colors.primaryForeground} />
                <Text style={[styles.lockBtnText, { color: colors.primaryForeground }]}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <CatalogStatusLine />

    </ScrollView>

    {/* Scan Result Dialog */}
    <Modal
      visible={scanResultDialog !== null}
      transparent
      animationType="fade"
      onRequestClose={() => scanResultDialog?.onOk()}
    >
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center", padding: 32 }}>
        <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, padding: 24, width: "100%", maxWidth: 360, gap: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Feather
              name={scanResultDialog?.success ? "check-circle" : "alert-circle"}
              size={24}
              color={scanResultDialog?.success ? "#16a34a" : "#ef4444"}
            />
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 17, color: colors.foreground, flex: 1 }}>
              {scanResultDialog?.title}
            </Text>
          </View>
          <Text style={{ fontFamily: "Inter_400Regular", fontSize: 14, color: colors.mutedForeground, lineHeight: 22 }}>
            {scanResultDialog?.msg}
          </Text>
          <Pressable
            onPress={() => scanResultDialog?.onOk()}
            style={({ pressed }) => ({
              backgroundColor: scanResultDialog?.success ? "#16a34a" : colors.primary,
              borderRadius: colors.radius,
              alignItems: "center",
              paddingVertical: 12,
              opacity: pressed ? 0.8 : 1,
              marginTop: 4,
            })}
          >
            <Text style={{ fontFamily: "Inter_700Bold", fontSize: 14, color: "#fff" }}>
              {scanResultDialog?.success ? "Scan Next" : "Try Again"}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>

    {/* Camera — full-screen absolute overlay outside ScrollView */}
    {cameraVisible && (
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 9999, backgroundColor: "#000" }}>
        <CameraView
          key={cameraKey}
          style={{ flex: 1 }}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["code128", "code39", "ean13", "ean8", "itf14", "upc_a", "upc_e", "pdf417"] }}
          onBarcodeScanned={handleCameraScan}
        />
        <View style={styles.cameraOverlay} pointerEvents="none">
          <View style={styles.cameraFinder} />
          <Text style={styles.cameraHint}>Point at the barcode on the book</Text>
        </View>
        <Pressable
          onPress={() => { setCameraVisible(false); scannedRef.current = false; }}
          style={({ pressed }) => [styles.cameraClose, { opacity: pressed ? 0.75 : 1 }]}
        >
          <Feather name="x" size={28} color="#fff" />
        </Pressable>
      </View>
    )}

    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { gap: 10, padding: 14 },
  contentTablet: { gap: 14, padding: 22 },
  hero: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", marginBottom: 2 },
  eyebrow: { fontFamily: "Inter_700Bold", fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase" },
  title: { fontFamily: "Inter_700Bold", fontSize: 26 },
  titleTablet: { fontSize: 38 },
  bubble: { alignItems: "center", borderRadius: 999, height: 64, justifyContent: "center", width: 64 },
  bubbleNum: { fontFamily: "Inter_700Bold", fontSize: 22 },
  bubbleNumTablet: { fontSize: 28 },
  bubbleLabel: { fontFamily: "Inter_700Bold", fontSize: 9, textTransform: "uppercase" },
  lockBanner: { alignItems: "center", flexDirection: "row", gap: 8, padding: 12 },
  lockBannerText: { fontFamily: "Inter_700Bold", fontSize: 13, flex: 1 },
  banner: { alignItems: "center", flexDirection: "row", gap: 8, padding: 12 },
  bannerText: { flex: 1, fontFamily: "Inter_600SemiBold", fontSize: 13 },
  card: { borderWidth: 1, gap: 8, padding: 12 },
  label: { fontFamily: "Inter_700Bold", fontSize: 14 },
  rowBetween: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  statsRow: { alignItems: "center", flexDirection: "row", gap: 6 },
  hint: { fontFamily: "Inter_400Regular", fontSize: 12 },
  leftBadge: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  leftBadgeText: { fontFamily: "Inter_700Bold", fontSize: 11 },
  allDoneRow: { alignItems: "center", flexDirection: "row", gap: 8, padding: 10 },
  allDoneText: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  checkRow: { alignItems: "center", borderBottomWidth: 1, flexDirection: "row", gap: 8, paddingVertical: 8 },
  checkName: { fontFamily: "Inter_600SemiBold", fontSize: 13 },
  checkMeta: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 1 },
  checkFlagBtn: { alignItems: "center", flexDirection: "row", gap: 5, justifyContent: "center", paddingHorizontal: 10, paddingVertical: 6 },
  checkFlagLabel: { fontFamily: "Inter_700Bold", fontSize: 12 },
  segRow: { flexDirection: "row", gap: 8 },
  segBtn: { alignItems: "center", flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 12 },
  segText: { fontFamily: "Inter_700Bold", fontSize: 14 },
  toggleBtn: { alignItems: "center", flexDirection: "row", gap: 8, justifyContent: "center", paddingVertical: 10 },
  toggleText: { fontFamily: "Inter_700Bold", fontSize: 13 },
  endShiftBtn: { alignItems: "center", flexDirection: "row", gap: 12, paddingVertical: 14, paddingHorizontal: 16 },
  endShiftText: { fontFamily: "Inter_700Bold", fontSize: 13 },
  endShiftSub: { fontFamily: "Inter_400Regular", fontSize: 11, marginTop: 2 },
  cameraBtn: { alignItems: "center", flexDirection: "row", gap: 6, paddingHorizontal: 12, paddingVertical: 7 },
  cameraBtnText: { fontFamily: "Inter_700Bold", fontSize: 13 },
  cameraOverlay: { alignItems: "center", bottom: 0, justifyContent: "center", left: 0, position: "absolute", right: 0, top: 0 },
  cameraFinder: { borderColor: "#fff", borderRadius: 12, borderWidth: 2, height: 180, width: 300 },
  cameraHint: { color: "#fff", fontFamily: "Inter_600SemiBold", fontSize: 14, marginTop: 16 },
  cameraClose: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.5)", borderRadius: 30, height: 56, justifyContent: "center", position: "absolute", right: 20, top: 60, width: 56 },
  input: { borderWidth: 2, fontFamily: "Inter_600SemiBold", fontSize: 18, paddingHorizontal: 14, paddingVertical: 12 },
  preview: { gap: 4, padding: 10 },
  previewName: { fontFamily: "Inter_700Bold", fontSize: 14 },
  overlay: { alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", flex: 1, justifyContent: "center", padding: 28 },
  modal: { borderWidth: 1, gap: 14, maxWidth: 420, padding: 22, width: "100%" },
  modalHeader: { alignItems: "center", flexDirection: "row", gap: 10 },
  modalTitle: { fontFamily: "Inter_700Bold", fontSize: 20 },
  warnBox: { gap: 6, padding: 12 },
  warnHeader: { alignItems: "center", flexDirection: "row", gap: 6 },
  warnTitle: { fontFamily: "Inter_700Bold", fontSize: 14 },
  warnRow: { alignItems: "center", flexDirection: "row", gap: 6 },
  warnFlagBtn: { alignItems: "center", borderRadius: 6, justifyContent: "center", padding: 5 },
  warnItem: { fontFamily: "Inter_500Medium", fontSize: 13, paddingLeft: 4 },
  warnBadge: { borderRadius: 4, borderWidth: 1, borderColor: "rgba(0,0,0,0.15)", fontFamily: "Inter_700Bold", fontSize: 10, paddingHorizontal: 4, paddingVertical: 1 },
  warnQuestion: { fontFamily: "Inter_700Bold", fontSize: 13, marginTop: 4 },
  summaryBox: { gap: 8, padding: 14 },
  summaryRow: { alignItems: "center", flexDirection: "row", justifyContent: "space-between" },
  summaryLabel: { fontFamily: "Inter_400Regular", fontSize: 14 },
  summaryVal: { fontFamily: "Inter_700Bold", fontSize: 15 },
  summaryValBig: { fontFamily: "Inter_700Bold", fontSize: 20 },
  modalBtns: { flexDirection: "row", gap: 10, marginTop: 4 },
  modalBtn: { alignItems: "center", flex: 1, flexDirection: "row", gap: 6, justifyContent: "center", paddingVertical: 12 },
  modalBtnText: { fontFamily: "Inter_700Bold", fontSize: 14 },
  priceBtn: { alignItems: "center", borderRadius: 8, justifyContent: "center", paddingHorizontal: 10, paddingVertical: 6 },
  priceBtnText: { fontFamily: "Inter_700Bold", fontSize: 14 },
  priceSummary: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", padding: 10 },
  cancelBtn: { alignItems: "center", flex: 1, paddingVertical: 14 },
  cancelBtnText: { fontFamily: "Inter_700Bold", fontSize: 15 },
  lockBtn: { alignItems: "center", flex: 1, flexDirection: "row", gap: 8, justifyContent: "center", paddingVertical: 14 },
  lockBtnText: { fontFamily: "Inter_700Bold", fontSize: 15 },
});

const tabletStyles = StyleSheet.create({
  card: { padding: 18, gap: 12 },
  label: { fontSize: 18 },
  segBtn: { paddingVertical: 16 },
  segText: { fontSize: 18 },
  toggleBtn: { paddingVertical: 14 },
  toggleText: { fontSize: 16 },
  endShiftBtn: { paddingVertical: 18 },
  endShiftText: { fontSize: 17 },
  input: { fontSize: 22, paddingVertical: 16, paddingHorizontal: 18 },
  previewName: { fontSize: 17 },
  priceBtn: { paddingHorizontal: 14, paddingVertical: 8 },
  priceBtnText: { fontFamily: "Inter_700Bold", fontSize: 15 },
  priceSummary: { alignItems: "center", flexDirection: "row", justifyContent: "space-between", padding: 10 },
});
