import { PRIVACYCHAD_SERVER_URL } from "@rakazo/contracts/default-server";
/** Shared by connection settings and reporting before the full API module can load. */
export const API_BASE_STORAGE_KEY = "rakazo.api_base";
export const LOCAL_API = "http://127.0.0.1:3100";
/**
 * A release build without EXPO_PUBLIC_API_URL uses the privacychad server; a development build
 * (or a test, where React Native's __DEV__ is not defined) uses this computer.
 */
export const DEFAULT_API =
  process.env.EXPO_PUBLIC_API_URL ??
  (typeof __DEV__ === "boolean" && !__DEV__ ? PRIVACYCHAD_SERVER_URL : LOCAL_API);
