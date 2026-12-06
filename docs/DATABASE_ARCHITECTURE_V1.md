# Agua Lite — Diseño maestro de base de datos v1

**Estado:** diseño técnico, no aplicado a producción.  
**Repositorio:** `maivavenezuela/agua-lite-app`  
**Moneda operativa:** CLP (pesos chilenos).  
**Zona horaria operativa:** `America/Santiago`.

## 1. Decisiones de arquitectura

1. PostgreSQL/Supabase será la fuente de verdad.
2. Los movimientos importantes serán registros históricos; no se dependerá de editar manualmente un saldo.
3. Inventario de productos y control de envases retornables serán libros separados.
4. Un pedido, una entrega, un pago, un gasto y un cierre serán entidades diferentes.
5. Los pagos pueden ser parciales y aplicarse a pedidos anteriores; nunca se asumirá que todo pago corresponde al pedido del día.
6. Todos los importes se guardarán como `numeric(14,0)` en CLP, sin decimales. Se conservará el precio unitario aplicado en cada línea del pedido para que los cambios futuros de tarifas no alteren el historial.
7. Las operaciones críticas se ejecutarán en transacciones SQL/RPC, con validación de permisos, stock y concurrencia.
8. Los registros financieros y de inventario no se borrarán físicamente para corregir errores: se registrarán anulaciones o movimientos compensatorios con motivo y responsable.
9. Las fechas se guardarán como `timestamptz` y la interfaz/reportes se mostrarán en `America/Santiago`.
10. La primera versión no tendrá un módulo de producción. El modelo deja el camino abierto para incorporarlo más adelante.

## 2. Mapa de módulos y tablas

### A. Empresa, usuarios y permisos

| Tabla | Propósito y campos principales |
|---|---|
| `empresa_config` | Configuración de Agua Lite: nombre, moneda, zona horaria, datos de contacto. |
| `perfiles` | Perfil vinculado a `auth.users`: nombre, teléfono, activo, fecha de alta. |
| `roles` | Catálogo: administrador, despacho, conductor, ayudante, supervisor_planta, finanzas. |
| `perfiles_roles` | Relación N:M entre usuarios y roles; permite que Alejandro y Víctor sean propietarios y conductores, y que César tenga despacho/registro. |
| `zonas` | Comunas y sectores de cobertura, activos y notas. |

Los permisos serán por acción y ámbito. Un conductor solo podrá operar los pedidos y el camión que tenga asignados; un ayudante tendrá acceso limitado a la ruta; administración podrá consultar el negocio; el supervisor de planta será un rol futuro.

### B. Clientes y direcciones

| Tabla | Propósito y campos principales |
|---|---|
| `clientes` | Nombre/razón social, teléfono, tipo (hogar/minimarket), zona, activo, notas y datos de contacto. |
| `direcciones_cliente` | Una o más direcciones por cliente: dirección, comuna, referencia, coordenadas, principal y activa. |
| `tipos_cliente` | Tipos comerciales y reglas de tarifa: hogar, minimarket u otros configurables. |
| `clientes_envases` | Registro de envases prestados o alquilados a cada cliente: tipo, cantidad, fecha, modalidad, vencimiento y estado. |

El saldo de un cliente no se editará directamente como dato maestro: se obtendrá de los cargos y abonos de su cuenta corriente.

### C. Productos, tarifas y precios

| Tabla | Propósito y campos principales |
|---|---|
| `categorias_productos` | Agua, hielo, envases nuevos y otros. |
| `productos` | SKU/código, nombre, categoría, unidad, activo, controla_stock y si requiere envase retornable. |
| `tarifas` | Nombre de tarifa, tipo de cliente, vigencia, prioridad y estado. |
| `tarifa_detalles` | Producto, cantidad mínima/máxima, precio unitario y vigencia. |

El motor de precios seleccionará la tarifa activa por cliente y producto y el tramo de cantidad correspondiente. El administrador podrá cambiar tarifas sin modificar pedidos históricos. Los tramos todavía no confirmados quedarán configurables; no se inventarán límites de cantidad.

### D. Camiones y personal de ruta

| Tabla | Propósito y campos principales |
|---|---|
| `camiones` | Identificador, patente/nombre, activo, estado operativo y observaciones. |
| `camion_conductores` | Asignaciones históricas de conductor y ayudantes, con fechas de inicio/fin. |
| `camion_capacidades` | Capacidad por tipo de producto o grupo, con unidades y límites configurables. |
| `rutas` | Jornada/ruta por fecha y camión, responsable y estado. |
| `ruta_pedidos` | Pedidos incluidos en cada ruta y orden de atención. |

