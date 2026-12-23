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
  autoReady?: boolean; skipReason?: string;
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
  if (m) {
    const year = m[3].length === 2 ? Number("20" + m[3]) : Number(m[3]);
    const month = Number(m[2]); const day = Number(m[1]);
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() !== month - 1 || candidate.getUTCDate() !== day) return "";
    return `${year}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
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
  const credit = /\bcredito\b|\ba credito\b/.test(text);
  const transfer = /\btransferencia\b|\btransfer\b|\btransfiere\b|\btranfiere\b|\btransfirio\b/.test(text);
  if (credit) return { paymentAmount: "0", paymentMethod: "" as const, notes: "Venta a crédito; queda pendiente de cobro." };
  if (!transfer) return { paymentAmount: String(total), paymentMethod: "cash" as const, notes: "Efectivo; el mensaje no indica otro método de pago." };
  return {
    paymentAmount: String(total),
    paymentMethod: "bank_transfer" as const,
    notes: "Transferencia indicada en el mensaje; pendiente de confirmación.",
  };
}
const ICE_ALIASES: Record<string, string[]> = {
  "HI-GOU-01": ["hielo gourmet", "hielo premium", "gourmet 1 kg", "gourmet 1kg"],
  "HI-TRA-01": ["hielo tradicional 1 kg", "hielo tradicional 1kg", "hielo tradicional"],
  "HI-TRA-02": ["hielo tradicional 2 kg", "hielo tradicional 2kg"],
};
function detectProducts(message: string, products: Product[]): ItemDraft[] {
  const catalog = new Map(products.map(product => [product.sku.toUpperCase(), product]));
  const totals = new Map<string, { sku: string; quantity: number; price: string }>();
  const isDomicilio = /\bdomicilio\b|\ba domicilio\b/i.test(message);
  const officialDefaultPrice = (sku: string) => {
    if (sku === "AG-REC-20") return isDomicilio ? "2500" : "900";
    if (sku === "AG-REC-10") return "1500";
    if (sku === "AG-DES-10") return "1400";
    if (sku === "AG-DES-05") return "900";
    if (sku === "ENV-20") return "2500";
    if (sku === "HI-GOU-01" || sku === "HI-TRA-01") return "400";
    if (sku === "HI-TRA-02") return "700";
    return "";
  };
  const waterSku = (size: string, price?: string, explicitRefill = false) => {
    if (size === "20") return "AG-REC-20";
    if (size === "10" && explicitRefill) return "AG-REC-10";
    return size === "10" ? "AG-DES-10" : "AG-DES-05";
  };
  const add = (sku: string, quantity: number, price?: string) => {
    if (!catalog.has(sku) || !Number.isInteger(quantity) || quantity <= 0) return;
    const normalized = price ? String(Number(price.replace(/\./g, ""))) : officialDefaultPrice(sku);
    const key = `${sku}|${normalized}`;
    const current = totals.get(key);
    totals.set(key, current ? { ...current, quantity: current.quantity + quantity } : { sku, quantity, price: normalized });
  };
  const lines = message.split(/\r?\n/).map(line => line.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9+ x.]/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean)
    .filter(line => !line.startsWith("apoyo de deteccion derivado"));
  for (const line of lines) {
    // Formatos reales: "2 Lts20 900", "5x950 de 20lt", "12 rec de 20lt".
    const reversed = line.match(/^(\d{1,3})\s*(rec(?:arga)?)?\s*(?:de\s*)?(?:lts?\s*)?(20|10|5)\s*(?:lts?|l|litros?)?\s*(?:x|a)?\s*(\d{3,7})?$/);
    if (reversed) {
      add(waterSku(reversed[3], reversed[4], Boolean(reversed[2])), Number(reversed[1]), reversed[4]);
      continue;
    }
    const compact = line.match(/^(\d{1,3})x(\d{3,7})\s*(?:de\s*)?(20|10|5)\s*(?:lts?|l|litros?)$/);
    if (compact) {
      add(waterSku(compact[3], compact[2]), Number(compact[1]), compact[2]);
      continue;
    }
    const standard = line.match(/^(\d{1,3})\s*(?:de\s*)?(20|10|5)\s*(?:lts?|l|litros?)\s*(?:desechables?)?$/);
    if (standard) {
      add(waterSku(standard[2]), Number(standard[1]));
      continue;
    }
    const complete = line.match(/^(\d{1,3})\s+complet[oa]\s+(\d{3,7})(?:\+(\d{3,7}))?/);
    if (complete) {
      const firstPrice = Number(complete[2].replace(/\./g, ""));
      const secondPrice = complete[3] ? Number(complete[3].replace(/\./g, "")) : null;
      if (secondPrice !== null && catalog.has("ENV-20")) {
        add("ENV-20", Number(complete[1]), String(Math.max(firstPrice, secondPrice)));
        add("AG-REC-20", Number(complete[1]), String(Math.min(firstPrice, secondPrice)));
      } else {
        add("AG-REC-20", Number(complete[1]), String(firstPrice));
      }
      continue;
    }
    const bottle = line.match(/^(\d{1,3})\s+bid[oó]n\s*(?:de\s*)?20\s*(?:lt|lts?|litros?)?\s*(?:x\s*)?(\d{3,7})?/);
    if (bottle) { add("AG-REC-20", Number(bottle[1]), bottle[2]); continue; }
    const ice = line.match(/^(\d{1,3})\s*(?:kilos?|kg)\s*(?:de\s*)?hielo(?:\s+(gourmet|premium|cubo|tradicional))?\s*(?:x\s*)?(\d{3,7})?/);
    if (ice) {
      const sku = /gourmet|premium/i.test(ice[2] || "") ? "HI-GOU-01" : /cubo|tradicional/i.test(ice[2] || "") ? "HI-TRA-01" : "HI-TRA-01";
      add(sku, Number(ice[1]), ice[3]);
      continue;
    }
    // "Kilo de hielo 400" significa una unidad de hielo tradicional de 1 kg.
    const singleKiloIce = line.match(/^kilo\s*(?:de\s*)?hielo(?:\s+(tradicional|cubo))?\s*(?:x\s*)?(\d{3,7})?/);
    if (singleKiloIce) {
      add("HI-TRA-01", 1, singleKiloIce[2]);
      continue;
    }
    const bags = line.match(/^(\d{1,3})\s+(?:hielo\s+)?(?:bolsas?\s+de\s+)?2\s*kilo(?:s)?\s*(\d{3,7})?/);
    if (bags) { add("HI-TRA-02", Number(bags[1]), bags[2]); continue; }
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
  return Array.from(totals.values(), ({ sku, quantity, price }) => ({
    product_id: catalog.get(sku)!.id,
    quantity: String(quantity),
    unit_price: price,
  }));
}

type WhatsAppBlock = { date: string; time: string; source: string; message: string };

function normalizeWhatsAppTime(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (!match) return value.trim();
  let hour = Number(match[1]);
  if (match[4].toUpperCase() === "PM" && hour !== 12) hour += 12;
  if (match[4].toUpperCase() === "AM" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${match[2]}:${match[3] || "00"}`;
}

