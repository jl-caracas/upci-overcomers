"use client";

import { createContext, type ReactNode, useContext, useId, useRef, useSyncExternalStore } from "react";
import { filipino } from "./translations";

type Preferences = {
  language: "en" | "fil";
  theme: "light" | "dark" | "system";
  textSize: "standard" | "large" | "larger";
  reduceMotion: boolean;
  highContrast: boolean;
};

const defaults: Preferences = {
  language: "en",
  theme: "light",
  textSize: "standard",
  reduceMotion: false,
  highContrast: false,
};
const key = "overcomers-portal-preferences";
const changed = "overcomers-portal-preferences-changed";
const darkQuery = "(prefers-color-scheme: dark)";
let temporaryPreferences: string | null = null;

function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener(changed, update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(changed, update);
  };
}

function snapshot() {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return temporaryPreferences;
  }
}

function readPreferences(value: string | null): Preferences {
  if (!value) return defaults;
  try {
    const stored: Partial<Preferences> = JSON.parse(value);
    return {
      language: stored.language === "fil" ? "fil" : "en",
      theme: stored.theme === "dark" || stored.theme === "system" ? stored.theme : "light",
      textSize: stored.textSize === "large" || stored.textSize === "larger" ? stored.textSize : "standard",
      reduceMotion: stored.reduceMotion === true,
      highContrast: stored.highContrast === true,
    };
  } catch {
    return defaults;
  }
}

function save(preferences: Preferences) {
  const value = JSON.stringify(preferences);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    temporaryPreferences = value;
  }
  window.dispatchEvent(new Event(changed));
}

function subscribeToTheme(update: () => void) {
  const media = window.matchMedia(darkQuery);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

const getSystemDark = () => window.matchMedia(darkQuery).matches;
const PreferencesContext = createContext(defaults);
const english = (text: string) => text;
const translateFilipino = (text: string) => filipino.get(text) ?? text;

export function usePortalText() {
  return useContext(PreferencesContext).language === "fil" ? translateFilipino : english;
}

export function usePortalLocale() {
  return useContext(PreferencesContext).language === "fil" ? "fil-PH" : "en-PH";
}

export function PortalPreferences({ children }: { children: ReactNode }) {
  const preferences = readPreferences(useSyncExternalStore(subscribe, snapshot, () => null));
  const systemDark = useSyncExternalStore(subscribeToTheme, getSystemDark, () => false);
  const theme = preferences.theme === "system" ? (systemDark ? "dark" : "light") : preferences.theme;
  return (
    <PreferencesContext.Provider value={preferences}>
      <div className="portal-preferences" lang={preferences.language} data-theme={theme}
        data-text-size={preferences.textSize} data-reduce-motion={preferences.reduceMotion}
        data-high-contrast={preferences.highContrast}>
        {children}
      </div>
    </PreferencesContext.Provider>
  );
}

export function AccessibilityButton({ onOpen }: { onOpen: () => void }) {
  const preferences = useContext(PreferencesContext);
  const t = usePortalText();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const heading = useId();

  return (
    <>
      <button type="button" className="icon-btn" aria-label={t("Accessibility settings")}
        title={t("Accessibility settings")} aria-haspopup="dialog" aria-controls={id}
        onClick={() => { onOpen(); dialog.current?.showModal(); }}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="5" r="2" />
          <path d="m4 9 8 2 8-2m-8 2v4m0 0-4 6m4-6 4 6" />
        </svg>
      </button>
      <dialog ref={dialog} className="modal portal-details accessibility-dialog" id={id} aria-labelledby={heading}>
        <div className="modal-header">
          <h2 className="modal-title" id={heading}>{t("Accessibility settings")}</h2>
          <button type="button" className="modal-close" aria-label={t("Close")} onClick={() => dialog.current?.close()}>×</button>
        </div>
        <div className="modal-body stack">
          <label className="form-field">
            {t("Language")}
            <select value={preferences.language}
              onChange={(event) => save({ ...preferences, language: event.target.value as Preferences["language"] })}>
              <option value="en" lang="en">English</option>
              <option value="fil" lang="fil">Filipino</option>
            </select>
          </label>
          <label className="form-field">
            {t("Appearance")}
            <select value={preferences.theme}
              onChange={(event) => save({ ...preferences, theme: event.target.value as Preferences["theme"] })}>
              <option value="light">{t("Light")}</option>
              <option value="dark">{t("Dark")}</option>
              <option value="system">{t("System")}</option>
            </select>
          </label>
          <label className="form-field">
            {t("Text size")}
            <select value={preferences.textSize}
              onChange={(event) => save({ ...preferences, textSize: event.target.value as Preferences["textSize"] })}>
              <option value="standard">{t("Standard")}</option>
              <option value="large">{t("Large")}</option>
              <option value="larger">{t("Extra large")}</option>
            </select>
          </label>
          <label className="checkline">
            <input type="checkbox" checked={preferences.highContrast}
              onChange={(event) => save({ ...preferences, highContrast: event.target.checked })} />
            {t("High contrast")}
          </label>
          <label className="checkline">
            <input type="checkbox" checked={preferences.reduceMotion}
              onChange={(event) => save({ ...preferences, reduceMotion: event.target.checked })} />
            {t("Reduce motion")}
          </label>
          <div>
            <button type="button" className="btn btn-outline" onClick={() => save(defaults)}>{t("Reset preferences")}</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
