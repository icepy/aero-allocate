import { useSyncExternalStore } from "react";

export type Lang = "en" | "zh";

const STORAGE_KEY = "aero-allocate:lang";
const DEV = process.env.NODE_ENV === "development";

const listeners = new Set<() => void>();

function readLang(): Lang {
  if (!DEV) return "en";
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "zh" ? "zh" : "en";
  } catch {
    return "en";
  }
}

export function setLang(lang: Lang): void {
  if (!DEV) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // storage unavailable: keep current language
  }
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
}

export function useLang(): Lang {
  return useSyncExternalStore(subscribe, readLang, () => "en");
}

export function useT(): (en: string, zh: string) => string {
  const lang = useLang();
  return (en, zh) => (lang === "zh" ? zh : en);
}

const DICT = {
  home: { en: "← Home", zh: "← 首页" },
  dbtoolsSubtitle: { en: "Local DB Tools", zh: "本地数据库工具" },
  dbtoolsDesc: {
    en: "Inspect and edit the local IndexedDB database (aero-allocate).",
    zh: "查看并编辑本地 IndexedDB 数据库（aero-allocate）。",
  },
  language: { en: "Language", zh: "语言" },
} as const;

export type DictKey = keyof typeof DICT;

export function translate(lang: Lang, key: DictKey): string {
  return DICT[key][lang];
}
