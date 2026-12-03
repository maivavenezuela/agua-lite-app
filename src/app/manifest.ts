import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest { return { name:"Agua Lite", short_name:"Agua Lite", description:"Gestión de distribución de agua", start_url:"/", display:"standalone", background_color:"#F8FAFC", theme_color:"#0284C7", icons:[] }; }