Se crearán inicialmente tres camiones; dos se marcarán operativos y el tercero podrá quedar fuera de servicio sin perder su historial. Las capacidades conocidas se guardarán como valores configurables y aproximados hasta validarlas físicamente.

### E. Pedidos, despacho y entregas

| Tabla | Propósito y campos principales |
|---|---|
| `pedidos` | Cliente, dirección de entrega, fecha solicitada, canal, estado, notas, creado_por y totales. |
| `pedido_items` | Producto, cantidad, precio unitario congelado, descuento autorizado y subtotal. |
| `pedido_historial` | Cambios de estado, fecha, usuario y motivo. |
| `pedido_asignaciones` | Asignaciones/reasignaciones de pedido a camión y responsable, con historial. |
| `entregas` | Visita/resultado de entrega: hora, estado completa/parcial/no realizada, responsable y notas. |
| `entrega_items` | Cantidad solicitada, entregada y no entregada por producto. |
| `entrega_envases` | Resumen de llenos entregados, vacíos recogidos y dañados en la visita. |

Un pedido puede tener más de una visita si se permite una entrega parcial. La entrega no se considerará confirmada hasta que una transacción valide cantidades, inventario del camión y permisos.

### F. Inventario de productos y movimientos

| Tabla | Propósito y campos principales |
|---|---|
| `ubicaciones_inventario` | Planta/bodega y cada camión como ubicaciones independientes. |
| `movimientos_stock` | Libro de entradas/salidas/traslados de productos vendibles: producto, ubicación origen/destino, cantidad, motivo, referencia y usuario. |
| `conteos_stock` | Conteos físicos periódicos y observaciones. |
| `ajustes_stock` | Ajustes aprobados que generan movimientos compensatorios y guardan motivo/aprobador. |

Este libro controlará existencias de hielo, agua desechable y otros productos terminados comprados a proveedores. Las cargas a camión serán traslados de inventario, no gastos ni ventas.

### G. Control independiente de botellones retornables

| Tabla | Propósito y campos principales |
|---|---|
| `tipos_envase` | Tipo/capacidad de envase: por ejemplo 20 L y 10 L. |
| `movimientos_envases` | Libro de movimientos: estado origen/destino (lleno, vacío, dañado, prestado), ubicación origen/destino, cliente, camión, cantidad, fecha, motivo y referencia. |
| `conteos_envases` | Conteos físicos de llenos/vacíos/dañados por ubicación. |
| `prestamos_envases` | Entregas de envases a clientes en préstamo o alquiler, fecha esperada de devolución, cantidad y estado. |

Reglas esenciales:
- Los llenos disponibles en planta y los llenos en camiones se calculan por ubicación.
- Los vacíos recogidos de clientes se contabilizan en una categoría separada y solo pasan a inventario de planta cuando se registra su recepción.
- Los dañados se mantienen identificados; no se cuentan como disponibles.
- Los envases prestados/alquilados a clientes no se cuentan como stock disponible.
- Los botellones sucios que llegan para producción no se mezclarán con el retorno comercial. Su proceso se incorporará en una fase futura.
- La carga, entrega, devolución y cierre generarán movimientos trazables y no actualizarán contadores aislados sin historial.

### H. Cobros, fiados y cuenta corriente de clientes

| Tabla | Propósito y campos principales |
|---|---|
| `cuentas_clientes` | Cuenta corriente asociada a cada cliente. |
| `cargos_clientes` | Cargos originados por pedidos entregados y otros conceptos autorizados. |
| `pagos_clientes` | Recibos de dinero: monto, fecha, método (efectivo/transferencia), responsable, camión opcional y referencia bancaria. |
| `aplicaciones_pagos` | Distribuye un pago entre uno o varios cargos/pedidos, incluyendo deuda anterior. |
| `movimientos_caja` | Libro de entradas/salidas de dinero por caja, método, camión, referencia y responsable. |

El saldo pendiente será la suma de cargos menos pagos aplicados. Se permitirá abonar deuda antigua sin crear un pedido nuevo. Un pago podrá cubrir varios pedidos y un pedido podrá recibir varios pagos. Se evitará registrar el mismo cobro dos veces mediante identificadores idempotentes.

### I. Gastos, proveedores y compras

