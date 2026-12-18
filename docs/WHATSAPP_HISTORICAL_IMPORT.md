# Importación histórica de pedidos de WhatsApp

## Estado y límites

La migración `20261218000000_secure_whatsapp_historical_route_import.sql` agrega la RPC administrativa `al_admin_import_whatsapp_route_sales`. **La migración ya está aplicada en Supabase de producción y la RPC está disponible.** La activación del importador en la aplicación depende de desplegar el frontend. No se han importado ventas ni se han creado rutas reales.

La RPC procesa lotes de 1 a 50 pedidos por transacción. Si un pedido falla por validación, ruta, producto, precio, stock o envases, se revierte el lote completo. Los reintentos con la misma clave son idempotentes: devuelven la venta ya creada y no vuelven a descontar stock ni caja.

## Ruta y vuelta

Cada pedido debe llevar una `route_key` estable que represente una vuelta, por ejemplo:

- `2026-12-14-vuelta-1`
- `2026-12-14-vuelta-2`

Si ya existe una ruta cerrada para CAM-01 y esa fecha, se envía su `route_id`. La RPC verifica camión, fecha, estado cerrado y conductor Alejandro.

Si falta la ruta, se envía `create_route: true` y no se envía `route_id`. La RPC crea una ruta histórica cerrada para CAM-01, con Alejandro y sin ayudante. La nota de la ruta deja constancia de que no se conocen las horas exactas de inicio/cierre y de que no se creó un cierre de caja. La tabla `al_whatsapp_import_routes` mantiene la relación única entre camión, fecha, vuelta y ruta para que un reintento no cree otra ruta.

No se debe inventar el número de vuelta: cada pedido debe quedar asignado a una vuelta revisada por administración.

## Datos obligatorios por pedido

```ts
{
  idempotency_key: "wa:<sha256>",
  route_key: "2026-12-14-vuelta-1",
  route_date: "2026-12-14",
  route_id: null,             // ruta existente; o null si se crea
  create_route: true,         // solo para una vuelta nueva confirmada
  occurred_at: "2026-12-14T09:35:00-04:00",
  customer_name: "Nombre del cliente",
  address: "Dirección exacta",
  source: "Papa",
  original_message: "Mensaje original completo",
  items: [
    { product_id: "<UUID real del catálogo>", quantity: 2, unit_price: 900 }
  ],
  payment_amount: 0,
  payment_method: null,       // cash | bank_transfer | null
  payment_reference: null,
  loaned_containers: 0,
  returned_containers: 0
}
```

La clave se calcula con fecha, hora y mensaje original; excluye el teléfono/fuente porque los dos números identificados como Papa representan al mismo remitente. Los mensajes exactamente repetidos generan la misma clave.

## Efectos contables

- Crea la venta, sus líneas y el cargo del cliente.
- Descuenta inventario del camión mediante movimientos `sale` con clave idempotente. Nunca crea ni repite cargas planta → camión.
- Efectivo explícito crea pago confirmado, asignación al cargo y entrada de caja.
- Transferencia explícita crea pago pendiente; no entra a caja hasta confirmación.
- Sin importe de pago explícito, no inventa un pago: la venta queda como saldo pendiente/crédito.
- Préstamos/devoluciones explícitos de envases usan el libro de movimientos y las cuentas de préstamos existentes.
- Conserva fuente y mensaje original en las notas de la venta y en auditoría.
- El mismo nombre de negocio en otra dirección se trata como cliente separado: la búsqueda exige coincidencia exacta de nombre y dirección.

## Uso desde Administración > Ventas de ruta

1. No convertir automáticamente mensajes ambiguos en productos, cantidades, precios, pagos o envases.
2. No asignar automáticamente una vuelta cuando el mensaje no permita determinarla.
3. No importar filas con posibles coincidencias sin revisión humana.
4. El stock del camión debe ser suficiente al momento de la transacción. Si no lo es, el lote se rechaza; no se fuerza saldo negativo.
5. El límite de 50 filas es por lote; el cliente debe enviar lotes consecutivos y conservar las mismas claves al reintentar.
6. Esta RPC solo admite rutas cerradas y rol `admin`; no modifica rutas activas ni permite al conductor importaciones históricas.

## Activación

Antes de aplicar la migración en producción se debe revisar y probar en una base de desarrollo con datos sintéticos, comprobar las políticas y los asesores de seguridad, ejecutar pruebas de reintento/rollback/stock/pagos/envases y verificar el build del frontend. La migración por sí sola no importa ningún pedido.
