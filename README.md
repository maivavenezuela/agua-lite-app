# Agua Lite

Sistema web/PWA para gestionar pedidos, clientes y fiados, camiones, inventario y operaciones de reparto de una distribuidora de agua.

## Stack
- Next.js App Router + React + TypeScript
- Tailwind CSS
- Supabase PostgreSQL, Authentication y Row Level Security (RLS)
- Gemini API en un Route Handler del servidor
- Vercel Hobby con despliegue automático desde GitHub

## Desarrollo local
Requiere Node.js 20.9+.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Configura las variables de `.env.local`. No subas secretos a GitHub.

## Variables de entorno
- `NEXT_PUBLIC_SUPABASE_URL`: URL del proyecto Supabase.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: clave pública/publishable de Supabase.
- `GEMINI_API_KEY`: clave privada de Google AI Studio; solo se usa en el servidor.

Las dos variables públicas de Supabase ya están configuradas en Vercel para production, preview y development. `GEMINI_API_KEY` aún debe añadirse en Vercel como variable cifrada para habilitar la interpretación con IA.

## Base de datos
El esquema inicial está en `supabase/schema.sql`. Las migraciones posteriores están en `supabase/migrations/` y deben aplicarse en orden en un proyecto nuevo.

Migraciones aplicadas en el proyecto actual:
1. `initial_agua_lite_schema`: tablas base, RLS, productos iniciales y RPC de entrega.
2. `auth_profile_trigger`: crea un perfil por defecto al registrar una cuenta nueva.
3. `truck_loading_and_expenses`: historial de cargas, carga atómica de camiones y registro seguro de gastos.

## Primer acceso de administrador
1. Abre la aplicación y selecciona **Crear cuenta**.
2. Registra tu correo y confirma el correo si Supabase lo solicita.
3. En Supabase → SQL Editor, ejecuta este comando reemplazando el correo:

```sql
update public.perfiles
set rol = 'admin'
where id = (select id from auth.users where email = 'TU_CORREO');
```

4. Inicia sesión de nuevo. Las cuentas nuevas empiezan con rol `repartidor`; solo el administrador debe asignar el rol `admin`.

## Funcionalidad disponible
- Inicio de sesión y registro con Supabase Auth.
- Perfil automático para cada nuevo usuario.
- Panel administrativo conectado a Supabase.
- Indicadores de pedidos, pendientes, inventario y saldos.
- Alta y consulta de clientes con saldo pendiente y envases prestados.
- Registro de pedidos por cliente y producto, con precio calculado y estado inicial `por_confirmar`.
- Actualización de precios de productos.
- Alta de camiones y registro transaccional de carga desde bodega.
- Tablas con RLS y operaciones críticas mediante funciones SQL con validación de permisos.

## Interpretación de pedidos con IA
`POST /api/ai/parse-order` interpreta un mensaje informal y devuelve un borrador JSON. No crea pedidos automáticamente: un operador debe revisar y confirmar. Requiere `GEMINI_API_KEY`.

## Próximas fases
- WhatsApp Cloud API/webhook y confirmación de pedidos por el cliente.
- Asignación completa de rutas y PWA del repartidor.
- Registro de entrega, cobro parcial, cobro de deuda anterior y envases retornados.
- Registro de gastos y cuadre diario por camión y general.
- Mapas con Leaflet + OpenStreetMap.
- Pruebas automatizadas y validación operativa con datos de prueba.

## Estado
MVP en construcción. No usar todavía como sistema único de registro comercial hasta completar las fases pendientes y probar los flujos con datos de prueba.
