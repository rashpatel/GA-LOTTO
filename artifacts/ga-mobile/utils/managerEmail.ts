import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY_FROM   = "ga-scratch-email-from";
const KEY_TO     = "ga-scratch-email-to";
const KEY_SERVER = "ga-scratch-server-domain";

const DEFAULT_SERVER_DOMAIN = "recovery-manager.replit.app";

function cleanDomain(raw: string): string {
  return raw.trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
}

export async function getEmailConfig(): Promise<{ from: string; to: string }> {
  const [from, to] = await Promise.all([
    AsyncStorage.getItem(KEY_FROM),
    AsyncStorage.getItem(KEY_TO),
  ]);
  return { from: from ?? "scannerpospatel@gmail.com", to: to ?? "rashpatel17@gmail.com" };
}

export async function saveEmailConfig(from: string, to: string): Promise<void> {
  await Promise.all([
    AsyncStorage.setItem(KEY_FROM, from.trim()),
    AsyncStorage.setItem(KEY_TO, to.trim()),
  ]);
}

export async function getServerDomain(): Promise<string> {
  // Always use the stable published API. Clear any previously saved override so
  // stale device storage cannot route traffic to an arbitrary host.
  void AsyncStorage.removeItem(KEY_SERVER);
  return DEFAULT_SERVER_DOMAIN;
}
