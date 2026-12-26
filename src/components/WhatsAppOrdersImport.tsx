"use client";
import { ChangeEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  importWhatsAppHistoricalOrders,
  whatsappOrderIdempotencyKey,
  type WhatsAppHistoricalOrder,
} from "@/lib/whatsapp-import";

import {
  type ImportRow, type ItemDraft, type Product, type Sale, type Route, TRUCK_ID, DRIVER_ID,
  mergeChats, parseOrder, norm, dateKey, blankItem, decodeConversation,
  consolidate, totalOf, issue, rowKey, savedKeys, seenBefore, messageIdentity,
} from "@/lib/whatsapp-parser";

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
export default function WhatsAppOrdersImport({ sales = [], products = [], onImported }: { sales?: Sale[]; products?: Product[]; onImported: () => Promise<void> }) {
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

  const [extras,setExtras] = useState<{expenses:string[];review:string[]}>({expenses:[],review:[]});
  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    setBusy(true); setError(""); setNotice(""); setResult(null);
    setExtras({expenses:[],review:[]});
    try {
      if (files.length > 1 && files.some(f=>!/\.txt$/i.test(f.name))) throw new Error("Selecciona varios TXT o un solo CSV.");
      const chats = await Promise.all(files.map(async file=>({
        name:file.name, text:decodeConversation(await file.arrayBuffer()).replace(/^\uFEFF/, "")
      })));
      const file = files[0], content = chats[0].text;
      if (/\.txt$/i.test(file.name) || /^\s*\[\d{1,2}\/\d{1,2}\/\d{2,4},/m.test(content)) {
        const {rows,expenses,review} = mergeChats(chats,products,routes,sales);
        setRows(rows); setExtras({expenses,review}); setFileName(files.map(f=>f.name).join(", "));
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
        const row = parseOrder({ date:key,time:t >= 0 ? a[t] || "" : "",source:a[s] || "",message },products,routes,i);
        return { ...row, customerName:row.customerName || firstLine.trim(), classification:a[c] || "",
          review:r >= 0 ? a[r] || "" : "", approved:false, routeKey:key ? key+"-respaldo-historico" : "" };
      }).filter(v => v.message.trim() && norm(v.classification).includes("posible pedido"));
      if (!data.length) throw new Error("No encontré filas clasificadas como posibles pedidos.");
      setRows(data); setFileName(file.name);
      const detected = data.filter(row => row.items.some(item => item.product_id)).length;
      setNotice(`CSV cargado: ${detected} ventas tienen productos detectados. Las filas completas se preparan automáticamente y las incompletas quedan separadas.`);
    } catch (e) {
      setRows([]); setFileName(""); setError(e instanceof Error ? e.message : "No se pudo leer el archivo.");
    } finally { setBusy(false); event.target.value = ""; }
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
  const [processed,setProcessed] = useState<Set<string>>(() => new Set());
  const history = useMemo(() => new Set([...savedKeys(sales),...processed]),[sales,processed]);
  const duplicateKeys = useMemo(() => {
    const seen = new Set<string>(), repeated = new Set<string>();
    for (const row of rows) {
      const key = rowKey(row);
      if (seen.has(key)) repeated.add(key);
      seen.add(key);
    }
    return repeated;
  }, [rows]);
  function reason(row: ImportRow) {
    if (seenBefore(history,row)) return "Ya registrada";
    if (duplicateKeys.has(rowKey(row))) return "Repetida en el archivo";
    return issue(row);
  }
  const validRows = rows.filter(row => row.approved && !reason(row));
  function update(id: number, patch: Partial<ImportRow>) {
    setRows(current => current.map(row => {
      if (row.id !== id) return row;
      const next = {...row,...patch};
      if (patch.items && row.paymentMethod && Number(row.paymentAmount) === totalOf(row.items)) {
        next.paymentAmount = String(totalOf(patch.items));
      }
      if (patch.dateKey && patch.dateKey !== row.dateKey) {
        next.routeId = "";
        next.routeKey = patch.dateKey + "-vuelta-auto";
        next.createRoute = true;
      }
      return next;
    }));
  }
  function prepareDate(date?: string) {
    const eligible = new Set(rows.filter(row => (!date || row.dateKey === date) && !reason(row)).map(row => row.id));
    setRows(current => current.map(row => eligible.has(row.id) ? {...row,approved:true} : row));
    setNotice("Pedidos completos incluidos en la selección: " + eligible.size);
  }
  function updateItem(id: number, index: number, patch: Partial<ItemDraft>) {
    const row = rows.find(r => r.id === id);
    if (row) update(id,{items:row.items.map((item,i) => i === index ? {...item,...patch} : item)});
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
          const idempotency_key = await whatsappOrderIdempotencyKey({ route_date: row.dateKey, original_time: time, original_message: messageIdentity(row.message) });
          orders.push({
            idempotency_key, route_key: row.routeKey.trim(), route_date: row.dateKey,
            route_id: row.routeId || null, create_route: row.createRoute,
            occurred_at: `${row.dateKey}T${time}-04:00`,
            customer_name: row.customerName.trim(), address: row.address.trim(),
            source: row.source, original_message: row.message, notes: row.notes.trim() || null,
            items: consolidate(row.items).map(item => ({ product_id: item.product_id, quantity: Number(item.quantity), unit_price: Number(item.unit_price) })),
            payment_amount: Number(row.paymentAmount || 0), payment_method: row.paymentMethod || null,
            payment_reference: row.paymentReference.trim() || null,
            loaned_containers: 0, returned_containers: 0,
          });
        }
        const response = await importWhatsAppHistoricalOrders({ truckId: TRUCK_ID, driverId: DRIVER_ID, orders });
        created += response.created; duplicates += response.duplicates;
        setProcessed(prev => new Set([...prev,...batch.map(rowKey)]));
      }
      setResult({ created, duplicates }); setProgress("");
      setNotice(`Importación automática completada: ${created} ventas nuevas y ${duplicates} ya existentes. Los mensajes incompletos siguen separados. No se modificó inventario ni envases.`);

    } catch (e) {
      const detail = e && typeof e === "object" && "message" in e ? String(e.message) : "Sin detalle del servidor";
      setError(`La importación se detuvo. Ventas nuevas confirmadas: ${created}. Detalle: ${detail}`);
      setProgress("");
    } finally {
      try { await onImported(); }
      catch { setError(prev => prev + " No se pudo actualizar el historial. Recarga antes de reintentar."); }
      setBusy(false);
    }
  }

  const original = (r:ImportRow) => "[" + r.dateKey.split("-").reverse().join("/") + ", " + r.time + "] " + (r.source || "WhatsApp") + ": " + r.message;
  const pending = [...extras.review,...rows.filter(r=>reason(r)||!r.approved).map(r=>(reason(r)||"Sin seleccionar")+"\n"+original(r))];
  function download(name:string, lines:string[]) {
    const link=document.createElement("a");
    link.href=URL.createObjectURL(new Blob([lines.join("\n\n")],{type:"text/plain;charset=utf-8"}));
    link.download=name+".txt";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  }

  return <section className="panel" style={{ marginBottom: 18 }}>
    <div className="panel-heading"><div><h3>Importar pedidos de WhatsApp</h3><p>Une conversaciones de varios días. Las copias exactas se apartan y los posibles gastos se descargan por separado.</p></div>
      {fileName && <button type="button" className="secondary-button" disabled={busy} onClick={() => { setRows([]); setExtras({expenses:[],review:[]}); setFileName(""); setResult(null); }}>Limpiar</button>}
    </div>
    <div className="form-stack">
      <label>Selecciona uno o varios TXT de WhatsApp o un CSV<input multiple type="file" accept=".txt,.csv,text/plain,text/csv" onChange={loadFile} disabled={busy} /></label>
      {fileName && <p className="tiny-note">Archivo: {fileName} · {rows.length} posibles ventas leídas</p>}
      {fileName && <div className="form-stack">
        <span>Descargar mensajes originales · Las ediciones de la pantalla solo se aplican al importar.</span>
        <div>{[["Pedidos seleccionados",validRows.map(original)],["Revisión y copias",pending],["Posibles gastos",extras.expenses]].map(([name,lines])=>
          <button key={String(name)} type="button" className="secondary-button" disabled={!lines.length || busy} onClick={()=>download(String(name),lines as string[])}>{name} ({lines.length})</button>)}</div>
        {pending.length>0 && <details><summary>Ver mensajes apartados y motivos</summary><pre style={{whiteSpace:"pre-wrap"}}>{pending.join("\n\n")}</pre></details>}
      </div>}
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
        <article className="kpi"><span>Separados automáticamente</span><strong>{rows.filter(row => reason(row)).length}</strong></article>
      </div>
      {duplicateKeys.size > 0 && <div className="alert error" style={{ marginTop: 12 }}>Hay mensajes repetidos dentro del CSV ({duplicateKeys.size} grupos). No se importarán hasta quitar la duplicación del archivo.</div>}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 16 }}>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => prepareDate()}>Incluir pedidos completos</button>
        <button type="button" className="primary-button" disabled={busy || validRows.length === 0} onClick={runImport}>{busy ? "Registrando…" : `Importar ${validRows.length} pedidos automáticamente`}</button>
        <span className="tiny-note">Sin confirmación pedido por pedido · máximo 50 por transacción · CAM-01 · Alejandro</span>
      </div>
      <div style={{ display: "grid", gap: 16, marginTop: 16 }}>
        {dateGroups.map(([groupDate, groupRows]) => {
          const groupReady = groupRows.filter(row => validRows.some(v => v.id === row.id)).length;
          const groupApproved = groupRows.filter(row => row.approved && !reason(row)).length;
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
          const duplicate = duplicateKeys.has(rowKey(row));
          const total = row.items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unit_price) || 0), 0);
          const ready = validRows.some(v => v.id === row.id);
          return <details key={row.id} style={{ border: "1px solid #d8dee8", borderRadius: 12, padding: 12, background: ready ? "#f2fbf5" : "#fff" }}>
            <summary style={{ cursor: "pointer", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <b>Venta #{index + 1} · {row.time || "Hora no indicada"}</b>
              <span>{row.customerName || row.firstLine || "Cliente por identificar"}</span>
              <span style={{ marginLeft: "auto", fontWeight: 700 }}>{ready ? "Se importará automáticamente" : `Separado · ${reason(row) || "revisar"}`}</span>
              {matches.length > 0 && <span className="pricing-state">Posible coincidencia: {matches.length}</span>}
              {duplicate && <span className="pricing-state">Duplicado en CSV</span>}
            </summary>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))", gap: 10, marginTop: 14 }}>
              <label>Cliente<input value={row.customerName} onChange={e => update(row.id, { customerName: e.target.value })} /></label>
              <label>Dirección<input value={row.address} onChange={e => update(row.id, { address: e.target.value })} placeholder="Escribe la dirección del pedido" /></label>
              <label>Fecha original<input type="date" value={row.dateKey} onChange={e => update(row.id, { dateKey: e.target.value })} /></label>
              <label>Hora original<input type="time" step="1" value={row.time} onChange={e => update(row.id, { time: e.target.value })} /></label>
              <label>Ruta asignada<input value={row.routeId ? `Ruta existente · ${row.routeId.slice(0, 8)}` : "Ruta histórica de respaldo automática"} readOnly /></label>
            </div>
            <p className="tiny-note" style={{ marginTop: 8 }}>Los pedidos completos se agrupan en una ruta histórica automática cuando no existe una ruta cerrada única. No se crea carga de camión ni cierre de caja.</p>
            {matches.length > 0 && <div className="alert" style={{ marginTop: 10 }}>Posible coincidencia con venta existente: {matches.map(s => `${s.customer_name || "Cliente"} · ${s.address || "Sin dirección"}`).join(" | ")}. Se excluyen las coincidencias de mensaje, fecha y hora.</div>}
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
            {reason(row) && <div className="alert error">{reason(row)}</div>}
            {row.unresolved && <button type="button" className="secondary-button" disabled={busy} onClick={() => update(row.id,{unresolved:""})}>Ya corregí la línea sin identificar</button>}
            {row.writtenTotal != null && row.writtenTotal !== total && <button type="button" className="secondary-button" disabled={busy} onClick={() => update(row.id,{writtenTotal:undefined})}>Usar el total calculado en lugar del escrito</button>}
            <label><input type="checkbox" checked={row.approved} disabled={busy || seenBefore(history,row)} onChange={e => update(row.id,{approved:e.target.checked})}/> Incluir si está completo</label>
          </details>;
        })}
            </div>
          </section>;
        })}
      </div>
    </>}
  </section>;
}
