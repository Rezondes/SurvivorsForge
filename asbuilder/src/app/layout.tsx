import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "ASBuilder",
  description: "Build planner for Azeroth Survivors. Plan spells, rings, trinkets and amulets for every stage of a run.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
