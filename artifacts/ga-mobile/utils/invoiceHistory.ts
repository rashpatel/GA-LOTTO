import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "nj-scratch-invoice-history";
const MAX_RECORDS = 100;

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  orderedDate: string;
  scannedAt: string;
  totalBooks: number;
  added: number;
  items: Array<{ gameId: string; instId: string; lname: string; found: boolean }>;
}

export async function saveInvoiceRecord(record: Omit<InvoiceRecord, "id">): Promise<void> {
  const existing = await getInvoiceHistory();
  const newRecord: InvoiceRecord = { id: Date.now().toString(), ...record };
  const updated = [newRecord, ...existing].slice(0, MAX_RECORDS);
  await AsyncStorage.setItem(KEY, JSON.stringify(updated));
}

export async function getInvoiceHistory(): Promise<InvoiceRecord[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (!raw) return [];
  try { return JSON.parse(raw) as InvoiceRecord[]; } catch { return []; }
}

export async function clearInvoiceHistory(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
