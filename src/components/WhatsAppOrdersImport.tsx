"use client";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  importWhatsAppHistoricalOrders,
  whatsappOrderIdempotencyKey,
  type WhatsAppHistoricalOrder,
} from "@/lib/whatsapp-import";

type Sale = { id?: string; customer_name?: string; address?: string; route_date?: string };
type Product = { id: string; name: string; sku: string };
type Route = { id: string; route_date: string; status: string; driver_id: string | null };
type ItemDraft = { product_id: string; quantity: string; unit_price: string };
type ImportRow = {
  id: number; date: string; dateKey: string; time: string; source: string;
  classification: string; firstLine: string; message: string; review: string;
  customerName: string; address: string; routeKey: string; routeId: string;
  createRoute: boolean; items: ItemDraft[]; paymentAmount: string;
  paymentMethod: "" | "cash" | "bank_transfer"; paymentReference: string;
  loaned: string; returned: string; notes: string; approved: boolean;
};

const TRUCK_ID = "456dbbd5-be77-431d-9810-fc30d4f8de8e";
const DRIVER_ID = "a9aa7f72-5a92-4f30-9b19-f757caf51d53";
const supabase = createClient();

function parseCsv(input: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"') { if (quoted && input[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (ch === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell); cell = ""; if (row.some(v => v.trim())) rows.push(row); row = [];
    } else cell += ch;
  }
  row.push(cell); if (row.some(v => v.trim())) rows.push(row); return rows;
}
function norm(v: string) {
  return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
function dateKey(v: string) {
  const m = v.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (m) return (m[3].length === 2 ? Number("20" + m[3]) : Number(m[3])) + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
  const iso = v.trim().match(/^(\d{4}-\d{2}-\d{2})/); return iso ? iso[1] : "";
}
const ignored = new Set(["minim", "minimarket", "mayorista", "cliente", "domicilio", "local", "tienda", "paisas"]);
function findCandidates(row: ImportRow, sales: Sale[]) {
  const text = norm(row.message + " " + row.firstLine);
  const header = norm(row.message.split(/\r?\n/).slice(0, 2).join(" "));
  if (!row.dateKey) return [];
  return sales.filter(s => {
    if (s.route_date !== row.dateKey) return false;
    const customer = norm(s.customer_name || ""); const address = norm(s.address || "");
    const exactCustomer = customer.length >= 5 && !ignored.has(customer) && text.includes(customer);
    const addressTokens = address.split(" ").filter(t => t.length >= 4 && !/^\d+$/.test(t));
    const sharedAddress = addressTokens.some(token => header.split(" ").includes(token));
    const saleNumbers = address.split(" ").filter(t => /^\d+[a-z]?$/.test(t));
    const headerNumbers = header.split(" ").filter(t => /^\d+[a-z]?$/.test(t));
    const numberMatch = saleNumbers.length === 0 || headerNumbers.length === 0 || saleNumbers.some(n => headerNumbers.includes(n));
    return exactCustomer || (sharedAddress && numberMatch);
  });
}
function blankItem(): ItemDraft { return { product_id: "", quantity: "1", unit_price: "" }; }
function extractCustomerAndAddress(message: string) {
  const lines = message.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    .filter(line => !/^\[Apoyo de detección/i.test(line));
  return { customerName: lines[0] || "", address: lines[1] || "" };
}
function detectPayment(message: string, total: number) {
  const text = norm(message);
  const lines = message.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    .filter(line => !/^\[Apoyo de detección/i.test(line));
  const amounts = lines.filter(line => /^\$?\s*\d{3,9}(?:[.,]\d{1,2})?\s*$/.test(line))
    .map(line => Number(line.replace(/[^\d]/g, "")));
  const credit = /\bcredito\b|\ba credito\b/.test(text);
  const transfer = /\btransferencia\b|\btransfer\b|\btransfiere\b|\btranfiere\b|\btransfirio\b/.test(text);
  if (credit) return { paymentAmount: "0", paymentMethod: "" as const, notes: "Venta a crédito; queda pendiente de cobro." };
  const received = amounts.length ? amounts[amounts.length - 1] : total;
  return {
    paymentAmount: String(Math.min(received, total)),
    paymentMethod: transfer ? "bank_transfer" as const : "cash" as const,
    notes: transfer ? "Transferencia indicada en el mensaje; pendiente de confirmación." : "",
  };
}
const ICE_ALIASES: Record<string, string[]> = {
  "HI-GOU-01": ["hielo gourmet", "hielo premium", "gourmet 1 kg", "gourmet 1kg"],
  "HI-TRA-01": ["hielo tradicional 1 kg", "hielo tradicional 1kg", "hielo tradicional"],
  "HI-TRA-02": ["hielo tradicional 2 kg", "hielo tradicional 2kg"],
};
function detectProducts(message: string, products: Product[]): ItemDraft[] {
  const catalog = new Map(products.map(product => [product.sku.toUpperCase(), product]));
  const totals = new Map<string, number>();
  const prices = new Map<string, string | null>();
  const add = (sku: string, quantity: number, price?: string) => {
    if (!catalog.has(sku) || !Number.isInteger(quantity) || quantity <= 0) return;
    totals.set(sku, (totals.get(sku) || 0) + quantity);
    if (price) {
      if (!prices.has(sku)) prices.set(sku, price);
      else if (prices.get(sku) !== price) prices.set(sku, null);
    }
  };
  const lines = message.split(/\r?\n/).map(norm).filter(Boolean)
    .filter(line => !line.startsWith("apoyo de deteccion derivado"));
  for (const line of lines) {
    // Formato real: "2 Lts20 900", "2 Lts20x900", "5 Lts 20 x1100".
    const reversed = line.match(/^(\d{1,3})\s*(?:de\s*)?(?:lts?\s*)?(20|10|5)\s*(?:lts?|l|litros?)?\s*(?:x\s*)?(\d{3,7})?$/);
    if (reversed) {
      const size = reversed[2];
      add(size === "20" ? "AG-REC-20" : size === "10" ? "AG-DES-10" : "AG-DES-05", Number(reversed[1]), reversed[3]);
      continue;
    }
    const compact = line.match(/^(\d{1,3})x(20|10|5)\s*(?:lts?|l|litros?)$/);
    if (compact) {
      const size = compact[2];
      add(size === "20" ? "AG-REC-20" : size === "10" ? "AG-DES-10" : "AG-DES-05", Number(compact[1]));
      continue;
    }
    const standard = line.match(/^(\d{1,3})\s*(?:de\s*)?(20|10|5)\s*(?:lts?|l|litros?)$/);
    if (standard) {
      const size = standard[2];
      add(size === "20" ? "AG-REC-20" : size === "10" ? "AG-DES-10" : "AG-DES-05", Number(standard[1]));
      continue;
    }
    const iceMatches = Object.entries(ICE_ALIASES)
      .flatMap(([sku, aliases]) => aliases.map(alias => ({ sku, alias })))
      .filter(entry => catalog.has(entry.sku))
      .sort((a, b) => b.alias.length - a.alias.length);
    const occupied: Array<[number, number]> = [];
    for (const entry of iceMatches) {
      let from = 0;
      while (true) {
        const index = line.indexOf(entry.alias, from);
        if (index < 0) break;
        from = index + entry.alias.length;
        if (occupied.some(([start, end]) => index < end && index + entry.alias.length > start)) continue;
        const before = line.slice(Math.max(0, index - 24), index);
        const after = line.slice(index + entry.alias.length);
        const qtyBefore = before.match(/(\d{1,3})\s*$/);
        const qtyAfter = after.match(/^\s*x?\s*(\d{1,3})\b/);
        add(entry.sku, Number(qtyBefore?.[1] || qtyAfter?.[1] || 1));
        occupied.push([index, index + entry.alias.length]);
      }
    }
  }
  return Array.from(totals, ([sku, quantity]) => ({
    product_id: catalog.get(sku)!.id,
    quantity: String(quantity),
    unit_price: prices.get(sku) || "",
  }));
}
function patchRow(rows: ImportRow[], id: number, patch: Partial<ImportRow>) {
  return rows.map(row => row.id === id ? { ...row, ...patch } : row);
}

export default function WhatsAppOrdersImport({ sales = [], products = [] }: { sales?: Sale[]; products?: Product[] }) {
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [routes, setRoutes] = useState<Route[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [result, setResult] = useState<{ created: number; duplicates: number } | null>(null);

  useEffect(() => {
    supabase.from("al_routes").select("id,route_date,status,driver_id")
      .eq("truck_id", TRUCK_ID).eq("status", "closed").eq("driver_id", DRIVER_ID)
      .order("route_date", { ascending: true })
      .then(({ data, error: routeError }) => {
        if (!routeError) setRoutes((data || []) as Route[]);
      });
  }, []);

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]; if (!file) return;
    setError(""); setNotice(""); setResult(null);
    try {
      const parsed = parseCsv((await file.text()).replace(/^\uFEFF/, ""));
      if (parsed.length < 2) throw new Error("El archivo no contiene filas para revisar.");
      const h = parsed[0].map(norm);
      const ix = (names: string[]) => h.findIndex(v => names.some(n => v.includes(n)));
      const d = ix(["fecha original", "fecha"]), t = ix(["hora original", "hora"]);
      const s = ix(["fuente", "origen"]), c = ix(["clasificacion", "tipo"]);
      const f = ix(["primera linea", "cliente"]), m = ix(["mensaje original", "mensaje"]);
      const r = ix(["puntos por revisar", "revision"]);
      if ([d, s, c, m].some(v => v < 0)) throw new Error("No reconozco las columnas. Usa el CSV exportado desde la hoja Mensajes de la conciliación.");
      const data = parsed.slice(1).map((a, i) => {
        const date = a[d] || ""; const key = dateKey(date); const message = a[m] || "";
        const firstLine = f >= 0 ? a[f] || "" : "";
        const matchingRoutes = routes.filter(route => route.route_date === key);
        const identity = extractCustomerAndAddress(message);
        const detectedItems = detectProducts(message, products);
        const detectedTotal = detectedItems.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price || 0), 0);
        const payment = detectPayment(message, detectedTotal);
        return {
          id: i, date, dateKey: key, time: t >= 0 ? a[t] || "" : "",
          source: s >= 0 ? a[s] || "" : "", classification: a[c] || "",
          firstLine, message, review: r >= 0 ? a[r] || "" : "",
          customerName: identity.customerName || firstLine.trim(), address: identity.address,
          routeKey: key ? key + "-respaldo-historico" : "",
          routeId: matchingRoutes.length === 1 ? matchingRoutes[0].id : "",
          createRoute: matchingRoutes.length !== 1,
          items: detectedItems.length ? detectedItems : [blankItem()],
          paymentAmount: payment.paymentAmount, paymentMethod: payment.paymentMethod,
          paymentReference: "", loaned: "0", returned: "0", notes: payment.notes, approved: false,
        } satisfies ImportRow;
      }).filter(v => v.message.trim() && norm(v.classification).includes("posible pedido"));
      if (!data.length) throw new Error("No encontré filas clasificadas como posibles pedidos.");
      setRows(data); setFileName(file.name);
      const detected = data.filter(row => row.items.some(item => item.product_id)).length;
      setNotice(`CSV cargado: ${detected} ventas tienen productos, cantidades y precios detectados. Cliente = primera línea; dirección = segunda línea. Si no indica pago, se toma efectivo; transferencia queda pendiente de confirmar y crédito queda por cobrar.`);
    } catch (e) {
      setRows([]); setFileName(""); setError(e instanceof Error ? e.message : "No se pudo leer el archivo.");
    } finally { event.target.value = ""; }
  }

  const candidateMap = useMemo(() => new Map(rows.map(row => [row.id, findCandidates(row, sales)])), [rows, sales]);
  const dateGroups = useMemo(() => {
    const grouped = new Map<string, ImportRow[]>();
    for (const row of rows) {
      const key = row.dateKey || "sin-fecha";
      grouped.set(key, [...(grouped.get(key) || []), row]);
    }
    return Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [rows]);
  const duplicateKeys = useMemo(() => {
    const counts = new Map<string, number>();
    rows.forEach(row => { const key = [row.dateKey, row.time.trim(), norm(row.message)].join("|"); counts.set(key, (counts.get(key) || 0) + 1); });
    return new Set(Array.from(counts).filter(([, count]) => count > 1).map(([key]) => key));
  }, [rows]);
  const approvedCount = rows.filter(r => r.approved).length;
  const validRows = rows.filter(row => {
    const key = [row.dateKey, row.time.trim(), norm(row.message)].join("|");
    const time = row.time.trim();
    return row.approved && !duplicateKeys.has(key) && /^\d{4}-\d{2}-\d{2}$/.test(row.dateKey)
      && /^\d{1,2}:\d{2}(:\d{2})?$/.test(time) && row.customerName.trim() && row.address.trim()
      && row.routeKey.trim() && (row.routeId || row.createRoute)
      && row.items.length > 0 && row.items.every(item => item.product_id && Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0 && item.unit_price.trim() !== "" && Number.isInteger(Number(item.unit_price)) && Number(item.unit_price) >= 0)
      && row.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price), 0) > 0
      && (Number(row.paymentAmount || 0) === 0 || (Number(row.paymentAmount) > 0 && !!row.paymentMethod && Number(row.paymentAmount) <= row.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price), 0)))
      && Number(row.loaned) >= 0 && Number(row.returned) >= 0;
  });
  const invalidApproved = approvedCount - validRows.length;

  function update(id: number, patch: Partial<ImportRow>) { setRows(current => patchRow(current, id, patch)); }
  function prepareDate(date: string) {
    const group = rows.filter(row => row.dateKey === date);
    const eligible = new Set(group.filter(row => {
      const key = [row.dateKey, row.time.trim(), norm(row.message)].join("|");
      return row.items.some(item => item.product_id) && !duplicateKeys.has(key);
    }).map(row => row.id));
    setRows(current => current.map(row => eligible.has(row.id) ? { ...row, approved: true } : row));
    const skipped = group.length - eligible.size;
    setNotice(`Día preparado: ${eligible.size} ventas detectadas incluidas en el lote.${skipped ? ` ${skipped} requieren identificar producto o resolver duplicado.` : ""} Completa únicamente los datos faltantes antes de registrar.`);
  }
  function prepareAllDates() {
    const eligible = new Set(rows.filter(row => {
      const key = [row.dateKey, row.time.trim(), norm(row.message)].join("|");
      return row.dateKey && row.items.some(item => item.product_id) && !duplicateKeys.has(key);
    }).map(row => row.id));
    setRows(current => current.map(row => eligible.has(row.id) ? { ...row, approved: true } : row));
    setNotice(`Lote preparado: ${eligible.size} ventas detectadas en ${dateGroups.length} fechas. Las filas incompletas seguirán bloqueadas hasta completar dirección y precios reales.`);
  }
  function updateItem(id: number, index: number, patch: Partial<ItemDraft>) {
    setRows(current => current.map(row => row.id === id ? { ...row, items: row.items.map((item, i) => i === index ? { ...item, ...patch } : item) } : row));
  }
  async function runImport() {
    if (!validRows.length || busy) return;
    const warning = `Vas a registrar ${validRows.length} ventas históricas en producción para CAM-01 / Alejandro. Esto descontará stock del camión y registrará cargos/pagos indicados. Los lotes se procesan de 50 en 50. ¿Confirmas?`;
    if (!window.confirm(warning)) return;
    setBusy(true); setError(""); setNotice(""); setProgress("Preparando importación…");
    let created = 0; let duplicates = 0;
    try {
      for (let offset = 0; offset < validRows.length; offset += 50) {
        const batch = validRows.slice(offset, offset + 50);
        setProgress(`Importando lote ${Math.floor(offset / 50) + 1} de ${Math.ceil(validRows.length / 50)}…`);
        const orders: WhatsAppHistoricalOrder[] = [];
        for (const row of batch) {
          const time = row.time.length === 5 ? row.time + ":00" : row.time;
          const idempotency_key = await whatsappOrderIdempotencyKey({ route_date: row.dateKey, original_time: row.time, original_message: row.message });
          orders.push({
            idempotency_key, route_key: row.routeKey.trim(), route_date: row.dateKey,
            route_id: row.routeId || null, create_route: row.createRoute,
            occurred_at: `${row.dateKey}T${time}-04:00`,
            customer_name: row.customerName.trim(), address: row.address.trim(),
            source: row.source, original_message: row.message, notes: row.notes.trim() || null,
            items: row.items.map(item => ({ product_id: item.product_id, quantity: Number(item.quantity), unit_price: Number(item.unit_price) })),
            payment_amount: Number(row.paymentAmount || 0), payment_method: row.paymentMethod || null,
            payment_reference: row.paymentReference.trim() || null,
            loaned_containers: Number(row.loaned || 0), returned_containers: Number(row.returned || 0),
          });
        }
        const response = await importWhatsAppHistoricalOrders({ truckId: TRUCK_ID, driverId: DRIVER_ID, orders });
        created += response.created; duplicates += response.duplicates;
      }
      setResult({ created, duplicates }); setProgress("");
      setNotice(`Importación completada: ${created} ventas nuevas y ${duplicates} pedidos ya importados (sin duplicar inventario).`);
      setRows(current => current.map(row => validRows.some(v => v.id === row.id) ? { ...row, approved: false } : row));
    } catch (e) {
      setError(`La importación se detuvo. ${created} ventas se habían confirmado en lotes anteriores; puedes volver a ejecutar con las mismas filas porque las claves idempotentes evitan duplicarlas. Detalle: ${e instanceof Error ? e.message : "Error desconocido"}`);
      setProgress("");
    } finally { setBusy(false); }
  }

  return <section className="panel" style={{ marginBottom: 18 }}>
    <div className="panel-heading"><div><h3>Importar ventas históricas de WhatsApp</h3><p>Organiza las ventas por fecha y prepara cada día en bloque para CAM-01 / Alejandro. Solo se registran al confirmar la importación.</p></div>
      {rows.length > 0 && <button type="button" className="secondary-button" disabled={busy} onClick={() => { setRows([]); setFileName(""); setResult(null); }}>Limpiar</button>}
    </div>
    <div className="form-stack">
      <label>Subir CSV de la hoja “Mensajes”<input type="file" accept=".csv,text/csv" onChange={loadFile} disabled={busy} /></label>
      {fileName && <p className="tiny-note">Archivo: {fileName} · {rows.length} posibles ventas leídas</p>}
      {error && <div className="alert error">{error}</div>}
      {notice && <div className="alert">{notice}</div>}
      {progress && <div className="alert">{progress}</div>}
      {result && <div className="alert success">Nuevas: {result.created} · Ya existentes: {result.duplicates}</div>}
    </div>
    {rows.length > 0 && <>
      <div className="kpi-grid" style={{ marginTop: 16 }}>
        <article className="kpi"><span>Ventas posibles</span><strong>{rows.length}</strong></article>
        <article className="kpi"><span>Días organizados</span><strong>{dateGroups.length}</strong></article>
        <article className="kpi"><span>Listos para importar</span><strong>{validRows.length}</strong></article>
        <article className="kpi"><span>Requieren corrección</span><strong>{invalidApproved}</strong></article>
      </div>
      {duplicateKeys.size > 0 && <div className="alert error" style={{ marginTop: 12 }}>Hay mensajes repetidos dentro del CSV ({duplicateKeys.size} grupos). No se importarán hasta quitar la duplicación del archivo.</div>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
        <button type="button" className="secondary-button" disabled={busy} onClick={prepareAllDates}>Preparar todas las fechas</button>
        <button type="button" className="primary-button" disabled={busy || validRows.length === 0} onClick={runImport}>{busy ? "Registrando…" : `Registrar ${validRows.length} ventas preparadas`}</button>
        <span className="tiny-note">Agrupadas por fecha · máximo 50 por transacción · CAM-01 · Alejandro · ruta histórica automática cuando falte</span>
      </div>
      <div style={{ display: "grid", gap: 16, marginTop: 16 }}>
        {dateGroups.map(([groupDate, groupRows]) => {
          const groupReady = groupRows.filter(row => validRows.some(v => v.id === row.id)).length;
          const groupApproved = groupRows.filter(row => row.approved).length;
          const labelDate = groupDate === "sin-fecha" ? "Fecha por identificar" : new Date(`${groupDate}T12:00:00`).toLocaleDateString("es-CL", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
          return <section key={groupDate} style={{ border: "1px solid #cbd5e1", borderRadius: 14, padding: 14, background: "#f8fafc" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <div><h4 style={{ margin: 0, textTransform: "capitalize" }}>{labelDate}</h4><p className="tiny-note" style={{ margin: "4px 0 0" }}>{groupRows.length} ventas · {groupReady} listas · {groupApproved} incluidas en lote</p></div>
              <button type="button" className="secondary-button" disabled={busy || groupDate === "sin-fecha"} onClick={() => prepareDate(groupDate)}>Preparar ventas detectadas de este día</button>
            </div>
            <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
        {groupRows.map((row) => {
          const index = rows.findIndex(item => item.id === row.id);
          const matches = candidateMap.get(row.id) || [];
          const duplicate = duplicateKeys.has([row.dateKey, row.time.trim(), norm(row.message)].join("|"));
          const total = row.items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_price) || 0), 0);
          const ready = validRows.some(v => v.id === row.id);
          return <details key={row.id} style={{ border: "1px solid #d8dee8", borderRadius: 12, padding: 12, background: ready ? "#f2fbf5" : "#fff" }}>
            <summary style={{ cursor: "pointer", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <b>Venta #{index + 1} · {row.time || "Hora no indicada"}</b>
              <span>{row.customerName || row.firstLine || "Cliente por identificar"}</span>
              <span style={{ marginLeft: "auto", fontWeight: 700 }}>{ready ? "Lista para registrar" : row.approved ? "Completar datos" : "Sin preparar"}</span>
              {matches.length > 0 && <span className="pricing-state">Posible coincidencia: {matches.length}</span>}
              {duplicate && <span className="pricing-state">Duplicado en CSV</span>}
            </summary>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 10, marginTop: 14 }}>
              <label>Cliente<input value={row.customerName} onChange={e => update(row.id, { customerName: e.target.value })} /></label>
              <label>Dirección extraída del mensaje (confirmar)<input value={row.address} onChange={e => update(row.id, { address: e.target.value })} placeholder="Escribe la dirección del pedido" /></label>
              <label>Fecha original<input type="date" value={row.dateKey} onChange={e => update(row.id, { dateKey: e.target.value })} /></label>
              <label>Hora original<input type="time" value={row.time.slice(0, 5)} onChange={e => update(row.id, { time: e.target.value })} /></label>
              <label>Ruta asignada<input value={row.routeId ? `Ruta existente · ${row.routeId.slice(0, 8)}` : "Ruta histórica de respaldo automática"} readOnly /></label>
            </div>
            <p className="tiny-note" style={{ marginTop: 8 }}>Las ventas de esta fecha se agrupan en una sola ruta histórica de respaldo cuando no existe una ruta cerrada única. No se crea carga de camión ni cierre de caja.</p>
            {matches.length > 0 && <div className="alert" style={{ marginTop: 10 }}>Posible coincidencia con venta existente: {matches.map(s => `${s.customer_name || "Cliente"} · ${s.address || "Sin dirección"}`).join(" | ")}. Comprueba si ya fue registrada; no se descarta automáticamente.</div>}
            {row.review && <p className="tiny-note" style={{ marginTop: 8 }}>Observación del conciliador: {row.review}</p>}
            <div style={{ marginTop: 14 }}>
              <b>Productos y precios</b>
              {row.items.some(item => item.product_id) && <p className="tiny-note">Productos y cantidades sugeridos desde el mensaje original. Confirma que coincidan antes de importar; el precio histórico se completa aparte.</p>}
              {row.items.map((item, itemIndex) => <div key={itemIndex} style={{ display: "grid", gridTemplateColumns: "minmax(180px,2fr) minmax(80px,.6fr) minmax(110px,1fr) auto", gap: 8, alignItems: "end", marginTop: 8 }}>
                <label>Producto<select value={item.product_id} onChange={e => updateItem(row.id, itemIndex, { product_id: e.target.value })}><option value="">Seleccionar producto</option>{products.map(product => <option key={product.id} value={product.id}>{product.sku} · {product.name}</option>)}</select></label>
                <label>Cantidad<input type="number" min="1" step="1" value={item.quantity} onChange={e => updateItem(row.id, itemIndex, { quantity: e.target.value })} /></label>
                <label>Precio unitario<input type="number" min="0" step="1" value={item.unit_price} onChange={e => updateItem(row.id, itemIndex, { unit_price: e.target.value })} placeholder="Precio real" /></label>
                <button type="button" className="secondary-button" disabled={busy || row.items.length === 1} onClick={() => update(row.id, { items: row.items.filter((_, i) => i !== itemIndex) })}>Quitar</button>
              </div>)}
              <button type="button" className="secondary-button" style={{ marginTop: 8 }} disabled={busy} onClick={() => update(row.id, { items: [...row.items, blankItem()] })}>Agregar producto</button>
              <p className="tiny-note">Total calculado: <b>{total.toLocaleString("es-CL")}</b></p>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10, marginTop: 12 }}>
              <label>Pago recibido<input type="number" min="0" step="1" value={row.paymentAmount} onChange={e => update(row.id, { paymentAmount: e.target.value })} placeholder="Importe recibido; si no se indica, total de la venta" /></label>
              <label>Método de pago<select value={row.paymentMethod} onChange={e => update(row.id, { paymentMethod: e.target.value as ImportRow["paymentMethod"] })}><option value="">Crédito / pendiente de cobro</option><option value="cash">Efectivo (por defecto)</option><option value="bank_transfer">Transferencia (pendiente de confirmar)</option></select></label>
              <label>Referencia de transferencia<input value={row.paymentReference} onChange={e => update(row.id, { paymentReference: e.target.value })} /></label>
              <label>Envases prestados<input type="number" min="0" step="1" value={row.loaned} onChange={e => update(row.id, { loaned: e.target.value })} /></label>
              <label>Envases devueltos<input type="number" min="0" step="1" value={row.returned} onChange={e => update(row.id, { returned: e.target.value })} /></label>
              <label>Notas<input value={row.notes} onChange={e => update(row.id, { notes: e.target.value })} /></label>
            </div>
            <details style={{ marginTop: 10 }}><summary style={{ cursor: "pointer" }}>Ver mensaje original de WhatsApp</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12 }}>{row.message}</pre><p className="tiny-note">Fuente original: {row.source}</p></details>
            <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, fontWeight: 700 }}>
              <input type="checkbox" checked={row.approved} onChange={e => update(row.id, { approved: e.target.checked })} disabled={busy} />
              Incluir esta venta en el lote de importación.
            </label>
          </details>;
        })}
            </div>
          </section>;
        })}
      </div>
    </>}
  </section>;
}
