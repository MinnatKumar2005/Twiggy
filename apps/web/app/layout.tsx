import type { Metadata } from "next";
import "./globals.css";
import { AppProvider } from "@/components/store";
export const metadata: Metadata = {
  title: "TWIGGY GENIE — Your cravings. Our magic.",
  description:
    "A little intelligence. A lot of delicious. Meet your personal food companion.",
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