| Tabla | Propósito y campos principales |
|---|---|
| `categorias_gastos` | Arriendo, crédito camiones, combustible, mantenimiento, personal, servicios de planta, materiales, alimentación y otros. |
| `gastos` | Monto, fecha, categoría, descripción, responsable, camión opcional, ubicación/área, método de pago y comprobante. |
| `proveedores` | Datos y condiciones de proveedores. |
| `compras` | Compra, proveedor, fecha, condición contado/crédito, vencimiento y total. |
| `compra_items` | Productos, cantidades, costos unitarios y subtotales. |
| `pagos_proveedores` | Pagos realizados a proveedores. |
| `aplicaciones_pagos_proveedor` | Aplicación de pagos a una o varias compras. |

Los gastos generales de planta se distinguirán de los gastos atribuibles a un camión. Las compras de productos aumentarán inventario; no se duplicarán como gasto si ya se reconocen como costo de inventario. El costo de ventas y la rentabilidad se calcularán con una política contable definida antes de habilitar reportes de utilidad.

### J. Créditos de camiones, arriendo y obligaciones

| Tabla | Propósito y campos principales |
|---|---|
| `obligaciones` | Financiamiento de camión, arriendo u otra obligación recurrente: acreedor, monto original, fecha, periodicidad y saldo. |
| `obligacion_cuotas` | Calendario de cuotas, vencimiento, monto y estado. |
| `pagos_obligaciones` | Pagos realizados y método de pago, con comprobante. |

El crédito de un camión tendrá saldo y calendario propios. El pago de capital se mostrará separado de los gastos operativos; intereses/comisiones podrán clasificarse como gasto financiero cuando se conozca su desglose. No se sumará dos veces una cuota como gasto y como salida de caja.

### K. Cierres y conciliaciones

| Tabla | Propósito y campos principales |
|---|---|
| `cierres_camion` | Cierre diario por camión: fecha, responsable, ingresos por método, gastos, efectivo esperado/entregado, diferencias y estado. |
| `cierres_envases` | Conciliación de llenos cargados, entregados, sobrantes, dañados y vacíos recogidos/devueltos. |
| `cierres_generales` | Consolidación diaria de camiones y gastos/ingresos generales. |
| `cierre_aprobaciones` | Quién preparó, revisó y aprobó el cierre, fecha y observaciones. |

Los cierres serán snapshots de los movimientos del período y quedarán bloqueados al aprobarse. Toda corrección posterior se hará mediante ajuste autorizado y quedará auditada.

### L. Auditoría y archivos

| Tabla | Propósito y campos principales |
|---|---|
| `auditoria_eventos` | Usuario, acción, tabla/registro, fecha, motivo y metadatos antes/después cuando corresponda. |
| `archivos_adjuntos` | Comprobantes de gastos, pagos, compras y documentos; guarda ruta privada de Storage y relación con el registro. |
| `notificaciones` | Alertas internas de pedidos, entregas, deudas, diferencias y vencimientos. |

## 3. Relaciones principales

- Un cliente tiene muchas direcciones, pedidos, cargos, pagos y préstamos de envases.
- Un pedido tiene muchas líneas, historial, asignaciones y entregas.
- Una entrega tiene líneas de productos y movimientos de envases.
- Un camión participa en muchas rutas, cargas, entregas, gastos y cierres.
- Una ubicación de inventario tiene movimientos de stock y movimientos de envases.
- Un pago de cliente puede aplicarse a varios cargos; un cargo puede recibir varios pagos.
- Un proveedor tiene muchas compras y pagos; cada pago puede aplicarse a varias compras.
- Una obligación tiene cuotas y pagos.
- Cada operación crítica referencia al usuario que la registró y conserva su historial.

## 4. Reglas transaccionales que deben implementarse en PostgreSQL

1. **Cargar camión:** bloquear las filas de inventario necesarias; validar stock y capacidad; crear traslado desde planta al camión y registrar responsable.
2. **Registrar entrega:** validar asignación y cantidades; descontar stock del camión; mover envases llenos a entregados y vacíos a recogidos; crear cargo del cliente y pagos; registrar movimientos de caja; actualizar estado del pedido, todo en una sola transacción.
3. **Recibir devolución en planta:** mover vacíos del camión a la planta; conciliar sobrantes y dañados; no contar vacíos recogidos como recibidos hasta completar esta operación.
4. **Registrar pago antiguo:** crear recibo y aplicaciones a cargos existentes, sin necesidad de pedido nuevo.
5. **Registrar gasto:** crear gasto y salida de caja con una referencia única, sin duplicación.
6. **Cerrar camión:** calcular caja y envases desde los movimientos del período; guardar snapshot; exigir motivo y autorización para diferencias.
7. **Anular:** nunca borrar el movimiento original; generar reverso compensatorio enlazado al original.

