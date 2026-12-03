import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = { title:"Agua Lite", description:"Gestión de pedidos, reparto, inventario y cuadre diario.", applicationName:"Agua Lite", manifest:"/manifest.webmanifest" };
export const viewport: Viewport = { themeColor:"#0284C7", width:"device-width", initialScale:1 };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="es"><body>{children}</body></html>; }
