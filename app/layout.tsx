import type { Metadata } from "next"
import "./globals.css"
import MotionLayer from "@/components/ui/MotionLayer"

export const metadata: Metadata = {
  title: "Agenda — Konrad Fernández | Chile Ventures",
  description: "Agenda una reunión con Konrad Fernández, Head of Scouting en Chile Ventures",
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=Instrument+Serif:ital@0;1&display=swap" rel="stylesheet" />
      </head>
      <body>
        <MotionLayer />
        {children}
      </body>
    </html>
  )
}