## 5. Seguridad y Supabase RLS

- RLS habilitado en todas las tablas expuestas.
- Autorización basada en roles guardados en tablas internas, nunca en metadatos editables por el usuario.
- Conductores: solo lectura y operaciones de ruta/camión asignado.
- Ayudantes: solo datos mínimos de ruta y entrega.
- Despacho: clientes, pedidos, asignaciones y consultas operativas; sin permisos para alterar pagos confirmados ni cierres aprobados.
- Administración/finanzas: permisos de consulta y gestión financiera según responsabilidad.
- Supervisor de planta (futuro): cargas, recepción de devoluciones y revisión de cierres físicos, sin acceso automático a información financiera sensible.
- Las funciones RPC críticas tendrán validación explícita de `auth.uid()`, permisos, cantidades, estado y bloqueo de filas. Se limitará el uso de `SECURITY DEFINER` y se fijará `search_path`.
- Las vistas que expongan información usarán `security_invoker = true` cuando corresponda.
- Claves secretas nunca se expondrán en el navegador.

## 6. Índices, integridad y calidad

- Índices por fecha/estado de pedidos, cliente, camión, ubicación, producto, proveedor y vencimiento.
- Restricciones para cantidades positivas, montos no negativos, rangos de tarifa válidos y unicidad de referencias externas.
- Claves foráneas con reglas de borrado restrictivas para información financiera e histórica.
- Identificador idempotente en operaciones que puedan reintentarse por mala conexión.
- No guardar totales derivados como fuente de verdad si pueden calcularse desde líneas y movimientos; cuando se cacheen, mantenerlos mediante transacciones y reconciliaciones.
- Pruebas de concurrencia para dos usuarios intentando cargar o entregar el mismo stock.

## 7. Qué entra en la primera migración funcional

**Primera versión:** perfiles/roles, zonas, clientes/direcciones, productos/tarifas, camiones/asignaciones, pedidos/líneas/historial, rutas, ubicaciones, cargas, movimientos de stock, tipos y movimientos de envases, entregas, cargos/pagos/aplicaciones, caja, gastos, cierres y auditoría.

**Preparado para etapa posterior:** proveedores/compras/cuentas por pagar, obligaciones/cuotas, nómina, producción, lotes, WhatsApp e IA. Las tablas de producción no se crean todavía para no añadir complejidad a la primera versión.

## 8. Estado actual detectado en Supabase (solo lectura)

El proyecto conectado ya contiene estas tablas iniciales: `perfiles`, `clientes`, `productos`, `inventario_bodega`, `camiones`, `pedidos`, `movimientos_caja` y `cargas_camion`. También hay tres productos de ejemplo y una fila de inventario en cero. Hay tres migraciones registradas.

La estructura inicial tiene limitaciones que deben corregirse mediante migraciones incrementales: roles limitados a admin/repartidor, productos con un solo precio, pedidos con líneas JSON en vez de líneas relacionales, saldo/contador de envases guardados directamente en cliente, inventario agregado en una fila, y falta de tablas separadas para entregas, pagos aplicados, préstamos, devoluciones, compras, obligaciones y cierres.

**No borrar ni reiniciar las tablas existentes.** Antes de aplicar cambios, preparar migraciones incrementales, adaptar el código existente y probar en un entorno separado. La base actual tiene información de ejemplo que debe conservarse o migrarse conscientemente.

## 9. Secuencia de implementación

1. Aprobar este modelo lógico y cerrar los pocos datos comerciales pendientes (rangos de tarifas, reglas de alquiler/préstamo, forma de financiar camiones).
2. Preparar migraciones incrementales compatibles con las tres migraciones ya aplicadas.
3. Crear tablas, restricciones, índices, vistas y RLS.
4. Crear funciones transaccionales para carga, entrega, cobros, devolución y cierres.
5. Generar tipos TypeScript desde Supabase.
6. Adaptar la aplicación Next.js y probar el flujo completo con datos ficticios.
7. Ejecutar revisión de seguridad, pruebas de concurrencia y reconciliación antes de usar datos reales.


---

# 11. Estado de implementación en Supabase — 6 de diciembre de 2026

La base de datos ya tiene aplicada la primera fundación operativa. Para evitar colisiones con el MVP anterior durante la transición, las nuevas tablas usan el prefijo físico `al_`; los nombres sin prefijo de las secciones anteriores representan el concepto funcional.

## Migraciones aplicadas

