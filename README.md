# Agua Lite Santiago

Sistema web y PWA para administrar una distribuidora de agua con operación en **Santiago, Región Metropolitana, Chile**.

## Configuración regional obligatoria

- País: Chile.
- Ciudad/área inicial: Santiago y comunas de cobertura configuradas.
- Idioma: español de Chile (`es-CL`).
- Moneda: peso chileno (`CLP`), sin decimales.
- Zona horaria: `America/Santiago`, respetando automáticamente horario de invierno/verano.
- Teléfonos: formato chileno con prefijo `+56`.
- Direcciones: calle, número, unidad/local, comuna y referencia.
- Navegación del conductor: Google Maps con destino en Chile.
- Medios de pago contemplados: efectivo, transferencia bancaria y otros autorizados.

Comunas cargadas para la cobertura inicial: Santiago Centro, Providencia, Las Condes, Macul, Peñalolén, La Florida, San Ramón, San Miguel, San Joaquín, Estación Central, Independencia, Recoleta y Puente Alto. La lista se administra desde `al_zones`.

## Stack

- Next.js App Router + React + TypeScript.
- Tailwind CSS.
- Supabase PostgreSQL, Authentication y Row Level Security (RLS).
- Gemini API en un Route Handler del servidor.
- Vercel con despliegue desde GitHub.
- Google Maps para abrir la navegación de cada entrega.

## Desarrollo local

Requiere Node.js 20.9+.

```bash
npm install
cp .env.example .env.local
npm run dev
```

No subas secretos a GitHub.

## Variables de entorno

- `NEXT_PUBLIC_SUPABASE_URL`: URL del proyecto Supabase.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: clave pública/publishable de Supabase.
- `GEMINI_API_KEY`: clave privada de Google AI Studio; solo se usa en el servidor.

Las variables públicas de Supabase están configuradas en Vercel para los entornos existentes. `GEMINI_API_KEY` debe estar configurada como variable cifrada en Vercel para habilitar la interpretación de pedidos con IA. Nunca compartas claves privadas en el chat ni en el repositorio.

## Base de datos y transición

La aplicación nueva utiliza el esquema operativo con tablas `al_*`, migraciones incrementales y funciones RPC transaccionales. Las tablas antiguas (`perfiles`, `clientes`, `productos`, `pedidos`, etc.) se conservan para no borrar el historial ni romper la versión anterior; no deben usarse para nuevas operaciones de Agua Lite Santiago.

No reiniciar ni borrar datos históricos para adaptar la región. Las migraciones nuevas deben ser incrementales y conservar registros existentes.

## Roles del equipo

- Administración.
- Despacho.
- Conductor.
- Ayudante.
- Finanzas.
- Supervisor de planta (cuando se habilite su flujo).

Cada trabajador utiliza su propia cuenta. Administración asigna los permisos desde **Rutas y equipo**. No se deben compartir credenciales administrativas.

## Funcionalidad implementada en la rama de trabajo

- Acceso y registro con Supabase Auth.
- Inicio de administración para la primera cuenta.
- Resumen operativo.
- Registro y consulta de clientes y direcciones.
- Creación de pedidos con precio calculado desde las tarifas activas.
- Catálogo de productos, tarifas y tipos de envases.
- Flota de camiones e inventario por ubicación.
- Carga de camiones y recepción de devoluciones.
- Planificación de rutas, asignación de conductor/ayudante y pedidos.
- Panel móvil del conductor: paradas, direcciones, contacto, navegación, entregas, cobros y gastos.
- Registro de abonos a deudas anteriores.
- Cierre de caja del camión y revisión administrativa de diferencias.
- Formato monetario CLP y fechas en hora de Santiago.

## Datos comerciales y pendientes

Los precios cargados deben contrastarse con la lista comercial aprobada antes de vender. Los valores PMIN/PMAX de minimarkets no tienen tramos de cantidad definidos todavía; no se deben inventar ni aplicar automáticamente como si fueran una tarifa única. Las reglas de préstamo/alquiler de envases, capacidades reales de camiones, patentes y datos legales de la empresa también deben confirmarse antes de operar.

## Estado y puesta en producción

La rama `database-design-v1` es la versión de trabajo y su preview sirve para pruebas. La versión de producción anterior no debe considerarse sustituida hasta completar pruebas reales controladas del ciclo:

1. Crear pedido.
2. Asignar camión, conductor y ayudante.
3. Cargar inventario.
4. Iniciar ruta.
5. Registrar entregas completas, parciales y no realizadas.
6. Registrar envases entregados, vacíos y dañados.
7. Registrar cobros, abonos antiguos y gastos.
8. Enviar cierre de caja.
9. Recibir el camión en planta y conciliar inventario/envases.
10. Revisar auditoría, permisos y diferencias.

No utilizar el sistema como único registro comercial hasta aprobar estas pruebas y la revisión de seguridad.

## Seguridad

- RLS debe estar habilitado en todas las tablas expuestas.
- Las operaciones críticas deben validar usuario, rol, asignación y estado.
- No exponer claves de servicio en el navegador.
- No borrar movimientos financieros ni de inventario: corregir mediante movimientos compensatorios auditables.
- Revisar periódicamente los avisos de seguridad y rendimiento de Supabase.
