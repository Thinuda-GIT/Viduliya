/**
 * App-wide constants. The product name is a working title kept here so it can be renamed
 * in one place (also update tauri.conf.json productName/identifier and the README).
 */
export const APP_NAME = "Viduli";
export const APP_NAME_SI = "විදුලි";
export const APP_VERSION = "0.9.0";
export const DB_URL = "sqlite:viduli.db";

/**
 * The project's GitHub repository ("owner/name"), set at build time by the release workflow
 * (VITE_REPO). Local builds leave it empty, which turns off online rate checks.
 */
export const REPO: string = import.meta.env.VITE_REPO ?? "";

/** Where the app fetches the latest tariff file (section 4.6): the raw file on main. */
export const REMOTE_TARIFF_URL = REPO ? `https://raw.githubusercontent.com/${REPO}/main/tariffs/lk-tariffs.json` : "";

/** Releases page, for "what's new" links. */
export const RELEASES_URL = REPO ? `https://github.com/${REPO}/releases` : "";
