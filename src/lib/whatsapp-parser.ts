export type Sale = { id?: string; customer_name?: string; address?: string; route_date?: string; notes?: string; created_at?: string; truck_id?: string };
export type Product = { id: string; name: string; sku: string };
export type Route = { id: string; route_date: string; status: string; driver_id: string | null };
export type ItemDraft = { product_id: string; quantity: string; unit_price: string };
export type ImportRow = {
  id: number; date: string; dateKey: string; time: string; source: string;
  classification: string; firstLine: string; message: string; review: string;
  customerName: string; address: string; routeKey: string; routeId: string;
  createRoute: boolean; items: ItemDraft[]; paymentAmount: string;
  paymentMethod: "" | "cash" | "bank_transfer"; paymentReference: string;
  loaned: string; returned: string; notes: string; approved: boolean;
  writtenTotal?: number; unresolved?: string;
};

export const TRUCK_ID = "456dbbd5-be77-431d-9810-fc30d4f8de8e";
export const DRIVER_ID = "a9aa7f72-5a92-4f30-9b19-f757caf51d53";


export function norm(v: string) {
  return v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
export function dateKey(v: string) {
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
export function blankItem(): ItemDraft { return { product_id: "", quantity: "1", unit_price: "" }; }
function detectPayment(message: string, total: number) {
  const text = norm(message);
  const credit = /\b(?:credito|crdito|cr dito)\b/.test(text);
  const transfer = /\btransferencia\b|\btransfer\b|\btransfiere\b|\btranfiere\b|\btransfirio\b/.test(text);
  if (credit) return { paymentAmount: "0", paymentMethod: "" as const, notes: "Venta a crédito; queda pendiente de cobro." };
  if (!transfer) return { paymentAmount: String(total), paymentMethod: "cash" as const, notes: "Efectivo; el mensaje no indica otro método de pago." };
  return {
    paymentAmount: String(total),
    paymentMethod: "bank_transfer" as const,
    notes: "Transferencia indicada en el mensaje; pendiente de confirmación.",
  };
}

type Line = { sku: string; qty: number; price?: number };
function parseLine(raw: string): Line[] {
  const line = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/\$/g, "").replace(/\.(?=\d{3}\b)/g, "").replace(/\s+/g, " ").trim()
    .replace(/\s+(?:credito|crdito|transferencia)\b/g, "").trim();
  const item = (sku: string, qty: string, price?: string): Line =>
    ({ sku, qty: Number(qty), price: price ? Number(price) : undefined });
  const water = (size: string, refill: boolean) =>
    size === "20" ? "AG-REC-20" : size === "5" ? "AG-DES-05" : refill ? "AG-REC-10" : "AG-DES-10";
  // Require a unit. A bare total such as 35850 is never a product.
  const liters = line.match(/^(\d{1,3})\s*(rec(?:arga)?)?\s*(?:de\s*)?(?:l(?:ts?|itros?)?\s*(20|10|5)|(20|10|5)\s*l(?:ts?|itros?)?)\s*(ret(?:ornables?)?|desechables?)?\s*(?:x|a)?\s*(\d{3,7})?$/);
  if (liters) return [item(water(liters[3] || liters[4], !!liters[2] || !!liters[5]?.startsWith("ret")), liters[1], liters[6])];
  const shorthand = line.match(/^(\d{1,3})\s*x\s*(900|950|1000|1400|1500|2000|2500)$/);
  if (shorthand) return [item(["1400","1500"].includes(shorthand[2]) ? "AG-DES-10" : "AG-REC-20", shorthand[1], shorthand[2])];
  const kilos = line.match(/^(\d{1,3})\s*(?:kg|kilos?)\s*x\s*400$/);
  if (kilos) return [item("HI-TRA-01",kilos[1],"400")];
  const compact = line.match(/^(\d{1,3})\s*x\s*(\d{3,7})\s*(?:de\s*)?(20|10|5)\s*l(?:ts?|itros?)?$/);
  if (compact) return [item(water(compact[3], false), compact[1], compact[2])];
  const complete = line.match(/^(\d{1,3})\s+complet[oa]s?(?:\s+(\d{3,7})(?:\s*\+\s*(\d{3,7}))?)?$/);
  if (complete) {
    const [,qty,a,b] = complete;
    if (a && b) return [item("ENV-20",qty,String(Math.max(+a,+b))),item("AG-REC-20",qty,String(Math.min(+a,+b)))];
    // A single stated amount for a combo needs reconciliation against its written total.
    if (a) return +a === 2500 ? [item("ENV-20",qty,a)] : [];
    return [item("ENV-20",qty),item("AG-REC-20",qty)];
  }
  const bottle = line.match(/^(\d{1,3})\s+(?:bid(?:on)?|botellon|envase)\s*(?:de\s*)?20\s*(?:lts?|l|litros?)?\s*(?:x\s*)?(\d{3,7})?$/);
  if (bottle) return [item("ENV-20",bottle[1],bottle[2])];
  const bags = line.match(/^(\d{1,3})\s+(?:hielo\s+)?(?:bolsas?\s+de\s+)?2\s*(?:kilos?|kg)\s*(?:x\s*)?(\d{3,7})?$/);
  if (bags) return [item("HI-TRA-02",bags[1],bags[2])];
  const ice = line.match(/^(?:(\d{1,3})\s*)?(?:(?:kilos?|kg)\s*(?:de\s*)?)?hielo(?:\s+(gourmet|premium|cubo|tradicional))?(?:\s+([12])\s*kg)?\s*(?:x\s*)?(\d{3,7})?$/);
  if (ice) return [item(/gourmet|premium/.test(ice[2]) ? "HI-GOU-01" : ice[3] === "2" ? "HI-TRA-02" : "HI-TRA-01", ice[1] || "1",ice[4])];
  const alias = line.match(/^(\d{1,3})\s+gourmet 1\s*kg(?:\s+x?(\d+))?$/);
  if (alias) return [item("HI-GOU-01",alias[1],alias[2])];
  return [];
}

function splitMessage(message: string) {
  return message.replace(/<This message was edited>/gi,"").split(/\r?\n/)
    .flatMap(l => l.trim().replace(/^([a-záéíóúñ][^\d]*?)\s+(\d{1,3}\s*x\s*\d{3,7})$/i,"$1\n$2").split("\n"))
    .filter(l => l && !/^\[Apoyo de detección/i.test(l));
}

export function totalOf(items: ItemDraft[]) {
  return items.reduce((sum,i) => sum + Number(i.quantity) * Number(i.unit_price),0);
}

// The RPC requires one row per product. Preserve conflicting prices for manual review.
export function consolidate(items: ItemDraft[]) {
  const merged = new Map<string, ItemDraft>();
  for (const item of items) {
    const key = item.product_id + "|" + item.unit_price;
    const existing = merged.get(key);
    if (existing) existing.quantity = String(Number(existing.quantity) + Number(item.quantity));
    else merged.set(key,{...item});
  }
  return Array.from(merged.values());
}

export function issue(row: ImportRow): string {
  if (row.unresolved) return row.unresolved;
  if (!row.customerName.trim()) return "Falta cliente";
  if (!row.address.trim()) return "Falta dirección";
  if (!dateKey(row.dateKey) || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(row.time)) return "Revisa fecha y hora";
  if (!row.routeKey || !(row.routeId || row.createRoute)) return "Falta ruta";
  if (!row.items.length || row.items.some(i => !i.product_id)) return "Producto sin identificar";
  if (row.items.some(i => !Number.isSafeInteger(+i.quantity) || +i.quantity <= 0 || !i.unit_price.trim() || !Number.isSafeInteger(+i.unit_price) || +i.unit_price <= 0)) return "Revisa cantidad o precio";
  const items = consolidate(row.items);
  if (new Set(items.map(i => i.product_id)).size !== items.length) return "Un producto tiene dos precios. Revisa los tamaños y precios";
  const total = totalOf(items);
  if (row.writtenTotal != null && total !== row.writtenTotal) return "El total escrito ($" + row.writtenTotal + ") difiere del calculado ($" + total + ")";
  const paid = Number(row.paymentAmount);
  if (!Number.isSafeInteger(paid) || paid < 0 || paid > total || (paid && !row.paymentMethod)) return "Revisa el importe y el medio de pago";
  return "";
}
type WhatsAppBlock = { date: string; time: string; source: string; message: string };

export function normalizeWhatsAppTime(value: string) {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i);
  if (!match) return value.trim();
  let hour = Number(match[1]);
  if (match[4].toUpperCase() === "PM" && hour !== 12) hour += 12;
  if (match[4].toUpperCase() === "AM" && hour === 12) hour = 0;
  return `${String(hour).padStart(2, "0")}:${match[2]}:${match[3] || "00"}`;
}

export function parseWhatsAppText(input: string): WhatsAppBlock[] {
  const normalized = input.replace(/\r/g, "").replace(/cr\uFFFDdito/gi,"Crédito").replace(/[\uFFFD]/g, "");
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
  return /^(gasolina|salimos|slaimos|hoy |ahora si |2da vuelta|121 rec|127 rec|174 lts 20|30 kg hielo)/.test(text)
    || (/km/.test(text) && !/lts|litros|hielo/.test(text));
}


const rates: Record<string,number> = {
  "AG-REC-20":900, "AG-DES-10":1400, "AG-DES-05":900,
  "ENV-20":2500, "HI-TRA-01":400, "HI-TRA-02":700, "HI-GOU-01":400,
};
function isAmount(line: string) {
  return /^\$?\s*(?:\d{3,9}|\d{1,3}(?:[., ]\d{3})+)$/.test(line);
}

export function parseOrder(block: WhatsAppBlock, products: Product[], routes: Route[], index: number): ImportRow {
  const {message,date,source} = block;
  const lines = splitMessage(message);
  const identity: string[] = [];
  const parsed: Line[] = [];
  let unresolved = "";
  let writtenTotal: number | undefined;
  for (const line of lines) {
    if (isAmount(line)) {
      writtenTotal = Number(line.replace(/\D/g,""));
      continue;
    }
    const found = parseLine(line);
    if (found.length) {
      parsed.push(...found);
      continue;
    }
    const normalized = norm(line);
    if (/^\d+\s*(?:x\s*\d|lts?|litros?|kilos?|kg|hielo|complet|bidon|recarga)/.test(normalized)) {
      unresolved = "Producto o tamaño sin identificar en «" + line + "»";
      continue;
    }
    if (!parsed.length && !/^(?:credito|crdito|transfer|paga |efectivo|total |nos |regreso )/.test(normalized)) identity.push(line);
  }

  let customerName = identity[0] || "";
  let address = identity.slice(1).join(" ");
  if (!address && customerName) {
    const branch = customerName.match(/^(paisas?|24\s*(?:siete|\/7)|a7|pini cone)\s+(.+)$/i);
    const reversed = customerName.match(/^(\d+)\s+(san isidro|santa rosa|victoria|carmen)$/i);
    if (branch && /^(san diego|santo domingo(?: alameda)?|carmen|curico|portugal|san isidro|santa rosa|amunategui)(?: \d+)?$/.test(norm(branch[2]))) {
      customerName = branch[1];
      address = branch[2];
    } else if (reversed || /^(victoria|san isidro|santa rosa|san ignacio de loyola|carmen|linco) \d+(?: (?:casa|dp|dep|depto) \w+)?$/.test(norm(customerName))) {
      address = reversed ? reversed[2]+" "+reversed[1] : customerName;
      customerName = "Cliente "+address;
    }
  }
  if (/\b(?:arriendos?|arrendad[oa]s?)\b/.test(norm(message))) unresolved = "Arriendo de envases: verificar producto y cobro";
  const home = /\b(?:a\s*)?domicilio\b/.test(norm(message));
  // Mixed minimarket orders can repeat the 20 L label on a disposable 10 L line.
  if (parsed.some(i => i.sku === "AG-REC-20" && [900,950,1000].includes(i.price ?? 0)) && !home) {
    for (const i of parsed) if (i.sku === "AG-REC-20" && i.price === 1400) i.sku = "AG-DES-10";
  }
  if (/^\d+\s+complet[oa]\s+2500\s*$/im.test(message) &&
      (!parsed.some(i => i.sku === "AG-REC-20") || !writtenTotal)) {
    unresolved = "Comprueba si el completo incluye la recarga";
  }
  const missing = parsed.filter(i => i.price == null);
  if (writtenTotal && missing.length === 1 && !unresolved) {
    const remainder = writtenTotal - parsed.reduce((s,i) => s + i.qty * (i.price ?? 0),0);
    const price = remainder / missing[0].qty;
    if (Number.isSafeInteger(price) && price > 0) missing[0].price = price;
  }
  const catalog = new Map(products.map(p => [p.sku.toUpperCase(), p.id]));
  const items = consolidate(parsed.map(i => ({
    product_id: catalog.get(i.sku) || "", quantity: String(i.qty),
    unit_price: String(i.price ?? (home && i.sku === "AG-REC-20" ? 2500 : rates[i.sku]) ?? ""),
  })));
  const payment = detectPayment(message,totalOf(items));
  const matches = routes.filter(r => r.route_date === date && r.driver_id === DRIVER_ID);
  const routeId = matches.length === 1 ? matches[0].id : "";
  const row: ImportRow = {
    id:index,date,dateKey:date,time:normalizeWhatsAppTime(block.time),source,message,
    classification:"posible pedido",firstLine:customerName,customerName,address,review:"",
    routeKey:date ? date + "-vuelta-auto" : "",routeId,createRoute:!routeId,
    items:items.length ? items : [blankItem()],paymentAmount:payment.paymentAmount,
    paymentMethod:payment.paymentMethod,paymentReference:"",loaned:"0",returned:"0",
    notes:payment.notes + (home || parsed.some(i=>i.sku==="AG-REC-20" && i.price===2500) ? " Domicilio." : ""),
    writtenTotal,unresolved,approved:true,
  };
  return row;
}

export function parseImportedText(input: string, products: Product[], routes: Route[]) {
  return parseWhatsAppText(input).flatMap((block,i) => {
    if (isOperationalContext(block.message) || !/\d\s*(?:de\s*)?(?:lts?|litros?|l\b|rec|hielo|kilos?|kg|complet|bid|x\s*\d)|\bhielo\b/i.test(block.message)) return [];
    return [parseOrder(block,products,routes,i)];
  });
}

// Ignore added prices, totals and payment notes, but keep the shop, address,
// product quantities and original second. Never match on customer name alone.
export function messageIdentity(message: string) {
  const parts: string[] = [];
  const products: string[] = [];
  for (const line of splitMessage(message)) {
    const found = parseLine(line);
    if (found.length) products.push(...found.map(i=>i.qty+"x"+i.sku));
    else if (!isAmount(line) && !/^(?:credito|crdito|transfer|paga |efectivo|total |nota de conciliacion)/.test(norm(line))) parts.push(norm(line));
  }
  return [parts.join(" "), ...products.sort()].join("|");
}

export function rowKey(row: Pick<ImportRow,"dateKey"|"time"|"message">) {
  return [row.dateKey,row.time.length===5 ? row.time+":00" : row.time,messageIdentity(row.message)].join("|");
}

export function savedKeys(sales: Sale[]) {
  const keys = new Set<string>();
  for (const sale of sales) {
    if (sale.truck_id !== TRUCK_ID || !sale.route_date || !sale.created_at) continue;
    const message = sale.notes?.split("Mensaje original: ")[1];
    if (!message || !sale.notes?.includes("Importado desde WhatsApp")) continue;
    // Existing WhatsApp imports stored timestamps with a fixed -04:00 offset.
    const stamp = Date.parse(sale.created_at);
    if (!Number.isFinite(stamp)) continue;
    const time = new Date(stamp - 4*3600000).toISOString().slice(11,19);
    keys.add(rowKey({dateKey:sale.route_date,time,message}));
  }
  return keys;
}

export function seenBefore(keys: Set<string>, row: ImportRow) {
  // Legacy text files dropped accented characters during decoding.
  return keys.has(rowKey(row)) || keys.has(rowKey({...row,message:row.message.replace(/[^\x00-\x7F]/g,"")}));
}

export function decodeConversation(buffer: ArrayBuffer) {
  try { return new TextDecoder("utf-8",{fatal:true}).decode(buffer); }
  catch { return new TextDecoder("windows-1252").decode(buffer); }
}

export function completeFromHistory(row:ImportRow, sales:Sale[]) {
  const name = norm(row.customerName);
  if (!name || /^(domicilio|cliente|muchacha|minim|restaurante|casa|local)\b/.test(name)) return row;
  if (row.address) return row;
  const matches = new Map<string,string>();
  for (const sale of sales) {
    if (norm(sale.customer_name || "") !== name || !sale.address?.trim()) continue;
    const key = norm(sale.address);
    if (key && key !== name && !/^(domicilio|sin direccion|a domicilio)$/.test(key)) matches.set(key,sale.address);
  }
  if (matches.size === 1) {
    row.address = Array.from(matches.values())[0];
    row.notes += " Dirección tomada del historial de ventas.";
  }
  return row;
}

export function mergeChats(files: {name:string; text:string}[], products:Product[], routes:Route[], sales:Sale[] = []) {
  const rows: ImportRow[] = [], expenses:string[] = [], review:string[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const blocks = parseWhatsAppText(file.text);
    if (!blocks.length) review.push(file.name + " · Formato de conversación no reconocido");
    for (const block of blocks) {
      const text = "[" + block.date.split("-").reverse().join("/") + ", " + block.time + "] " + block.source + ": " + block.message;
      if (seen.has(text)) {
        review.push(file.name + " · Copia omitida\n" + text);
        continue;
      }
      seen.add(text);
      if (/\b(gasolina|bencina|combustible|peajes?|estacionamiento|gastos?|diesel|km|almuerzo)\b/.test(norm(block.message))) {
        expenses.push(text);
        continue;
      }
      const [order] = parseImportedText(text,products,routes);
      if (order) rows.push(completeFromHistory({...order,id:rows.length},sales));
      else review.push("Mensaje sin venta identificada\n" + text);
    }
  }
  return {rows,expenses,review};
}
