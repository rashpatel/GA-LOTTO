import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY_PRINTER_IP = "ga-scratch-printer-ip";

export async function getPrinterIp(): Promise<string> {
  return (await AsyncStorage.getItem(KEY_PRINTER_IP)) ?? "";
}

export async function savePrinterIp(ip: string): Promise<void> {
  await AsyncStorage.setItem(KEY_PRINTER_IP, ip.trim());
}