function parseWhatsAppText(input: string): WhatsAppBlock[] {
  const normalized = input.replace(/\r/g, "").replace(/[\uFFFD]/g, "");
  const marker = /(?=\[\d{1,2}\/\d{1,2}\/\d{2,4},\s*[^\]]+\]\s*[^:]+:)/g;
  const chunks = normalized.split(marker).map(v => v.trim()).filter(Boolean);
  return chunks.flatMap(chunk => {
    const match = chunk.match(/^\[(\d{1,2}\/\d{1,2}\/\d{2,4}),\s*([^\]]+)\]\s*([^:]+):\s*([\s\S]*)$/);
    if (!match) return [];
    const parsedDate = dateKey(match[1]);
    if (!parsedDate) return [];
    return [{ date: parsedDate, time: normalizeWhatsAppTime(match[2]), source: match[3].trim(), message: match[4].trim() }];
  });
}

function isOperationalContext(message: string) {
  const text = norm(message);
  return /^(gasolina|salimos|hoy |ahora si |2da vuelta|121 rec|127 rec|174 lts 20|30 kg hielo)/.test(text)
    || (/km/.test(text) && !/lts|litros|hielo/.test(text));
}

function parseImportedText(input: string, products: Product[], routes: Route[]): ImportRow[] {
  const blocks = parseWhatsAppText(input);
  const rows: ImportRow[] = [];
  for (const [index, block] of blocks.entries()) {
    if (isOperationalContext(block.message)) continue;
    const lines = block.message.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      .filter(line => !/^<This message was edited>$/i.test(line));
    if (!lines.length) continue;
    const items = detectProducts(block.message, products);
    const hasProductSignal = /\b(?:lts?|litros?|lt|rec(?:arga)?|hielo|kilos?|kg|complet[oa])\b|x\s*\d{3,7}/i.test(block.message);
    if (!items.length && !hasProductSignal) continue;
    const parsedItems = items.length ? items : [blankItem()];
    const numberLines = lines.filter(line => /^\$?\s*\d{3,9}(?:[.,]\d{1,2})?\s*$/.test(line));
    const writtenTotal = numberLines.length ? Number(numberLines[numberLines.length - 1].replace(/[^\d]/g, "")) : null;
    const knownTotal = parsedItems.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price || 0), 0);
    const missing = parsedItems.filter(item => !item.unit_price);
    if (writtenTotal && missing.length === 1) {
      const difference = writtenTotal - knownTotal;
      const inferred = difference / Number(missing[0].quantity);
      if (Number.isInteger(inferred) && inferred >= 0) missing[0].unit_price = String(inferred);
    }
    const identityLines = lines.filter(line => !detectProducts(line, products).length && !numberLines.includes(line) && !/credito|transfer|tranfi|emprest|devolv|pendiente|total/i.test(norm(line)));
    const customerName = identityLines[0] || block.source;
    const address = identityLines[1] || identityLines[0] || "";
    const total = parsedItems.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price || 0), 0);
    const payment = detectPayment(block.message, total);
    const homeDelivery = items.some(item => products.some(product => product.id === item.product_id && product.sku === "AG-REC-20") && Number(item.unit_price) === 2500);
    const completeNotes = /complet[oa].*\d+\s*\+\s*\d+/i.test(block.message)
      ? "Venta de minimarket: botellón nuevo de 20 litros más recarga de 20 litros."
      : "";
    const paymentNotes = [payment.notes, homeDelivery ? "Recarga de 20 litros a $2.500 marcada como domicilio." : "", completeNotes].filter(Boolean).join(" ");
    const matchingRoutes = routes.filter(route => route.route_date === block.date && route.driver_id === DRIVER_ID);
    const routeId = matchingRoutes.length === 1 ? matchingRoutes[0].id : "";
    const skipReason = !address ? "Falta dirección" : !items.length ? "Producto o tamaño no identificado" : items.some(item => !item.unit_price) ? "Falta precio" : total <= 0 ? "Total no calculable" : "";
    rows.push({ id: index, date: block.date, dateKey: block.date, time: block.time, source: block.source,
      classification: "posible pedido", firstLine: identityLines[0] || "", message: block.message, review: "",
      customerName, address, routeKey: `${block.date}-vuelta-auto`, routeId, createRoute: !routeId,
      items: parsedItems, paymentAmount: payment.paymentAmount, paymentMethod: payment.paymentMethod, paymentReference: "",
      loaned: "0", returned: "0", notes: paymentNotes, approved: !skipReason, autoReady: !skipReason,
      skipReason });
  }
  return rows;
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
      const content = (await file.text()).replace(/^\uFEFF/, "");
      if (/\.txt$/i.test(file.name) || /^\s*\[\d{1,2}\/\d{1,2}\/\d{2,4},/m.test(content)) {
        const data = parseImportedText(content, products, routes);
        if (!data.length) throw new Error("No encontré pedidos reconocibles en esta conversación.");
        setRows(data); setFileName(file.name);
        const ready = data.filter(row => row.autoReady).length;
        setNotice(`Conversación leída: ${ready} pedidos listos para importar automáticamente. ${data.length - ready} quedaron separados por datos faltantes.`);
        return;
      }
      const parsed = parseCsv(content);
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
      setNotice(`CSV cargado: ${detected} ventas tienen productos detectados. Las filas completas se preparan automáticamente y las incompletas quedan separadas.`);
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
  const validRows = rows.filter(row => {
    const key = [row.dateKey, row.time.trim(), norm(row.message)].join("|");
    const time = row.time.trim();
    return row.autoReady !== false && row.approved && !duplicateKeys.has(key) && /^\d{4}-\d{2}-\d{2}$/.test(row.dateKey)
      && /^\d{1,2}:\d{2}(:\d{2})?$/.test(time) && row.customerName.trim() && row.address.trim()
      && row.routeKey.trim() && (row.routeId || row.createRoute)
      && row.items.length > 0 && row.items.every(item => item.product_id && Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0 && item.unit_price.trim() !== "" && Number.isInteger(Number(item.unit_price)) && Number(item.unit_price) >= 0)
      && row.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price), 0) > 0
      && (Number(row.paymentAmount || 0) === 0 || (Number(row.paymentAmount) > 0 && !!row.paymentMethod && Number(row.paymentAmount) <= row.items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price), 0)))
      && Number(row.loaned) >= 0 && Number(row.returned) >= 0;
  });
  function update(id: number, patch: Partial<ImportRow>) { setRows(current => patchRow(current, id, patch)); }
  function prepareDate(date: string) {
    const group = rows.filter(row => row.dateKey === date);
    const eligible = new Set(group.filter(row => {
      const key = [row.dateKey, row.time.trim(), norm(row.message)].join("|");
      return row.items.some(item => item.product_id) && !duplicateKeys.has(key) && !row.skipReason;
    }).map(row => row.id));
    setRows(current => current.map(row => eligible.has(row.id) ? { ...row, approved: true } : row));
    const skipped = group.length - eligible.size;
    setNotice(`Día preparado: ${eligible.size} ventas detectadas incluidas en el lote.${skipped ? ` ${skipped} requieren identificar producto o resolver duplicado.` : ""} Completa únicamente los datos faltantes antes de registrar.`);
  }
  function prepareAllDates() {
    const eligible = new Set(rows.filter(row => {
      const key = [row.dateKey, row.time.trim(), norm(row.message)].join("|");
      return row.dateKey && row.items.some(item => item.product_id) && !duplicateKeys.has(key) && !row.skipReason;
    }).map(row => row.id));
    setRows(current => current.map(row => eligible.has(row.id) ? { ...row, approved: true } : row));
    setNotice(`Lote preparado: ${eligible.size} ventas detectadas en ${dateGroups.length} fechas. Las filas incompletas seguirán bloqueadas hasta completar dirección y precios reales.`);
  }
  function updateItem(id: number, index: number, patch: Partial<ItemDraft>) {
    setRows(current => current.map(row => row.id === id ? { ...row, items: row.items.map((item, i) => i === index ? { ...item, ...patch } : item) } : row));
  }
  async function runImport() {
    if (!validRows.length || busy) return;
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
            loaned_containers: 0, returned_containers: 0,
          });
        }
        const response = await importWhatsAppHistoricalOrders({ truckId: TRUCK_ID, driverId: DRIVER_ID, orders });
        created += response.created; duplicates += response.duplicates;
      }
      setResult({ created, duplicates }); setProgress("");
      setNotice(`Importación automática completada: ${created} ventas nuevas y ${duplicates} ya existentes. Los mensajes incompletos siguen separados. No se modificó inventario ni envases.`);
      setRows(current => current.map(row => validRows.some(v => v.id === row.id) ? { ...row, approved: false } : row));
    } catch (e) {
      setError(`La importación se detuvo. ${created} ventas se habían confirmado en lotes anteriores; puedes volver a ejecutar con las mismas filas porque las claves idempotentes evitan duplicarlas. Detalle: ${e instanceof Error ? e.message : "Error desconocido"}`);
      setProgress("");
    } finally { setBusy(false); }
  }

  return <section className="panel" style={{ marginBottom: 18 }}>
    <div className="panel-heading"><div><h3>Importar pedidos de WhatsApp</h3><p>Sube la conversación completa. Agua Lite reconoce los mensajes desordenados y registra automáticamente los pedidos completos.</p></div>
      {rows.length > 0 && <button type="button" className="secondary-button" disabled={busy} onClick={() => { setRows([]); setFileName(""); setResult(null); }}>Limpiar</button>}
    </div>
    <div className="form-stack">
      <label>Subir conversación de WhatsApp o CSV<input type="file" accept=".txt,.csv,text/plain,text/csv" onChange={loadFile} disabled={busy} /></label>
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
        <article className="kpi"><span>Separados automáticamente</span><strong>{rows.filter(row => row.skipReason).length}</strong></article>
      </div>
      {duplicateKeys.size > 0 && <div className="alert error" style={{ marginTop: 12 }}>Hay mensajes repetidos dentro del CSV ({duplicateKeys.size} grupos). No se importarán hasta quitar la duplicación del archivo.</div>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
        <button type="button" className="secondary-button" disabled={busy} onClick={prepareAllDates}>Incluir pedidos completos</button>
        <button type="button" className="primary-button" disabled={busy || validRows.length === 0} onClick={runImport}>{busy ? "Registrando…" : `Importar ${validRows.length} pedidos automáticamente`}</button>
        <span className="tiny-note">Sin confirmación pedido por pedido · máximo 50 por transacción · CAM-01 · Alejandro</span>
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
              <span style={{ marginLeft: "auto", fontWeight: 700 }}>{ready ? "Se importará automáticamente" : `Separado · ${row.skipReason || "revisar"}`}</span>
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
            <p className="tiny-note" style={{ marginTop: 8 }}>Los pedidos completos se agrupan en una ruta histórica automática cuando no existe una ruta cerrada única. No se crea carga de camión ni cierre de caja.</p>
            {matches.length > 0 && <div className="alert" style={{ marginTop: 10 }}>Posible coincidencia con venta existente: {matches.map(s => `${s.customer_name || "Cliente"} · ${s.address || "Sin dirección"}`).join(" | ")}. Comprueba si ya fue registrada; no se descarta automáticamente.</div>}
            {row.review && <p className="tiny-note" style={{ marginTop: 8 }}>Observación del conciliador: {row.review}</p>}
            <div style={{ marginTop: 14 }}>
              <b>Productos y precios</b>
              {row.items.some(item => item.product_id) && <p className="tiny-note">Productos, cantidades y precios reconocidos desde el mensaje original.</p>}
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
              <label>Pago recibido<input type="number" min="0" step="1" value={row.paymentAmount} onChange={e => update(row.id, { paymentAmount: e.target.value })} placeholder="Solo si está indicado" /></label>
              <label>Método de pago<select value={row.paymentMethod} onChange={e => update(row.id, { paymentMethod: e.target.value as ImportRow["paymentMethod"] })}><option value="">No indicado / crédito</option><option value="cash">Efectivo indicado</option><option value="bank_transfer">Transferencia indicada</option></select></label>
              <label>Referencia de transferencia<input value={row.paymentReference} onChange={e => update(row.id, { paymentReference: e.target.value })} /></label>
              <p className="tiny-note">El registro histórico no modifica existencias ni controla envases en esta etapa.</p>
              <label>Notas<input value={row.notes} onChange={e => update(row.id, { notes: e.target.value })} /></label>
            </div>
            <details style={{ marginTop: 10 }}><summary style={{ cursor: "pointer" }}>Ver mensaje original de WhatsApp</summary><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 12 }}>{row.message}</pre><p className="tiny-note">Fuente original: {row.source}</p></details>
            {row.skipReason && <div className="alert error" style={{ marginTop: 12 }}>Separado automáticamente: {row.skipReason}. Puedes completarlo aquí y usar «Incluir pedidos completos».</div>}
          </details>;
        })}
            </div>
          </section>;
        })}
      </div>
    </>}
  </section>;
}
