"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { darkModeQuery, readTheme, themeStorageKey, type Theme } from "./theme-settings";

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("light");
  const preference = useRef<Theme | null>(null);

  function apply(next: Theme) {
    document.documentElement.dataset.theme = next;
    setTheme(next);
  }

  useEffect(() => {
    const system = window.matchMedia(darkModeQuery);
    try {
      preference.current = readTheme(localStorage.getItem(themeStorageKey));
    } catch {
      preference.current = null;
    }

    function sync() {
      apply(preference.current ?? (system.matches ? "dark" : "light"));
    }

    function syncStorage(event: StorageEvent) {
      if (event.key === themeStorageKey || event.key === null) {
        preference.current = readTheme(event.newValue);
        sync();
      }
    }

    sync();
    system.addEventListener("change", sync);
    window.addEventListener("storage", syncStorage);
    return () => {
      system.removeEventListener("change", sync);
      window.removeEventListener("storage", syncStorage);
    };
  }, []);

  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    preference.current = next;
    apply(next);
    try {
      localStorage.setItem(themeStorageKey, next);
    } catch {
      // The choice still applies for this visit when browser storage is disabled.
    }
  }

  return (
    <button
      className="theme-toggle"
      type="button"
      aria-label="Dark mode"
      aria-pressed={theme === "dark"}
      title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      onClick={toggle}
    >
      <Moon className="theme-icon-moon" size={17} aria-hidden="true" />
      <Sun className="theme-icon-sun" size={18} aria-hidden="true" />
    </button>
  );
}
