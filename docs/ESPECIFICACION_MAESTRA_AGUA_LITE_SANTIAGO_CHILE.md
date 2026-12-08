# Especificación maestra — Agua Lite Santiago, Chile

## 1. Objetivo

Agua Lite es un sistema web y PWA para administrar una distribuidora de agua con operación inicial en Santiago, Región Metropolitana, Chile. Centraliza pedidos, clientes, despacho, rutas, camiones, inventario, envases retornables, entregas, cobros, saldos pendientes, gastos y cierres diarios.

La operación y la interfaz se diseñan para Chile; no se reutilizan métodos de pago, formatos monetarios ni configuraciones regionales de otros países.

## 2. Configuración de Chile

- País: Chile.
- Ciudad y zona inicial: Santiago, Región Metropolitana.
- Idioma: español de Chile (`es-CL`).
- Moneda: peso chileno (`CLP`), sin decimales.
- Zona horaria: `America/Santiago`, con cambio automático entre horario de verano e invierno.
- Teléfonos: prefijo internacional `+56`.
- Direcciones: calle, número, departamento/local, comuna o sector de reparto y referencia.
- Navegación: enlaces de destino en Chile desde el panel móvil del conductor.
- Medios de pago de la operación: efectivo y transferencia bancaria; otros medios solo si administración los habilita.
- Los registros financieros se almacenan como importes enteros en CLP.

## 3. Cobertura inicial

Comunas y sectores configurados para el reparto:

1. Santiago Centro
2. Providencia
3. Las Condes
4. Macul
5. Peñalolén
6. La Florida
7. San Ramón
8. San Miguel
9. San Joaquín
10. Estación Central
11. Independencia
12. Recoleta
13. Puente Alto

La lista se administra desde el catálogo de zonas. No se debe asumir cobertura fuera de estas zonas sin autorización de administración.

## 4. Tecnología

- Aplicación web y PWA: Next.js, React, TypeScript y Tailwind CSS.
- Datos, autenticación y permisos: Supabase PostgreSQL, Auth y RLS.
- Hosting y despliegues: Vercel.
- Interpretación asistida de pedidos: Gemini API en servidor, cuando se configure la clave.
- Navegación de entregas: Google Maps mediante enlaces de destino.
- WhatsApp: integración futura mediante WhatsApp Cloud API/webhook.

Las claves privadas nunca se guardan en el navegador ni en el repositorio.

## 5. Flujo operativo

### 5.1 Recepción y creación de pedidos

1. El pedido llega por WhatsApp, teléfono o registro manual.
2. La IA puede interpretar el mensaje y proponer un borrador estructurado.
3. Despacho revisa cliente, productos, cantidades, dirección, comuna, fecha y notas.
4. Un usuario autorizado confirma el pedido y el sistema calcula el precio desde la tarifa activa.
5. Los pedidos quedan disponibles para asignación a ruta.

La IA no debe crear ni confirmar pedidos, modificar precios o prometer horarios sin revisión humana.

### 5.2 Despacho y carga

1. Administración o despacho crea una ruta para una fecha.
2. Se asigna un camión, conductor, ayudante opcional y pedidos.
3. Planta registra la carga que sale desde la ubicación de planta hacia el camión.
4. El inventario se descuenta y se registra mediante movimientos trazables.

### 5.3 Aplicación móvil del conductor

El conductor inicia sesión con su propia cuenta y solo ve las rutas que tiene asignadas. El panel debe mostrar:

- Camión, fecha, paradas y pedidos.
- Nombre y teléfono del cliente.
- Dirección, comuna/sector y referencia.
- Acceso para llamar y abrir la navegación.
- Productos y cantidades solicitadas.
- Saldo pendiente del cliente y envases prestados, cuando corresponda.
- Registro de entrega completa, parcial o no realizada.
- Registro de botellones llenos entregados, vacíos recibidos y dañados.
- Cobros en efectivo o transferencia.
- Abonos a saldos anteriores.
- Gastos autorizados de la ruta.
- Resumen y declaración del efectivo para el cierre.

### 5.4 Entregas, pagos y saldos pendientes

Cada entrega registra los productos realmente entregados. El sistema debe permitir pagos parciales y mantener el saldo pendiente del cliente. Los abonos de deudas anteriores se registran sin crear un pedido nuevo.

Cada pago debe registrar monto, fecha, método, responsable y referencia cuando exista. Los cobros se asignan a cargos para evitar duplicaciones y conservar el historial.

### 5.5 Devolución y cierre diario

Al regresar a planta se registran los productos sobrantes y los botellones llenos, vacíos y dañados recibidos. El cierre por camión compara:

