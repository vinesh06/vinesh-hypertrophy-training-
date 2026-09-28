import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vinesh Hypertrophy",
  description: "A focused hypertrophy training system.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
