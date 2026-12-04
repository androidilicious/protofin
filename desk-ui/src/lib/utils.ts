import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const bp = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? "n/a" : `${v.toFixed(digits)} bp`;

export const signed = (v: number, digits = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}`;

export const pct = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? "n/a" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}%`;

export const pValue = (v: number | null | undefined) =>
  v === null || v === undefined ? "n/a" : v < 0.0001 ? "< 0.0001" : v.toFixed(4);

export function longDate(iso: string | null | undefined) {
  if (!iso) return "n/a";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

export function dateTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
}

// In the built site the page lives at /desk/ and its data at /data/desk/. In development the
// site folder is served from the root.
export const DATA_BASE = import.meta.env.DEV ? "/data/desk/" : new URL("../data/desk/", document.baseURI).toString();

export async function getJson<T>(file: string): Promise<T> {
  const res = await fetch(DATA_BASE + file, { cache: "no-store" });
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return (await res.json()) as T;
}