- Efectivo esperado y efectivo declarado.
- Transferencias recibidas.
- Gastos pagados desde la caja del camión.
- Diferencias de dinero.
- Envases cargados, entregados, sobrantes, vacíos y dañados.

Las diferencias deben quedar registradas para revisión de administración. No se deben borrar movimientos para cuadrar saldos.

## 6. Datos y módulos

La nueva aplicación utiliza las tablas operativas con prefijo `al_` para:

- Clientes, direcciones y zonas.
- Productos, categorías, listas de precios y reglas tarifarias.
- Camiones, asignaciones, rutas y pedidos.
- Ubicaciones, movimientos de inventario y cargas/devoluciones.
- Tipos de envases, movimientos y préstamos a clientes.
- Entregas, cargos, pagos y aplicaciones de pagos.
- Movimientos de caja, gastos, proveedores y compras.
- Obligaciones, cuotas, cierres, auditoría y adjuntos.

Las tablas del sistema anterior se conservan durante la transición. No deben borrarse ni utilizarse para nuevas operaciones sin una migración revisada.

## 7. Roles

- Administración: control general y permisos.
- Despacho: clientes, pedidos y planificación de rutas.
- Conductor: ruta y operaciones asignadas.
- Ayudante: apoyo operativo con acceso limitado a la ruta.
- Finanzas: revisión de cobros, gastos y cierres.
- Supervisor de planta: rol previsto para recepción y control físico de inventario.

Cada trabajador utiliza su propia cuenta. No se comparten credenciales administrativas.

## 8. Pantallas principales

1. Acceso y registro.
2. Resumen operativo.
3. Clientes y direcciones de Santiago.
4. Pedidos y tarifas.
5. Flota y asignaciones.
6. Inventario de planta y camiones.
7. Rutas y equipo.
8. Panel móvil del conductor.
9. Entrega y cobro.
10. Gastos y cierre de caja.
11. Recepción de camiones y conciliación de envases.
12. Finanzas, proveedores y obligaciones, según se habiliten sus pantallas.

## 9. Reglas de adaptación regional

- Mostrar siempre CLP en todos los importes.
- Mostrar fechas y horas en la zona `America/Santiago`.
- Usar formatos de español de Chile.
- Registrar teléfonos con prefijo +56 cuando corresponda.
- Solicitar comuna o sector desde las zonas configuradas.
- Las direcciones usadas para navegación deben incluir Chile.
- No incorporar métodos de pago ajenos a la operación chilena.
- No inventar RUT, patentes, datos tributarios, precios, tramos de cantidad ni reglas de envases.

## 10. Pendientes antes de producción

- Definir los tramos exactos de PMIN/PMAX para minimarkets.
- Confirmar patentes y capacidades reales de los camiones.
- Confirmar reglas de préstamo/alquiler y cobro de envases dañados.
- Configurar y probar WhatsApp Cloud API si se utilizará.
- Completar pruebas integrales con cuentas y datos ficticios.
- Revisar RLS, permisos y funciones privilegiadas.
- No sustituir la versión de producción hasta aprobar el flujo completo de pedido, carga, ruta, entrega, cobro, devolución y cierre.


## 11. Ventas directas durante una ruta

- El conductor o ayudante puede registrar una venta desde una parada de la ruta activa sin crear un pedido previo.
- Cada venta queda asociada a ruta, camión, cliente, dirección, usuario que la registró y fecha.
- Se pueden registrar varios productos, cantidades y precios unitarios. El precio se revisa antes de guardar; no se inventan tarifas ni tramos mayoristas.
- Se puede pegar un mensaje de texto para precargar cliente, dirección, productos, cantidades, precios, préstamo/devolución de bidones y pago. El usuario debe revisar y corregir la interpretación antes de guardar.
- Las ventas descuentan existencias del camión y generan un cargo al cliente.
- Los bidones prestados y devueltos se registran como movimientos de envases y actualizan los préstamos pendientes del cliente; no se suman como productos vendidos.
- Los únicos métodos de pago son efectivo y transferencia.
- El efectivo se registra como cobro confirmado en la caja del camión.
- La transferencia queda pendiente de confirmación administrativa. No entra a caja ni se considera cobro aplicado hasta confirmarse.
- El saldo no pagado queda como crédito. Las transferencias pendientes se muestran por separado y no se confunden con crédito vencido.
- Administración dispone de un historial filtrable por ruta, con cliente, dirección, camión, conductor, ayudante, productos, total, bidones prestados/devueltos, pagos confirmados, transferencias pendientes y crédito.
- La confirmación de transferencias registra usuario y fecha, aplica el pago al cargo correcto y crea el movimiento de caja correspondiente.
- No se permite confirmar dos veces una misma transferencia; las acciones quedan auditadas.
