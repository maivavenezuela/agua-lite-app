import type { Metadata, Viewport } from "next";
import "./globals.css";
export const metadata: Metadata = { title:"Agua Lite | Santiago, Chile", description:"Gestión de pedidos, clientes, inventario, rutas y reparto de agua en Santiago de Chile.", applicationName:"Agua Lite Santiago", manifest:"/manifest.webmanifest", openGraph:{title:"Agua Lite | Santiago, Chile",description:"Gestión de distribución de agua en Santiago de Chile.",locale:"es_CL",type:"website"} };
export const viewport: Viewport = { themeColor:"#0284C7", width:"device-width", initialScale:1 };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="es-CL"><body>{children}</body></html>; }