- `20261206090000_agua_lite_operational_foundation.sql`: tablas operativas, catálogos, productos, tarifas confirmadas, zonas, camiones y ubicaciones.
- `20261206100000_agua_lite_security_and_balances.sql`: catálogo de roles movido al esquema interno `private`, helper de autorización, vistas de saldos y consulta de precios.
- `20261206110000_agua_lite_policy_cleanup.sql`: políticas RLS no solapadas para la nueva estructura.
- `20261206120000_agua_lite_truck_loads_returns.sql`: registros y funciones transaccionales para cargas y recepción de devoluciones.

## Tablas nuevas

La estructura incluye clientes y direcciones, productos y tarifas, camiones y asignaciones, ubicaciones, movimientos de stock, movimientos de envases, préstamos/alquileres, pedidos y líneas, rutas, entregas, cargos, pagos y aplicaciones, caja, gastos, proveedores/compras, obligaciones/cuotas, cierres, auditoría y adjuntos. También se añadieron tablas específicas para cargas y devoluciones de camiones.

## Catálogos iniciales cargados

- 13 zonas de cobertura.
- 9 productos.
- 3 camiones: Camión Alejandro y Camión Víctor operativos; Camión 3 inactivo.
- 4 ubicaciones de inventario: planta y una por camión.
- 2 tipos de envase: 20 L y 10 L.
- 9 categorías de gastos.
- Tarifas confirmadas cargadas como reglas configurables. Los precios PMIN/PMAX que aún necesitan tramos exactos no se inventaron.

## Operaciones disponibles en base de datos

- `al_register_truck_load`: registra carga de productos y botellones llenos desde planta al camión, valida existencia y usa clave de idempotencia.
- `al_receive_truck_return`: registra retorno de productos y botellones llenos/vacíos/dañados desde camión a planta.
- Vistas `al_stock_balances`, `al_container_balances` y `al_customer_balances`.
- Función `al_get_price` para buscar la tarifa aplicable.

## Transición pendiente

Las tablas anteriores del MVP siguen temporalmente presentes para no romper la interfaz antigua. La aplicación Next.js todavía necesita migrarse a las tablas `al_` y a las nuevas funciones. No usar ambas estructuras simultáneamente para registrar operaciones reales.

La base actual no tiene usuarios de autenticación registrados todavía. Por tanto, falta crear el primer acceso administrativo y asignar los roles a Adriana, Alejandro, Víctor y César antes de habilitar el uso operativo.

## Seguridad pendiente de revisión

Las tablas públicas nuevas tienen RLS habilitado. El catálogo `private.al_roles` está fuera del esquema expuesto de API; el asesor de Supabase todavía marca RLS deshabilitado en esa tabla interna. Debe revisarse y cerrarse con una política interna adecuada antes de considerar completa la auditoría de seguridad. Los avisos sobre funciones SECURITY DEFINER corresponden a RPC transaccionales que deben conservar validación estricta de rol y autorización; también permanecen funciones SECURITY DEFINER antiguas del MVP que deben retirarse al terminar la migración de la aplicación.


## 12. Avance posterior de implementación

Se agregaron migraciones operativas adicionales:

- `al_create_order`: crea pedidos y líneas, fija el precio unitario aplicado y rechaza productos/cantidades sin tarifa.
- `al_record_expense`: registra gastos y, si están pagados, crea el movimiento de caja correspondiente.
- `al_record_customer_payment`: registra abonos a deudas anteriores y los aplica a cargos pendientes en orden cronológico.
- `al_register_delivery`: registra entregas parciales/completas, descuenta producto del camión, registra botellones llenos entregados y vacíos/dañados recogidos, crea cargos y aplica pagos de la entrega.
- `al_set_opening_inventory`: registra inventario inicial de productos y envases por separado, una sola vez por producto/tipo.
- `al_create_route`: planifica ruta, asigna conductor/ayudante y pedidos, y registra historial.
- Se corrigió la carga inicial de estados múltiples de envases y la duplicación de asignaciones activas de conductores.

La interfaz Next.js ahora está conectada al esquema nuevo y ya incluye login/registro, resumen, directorio y alta de clientes, creación de pedidos, flota, inventario inicial, carga/recepción de camiones y registro de gastos. Los montos se muestran en CLP.

**La rama de trabajo es `database-design-v1` y la PR #1 se mantiene en borrador.** La interfaz está en transición y no debe usarse todavía para operación real: faltan pruebas autenticadas de punta a punta, asignación de los usuarios reales, cierre diario completo y revisión final de seguridad.
