import { createClient } from "@/lib/supabase/client";

export type WhatsAppImportItem = {
  product_id: string;
  quantity: number;
  unit_price: number;
};

export type WhatsAppHistoricalOrder = {
  idempotency_key: string;
  route_key: string;
  route_date: string;
  route_id?: string | null;
  create_route?: boolean;
  occurred_at: string;
  customer_name: string;
  address: string;
  source: string;
  original_message: string;
  notes?: string | null;
  items: WhatsAppImportItem[];
  payment_amount?: number;
  payment_method?: "cash" | "bank_transfer" | null;
  payment_reference?: string | null;
  loaned_containers?: number;
  returned_containers?: number;
};

export type WhatsAppImportResult = {
  created: number;
  duplicates: number;
  results: Array<{
    idempotency_key: string;
    sale_id: string;
    route_id?: string;
    total?: number;
    duplicate: boolean;
    route_created?: boolean;
  }>;
  atomic: true;
  inventory_recorded: false;
  payments_recorded: true;
};

/**
 * Stable key for one original WhatsApp message.
 * Source/phone is intentionally excluded because Papa and "empresa de papá"
 * are the same sender for reconciliation purposes.
 */
export async function whatsappOrderIdempotencyKey(order: {
  route_date: string;
  original_time: string;
  original_message: string;
}): Promise<string> {
  const input = [
    order.route_date.trim(),
    order.original_time.trim(),
    order.original_message.replace(/\r\n?/g, "\n").trim(),
  ].join("|");
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `wa:${hex}`;
}

/**
 * The database function is the only writer. It enforces admin authorization,
 * route mapping, transaction atomicity, ledger writes and
 * idempotency. A failed batch rolls back in full.
 */
export async function importWhatsAppHistoricalOrders(input: {
  truckId: string;
  driverId: string;
  orders: WhatsAppHistoricalOrder[];
}): Promise<WhatsAppImportResult> {
  if (!input.truckId || !input.driverId) {
    throw new Error("Selecciona el camión y el conductor.");
  }
  if (input.orders.length < 1 || input.orders.length > 50) {
    throw new Error("La importación debe enviarse en lotes de 1 a 50 pedidos.");
  }
  const keys = input.orders.map((order) => order.idempotency_key);
  if (keys.some((key) => !key) || new Set(keys).size !== keys.length) {
    throw new Error("Hay claves de pedido vacías o repetidas en este lote.");
  }
  for (const order of input.orders) {
    if (
      !order.route_key ||
      !order.route_date ||
      !order.occurred_at ||
      !order.customer_name.trim() ||
      !order.address.trim() ||
      !Array.isArray(order.items) ||
      order.items.length === 0
    ) {
      throw new Error("Cada pedido debe tener ruta, fecha, hora, cliente, dirección y productos.");
    }
    if (new Set(order.items.map(i => i.product_id)).size !== order.items.length) {
      throw new Error("Producto repetido en el pedido de " + order.customer_name);
    }
    if (
      order.items.some(
        (item) =>
          !item.product_id ||
          !Number.isInteger(item.quantity) ||
          item.quantity <= 0 ||
          !Number.isFinite(item.unit_price) ||
          item.unit_price < 0,
      )
    ) {
      throw new Error("Hay productos, cantidades o precios inválidos.");
    }
  }

  const supabase = createClient();
  const { data, error } = await supabase.rpc("al_admin_import_whatsapp_route_sales", {
    p_truck_id: input.truckId,
    p_driver_id: input.driverId,
    p_orders: input.orders,
  });
  if (error) throw error;
  return data as WhatsAppImportResult;
}
