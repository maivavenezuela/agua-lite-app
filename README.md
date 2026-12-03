# Agua Lite

Sistema web/PWA inicial para gestionar pedidos, clientes, fiados, camiones, inventario y cuadre diario.

## Stack
- Next.js App Router + React + TypeScript
- Tailwind CSS
- Supabase PostgreSQL con RLS
- Gemini API en un Route Handler del servidor

## Instalación
Requiere Node.js 20.9+.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Configura las variables de `.env.local`. No subas secretos a GitHub.

## Base de datos
Ejecuta `supabase/schema.sql` desde Supabase SQL Editor. Después de crear un usuario en Supabase Auth, asígnale el rol `admin` en `public.perfiles`.

## Gemini
`POST /api/ai/parse-order` interpreta un mensaje informal y devuelve un borrador JSON. No crea pedidos automáticamente: un operador debe revisar y confirmar.

## Estado
Es una base inicial, no una aplicación terminada. WhatsApp Cloud API/webhook, autenticación completa, pantallas operativas, mapas, pruebas y despliegue quedan para fases posteriores. Revisa `docs/DECISIONS.md` antes de usar datos reales.