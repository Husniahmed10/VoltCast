import type { Metadata } from "next";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/manrope/wght.css";
import "./globals.css";
import { darkModeQuery, themeStorageKey } from "./theme-settings";

export const metadata: Metadata = {
  title: "VoltCast | Household electricity forecast",
  description: "Forecast next month’s household electricity use from your last three readings.",
};

const initializeTheme = `(() => {
  let saved;
  try { saved = localStorage.getItem(${JSON.stringify(themeStorageKey)}); } catch {}
  const dark = matchMedia(${JSON.stringify(darkModeQuery)}).matches;
  document.documentElement.dataset.theme =
    saved === "light" || saved === "dark" ? saved : dark ? "dark" : "light";
})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: initializeTheme }} /></head>
      <body>{children}</body>
    </html>
  );
}
