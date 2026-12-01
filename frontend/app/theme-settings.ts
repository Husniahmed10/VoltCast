export type Theme = "light" | "dark";

export const themeStorageKey = "voltcast-theme";
export const darkModeQuery = "(prefers-color-scheme: dark)";

export function readTheme(value: string | null): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}
