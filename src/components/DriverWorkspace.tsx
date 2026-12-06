/* eslint-disable @typescript-eslint/no-explicit-any -- RPC payloads are typed by the database contract. */
"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCLP, formatChileDate, chilePhoneHref } from "@/lib/region";

type AnyRow = Record<string, any>;
const supabase = createClient();
const moneyCLP = formatCLP;
const dateCL = (value?: string | null) => value ? formatChileDate(value) : "Hoy";
const statusLabel: Record<string,string> = { planned:"Planificada", loading:"En carga", on_route:"En ruta", closed:"Cerrada", pending:"Pendiente", assigned:"Asignado", partially_delivered:"Entrega parcial", delivered:"Entregado", not_delivered:"No entregado", cancelled:"Anulado" };

export default function DriverWorkspace({ user, roles, onSignOut }: { user: AnyRow; roles: string[]; onSignOut: () => void }) {
  const [workspace, setWorkspace] = useState<AnyRow>({ routes: [], container_types: [], expense_categories: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [routeIndex, setRouteIndex] = useState(0);
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [lineValues, setLineValues] = useState<Record<string,{delivered:string;failed:string}>>({});
  const [containerValues, setContainerValues] = useState<Record<string,{full:string;empty:string;damaged:string}>>({});
  const [paymentAmount, setPaymentAmount] = useState("");
  const [declaredCash, setDeclaredCash] = useState("");
  const [closingNotes, setClosingNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [debtAmount, setDebtAmount] = useState("");
  const [debtMethod, setDebtMethod] = useState("cash");
  const [debtReference, setDebtReference] = useState("");
  const [expenseCategory, setExpenseCategory] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDescription, setExpenseDescription] = useState("");
  const [expenseMethod, setExpenseMethod] = useState("cash");

  const loadWorkspace = useCallback(async () => {
    const { data, error: rpcError } = await supabase.rpc("al_driver_workspace");
    if (rpcError) throw rpcError;
    setWorkspace(data || { routes: [], container_types: [], expense_categories: [] });
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    loadWorkspace().catch((e: AnyRow) => { if (active) { setError(e.message || "No se pudo cargar tu ruta."); setLoading(false); } });
    return () => { active = false; };
  }, [loadWorkspace]);

  const routes: AnyRow[] = workspace.routes || [];
  const route = routes[routeIndex];
  const stops: AnyRow[] = useMemo(() => route?.stops || [], [route]);
  const stop = stops.find((s: AnyRow) => s.id === selectedOrderId) || stops.find((s: AnyRow) => !["delivered","not_delivered","cancelled"].includes(s.status)) || stops[0];
  const isDriver = roles.includes("driver");
  const completedStops = stops.filter((s:AnyRow)=>["delivered","partially_delivered","not_delivered"].includes(s.status)).length;
  const pendingStops = stops.filter((s:AnyRow)=>!["delivered","partially_delivered","not_delivered","cancelled"].includes(s.status)).length;
  const progress = stops.length ? Math.round((completedStops / stops.length) * 100) : 0;
  const deliveredValue = useMemo(() => (stop?.items || []).reduce((sum: number, item: AnyRow) => sum + Number(lineValues[item.order_item_id]?.delivered || 0) * Number(item.unit_price || 0), 0), [stop, lineValues]);

  useEffect(() => {
    if (!route) return;
    const next = stops.find((s: AnyRow) => !["delivered","not_delivered","cancelled"].includes(s.status)) || stops[0];
    setSelectedOrderId(next?.id || "");
  }, [route, stops]);

  useEffect(() => {
    if (!stop) return;
    const nextLines: Record<string,{delivered:string;failed:string}> = {};
    for (const item of stop.items || []) {
      const remaining = Math.max(0, Number(item.quantity || 0) - Number(item.already_delivered || 0));
      nextLines[item.order_item_id] = { delivered: String(remaining), failed: "0" };
    }
    setLineValues(nextLines);
    setContainerValues({});
    setPaymentAmount("");
    setPaymentMethod("cash");
    setDeliveryNotes("");
    setDebtAmount("");
    setDebtMethod("cash");
    setDebtReference("");
  }, [stop]);

  async function runAction(action: () => Promise<void>, success: string) {
    setBusy(true); setError(""); setNotice("");
    try { await action(); setNotice(success); }
    catch (e: unknown) { setError(e instanceof Error ? e.message : "No se pudo completar la operación."); }
    finally { setBusy(false); }
  }

  async function setRouteStatus(nextStatus: "on_route" | "closed") {
    await runAction(async () => {
      if (nextStatus === "closed") {
        const { error: rpcError } = await supabase.rpc("al_driver_close_route", {
          p_route_id: route.id,
          p_declared_cash: Number(declaredCash),
          p_notes: closingNotes.trim() || null
        });
        if (rpcError) throw rpcError;
      } else {
        const { error: rpcError } = await supabase.rpc("al_driver_set_route_status", { p_route_id: route.id, p_status: nextStatus });
        if (rpcError) throw rpcError;
      }
      await loadWorkspace();
    }, nextStatus === "on_route" ? "Jornada iniciada. ¡Buen reparto!" : "Ruta cerrada. Regresa a planta para entregar el camión y la recaudación.");
  }

  async function submitDelivery(event: FormEvent) {
    event.preventDefault();
    if (!route || !stop) return;
    const items = (stop.items || []).map((item: AnyRow) => ({
      order_item_id: item.order_item_id,
      quantity_delivered: Number(lineValues[item.order_item_id]?.delivered || 0),
      quantity_failed: Number(lineValues[item.order_item_id]?.failed || 0)
    })).filter((item: AnyRow) => item.quantity_delivered + item.quantity_failed > 0);
    if (!items.length) { setError("Registra unidades entregadas o no entregadas antes de guardar."); return; }
    const containers = (workspace.container_types || []).map((type: AnyRow) => ({
      container_type_id: type.id,
      full_delivered: Number(containerValues[type.id]?.full || 0),
      empty_collected: Number(containerValues[type.id]?.empty || 0),
      damaged_collected: Number(containerValues[type.id]?.damaged || 0)
    })).filter((item: AnyRow) => item.full_delivered + item.empty_collected + item.damaged_collected > 0);
    const payments = Number(paymentAmount) > 0 ? [{ amount: Number(paymentAmount), method: paymentMethod, reference: null }] : [];
    await runAction(async () => {
      const { error: rpcError } = await supabase.rpc("al_register_delivery", {
        p_order_id: stop.id,
        p_truck_id: route.truck.id,
        p_items: items,
        p_containers: containers,
        p_payments: payments,
        p_notes: deliveryNotes.trim() || null,
        p_idempotency_key: crypto.randomUUID()
      });
      if (rpcError) throw rpcError;
      await loadWorkspace();
    }, "Entrega registrada correctamente.");
  }

  async function submitOldDebt(event: FormEvent) {
    event.preventDefault();
    if (!route || !stop || Number(debtAmount) <= 0) return;
    await runAction(async () => {
      const { error: rpcError } = await supabase.rpc("al_record_customer_payment", {
        p_customer_id: stop.customer.id,
        p_amount: Number(debtAmount),
        p_method: debtMethod,
        p_truck_id: route.truck.id,
        p_reference: debtReference.trim() || null,
        p_notes: "Abono de deuda anterior desde ruta",
        p_idempotency_key: crypto.randomUUID()
      });
      if (rpcError) throw rpcError;
      setDebtAmount(""); setDebtReference("");
      await loadWorkspace();
    }, "Abono de deuda anterior registrado.");
  }

  async function submitExpense(event: FormEvent) {
    event.preventDefault();
    if (!route || Number(expenseAmount) <= 0) return;
    await runAction(async () => {
      const { error: rpcError } = await supabase.rpc("al_record_expense", {
        p_category_id: expenseCategory,
        p_amount: Number(expenseAmount),
        p_description: expenseDescription.trim(),
        p_truck_id: route.truck.id,
        p_payment_method: expenseMethod,
        p_paid: true,
        p_expense_date: new Date().toISOString(),
        p_idempotency_key: crypto.randomUUID()
      });
      if (rpcError) throw rpcError;
      setExpenseAmount(""); setExpenseDescription("");
    }, "Gasto del camión registrado.");
  }

  if (loading) return <main className="driver-loading"><div className="loader"/><p>Preparando tu jornada…</p></main>;

  if (!routes.length) return <main className="driver-shell">
    <header className="driver-top"><div className="brand-mark">AGUA<span>LITE</span></div><button className="driver-logout" onClick={onSignOut}>Salir</button></header>
    <section className="driver-empty">
      {notice && <div className="alert success">{notice}</div>}{error && <div className="alert error">{error}</div>}
      <div className="driver-empty-icon">🚚</div><p className="eyebrow">PANEL DE REPARTO · CHILE</p>
      <h1>Hola, {user.user_metadata?.full_name?.trim() || "Equipo Agua Lite"}</h1>
      <h2>Hoy todavía no tienes una ruta asignada</h2>
      <p>Cuando despacho te asigne un camión y una ruta para Santiago, aparecerán aquí tus pedidos, direcciones y entregas.</p>
      {error && <div className="alert error">{error}</div>}
      <button className="secondary-button" onClick={() => { setLoading(true); loadWorkspace().catch((e:AnyRow)=>{setError(e.message);setLoading(false);}); }}>Actualizar ruta</button>
    </section>
  </main>;

  return <main className="driver-shell">
    <header className="driver-top"><div><div className="brand-mark">AGUA<span>LITE</span></div><p className="driver-subtitle">REPARTO · SANTIAGO DE CHILE</p></div><div className="driver-account"><span>{user.user_metadata?.full_name?.trim() || "Equipo Agua Lite"}</span><button className="driver-logout" onClick={onSignOut}>Salir</button></div></header>
    {error && <div className="alert error">{error}</div>}{notice && <div className="alert success">{notice}</div>}
    <section className="driver-hero driver-home-hero">
      <div className="driver-home-copy">
        <p className="eyebrow">INICIO DEL CONDUCTOR · {dateCL(route.route_date)}</p>
        <h1>Hola, {user.user_metadata?.full_name?.trim()?.split(" ")[0] || (isDriver ? "conductor" : "equipo")} 👋</h1>
        <p>Esta es tu jornada. Revisa tu ruta y registra cada entrega desde aquí.</p>
        <div className="driver-home-meta"><span>🚚 {route.truck.label}</span><span>{route.truck.plate || route.truck.code}</span><span>{isDriver ? "Conductor" : "Ayudante"}</span></div>
      </div>
      <div className="driver-home-status">
        <span className={"driver-route-state " + route.status}>{statusLabel[route.status] || route.status}</span>
        {route.status !== "on_route" && route.status !== "closed" ? <button className="driver-start-button" disabled={busy} onClick={()=>setRouteStatus("on_route")}>{busy ? "Iniciando…" : "Iniciar recorrido →"}</button> : route.status === "on_route" ? <a className="driver-start-button" href="#driver-route">Continuar recorrido →</a> : <span className="driver-closed-note">Jornada finalizada</span>}
      </div>
    </section>
    <div className="driver-stats driver-home-stats">
      <article><span>Paradas asignadas</span><strong>{stops.length}</strong><small>En tu ruta de hoy</small></article>
      <article><span>Visitadas</span><strong>{completedStops}</strong><small>Entregas registradas</small></article>
      <article><span>Por visitar</span><strong>{pendingStops}</strong><small>Clientes pendientes</small></article>
    </div>
    <section className="driver-home-progress">
      <div><b>Progreso de tu ruta</b><strong>{progress}%</strong></div>
      <div className="driver-progress-track"><span style={{width: progress + "%"}}/></div>
      <nav aria-label="Accesos rápidos" className="driver-quick-links">
        <a href="#driver-route"><span>🧭</span> Mi ruta</a>
        <a href="#driver-delivery"><span>📦</span> Entregas</a>
        <a href="#driver-stock"><span>🚰</span> Mi carga</a>
        <a href="#driver-expenses"><span>🧾</span> Gastos</a>
      </nav>
    </section>
    <section className="driver-panel" id="driver-route">
      <div className="driver-section-head"><div><h2>Mi ruta</h2><p>Clientes y pedidos asignados</p></div>{route.status !== "on_route" ? <button className="primary-button" disabled={busy} onClick={()=>setRouteStatus("on_route")}>Iniciar recorrido</button> : <span className="driver-route-active">Recorrido activo</span>}</div>
      {routes.length > 1 && <label className="driver-label">Otra ruta asignada<select value={String(routeIndex)} onChange={e=>setRouteIndex(Number(e.target.value))}>{routes.map((r:AnyRow,i:number)=><option key={r.id} value={i}>{dateCL(r.route_date)} · {r.truck.label}</option>)}</select></label>}
      <div className="driver-stop-list">{stops.map((s:AnyRow,i:number)=><button key={s.id} className={"driver-stop " + (stop?.id===s.id?"selected":"")} onClick={()=>setSelectedOrderId(s.id)}><span className="driver-stop-number">{i+1}</span><span className="driver-stop-main"><b>{s.customer.name}</b><small>Pedido #{s.order_number} · {s.address?.commune || "Santiago"}</small></span><span className={"driver-stop-status " + s.status}>{statusLabel[s.status] || s.status}</span></button>)}</div>
    </section>
    {route.status === "on_route" && !stops.some((s:AnyRow)=>["pending","assigned","on_route"].includes(s.status)) && <section className="driver-panel driver-closing-panel">
      <div className="driver-section-head"><div><h2>Cierre de caja del camión</h2><p>Cuadra el efectivo recaudado antes de regresar a planta</p></div></div>
      <div className="driver-cash-summary">
        <div><span>Efectivo recibido</span><b>{moneyCLP(Number(route.cash_summary?.cash_received || 0))}</b></div>
        <div><span>Gastos en efectivo</span><b>{moneyCLP(Number(route.cash_summary?.cash_expenses || 0))}</b></div>
        <div><span>Transferencias recibidas</span><b>{moneyCLP(Number(route.cash_summary?.transfer_received || 0))}</b></div>
        <div><span>Efectivo esperado</span><b>{moneyCLP(Number(route.cash_summary?.expected_cash || 0))}</b></div>
      </div>
      <form className="driver-form" onSubmit={(e)=>{e.preventDefault();setRouteStatus("closed");}}>
        <label className="driver-label">Efectivo contado y declarado (CLP)<input required type="number" min="0" step="1" value={declaredCash} onChange={e=>setDeclaredCash(e.target.value)} placeholder="Ingresa el efectivo que entregas"/></label>
        <label className="driver-label">Observaciones del cierre<textarea value={closingNotes} onChange={e=>setClosingNotes(e.target.value)} placeholder="Diferencias, comprobantes o comentarios…"/></label>
        <button className="primary-button driver-submit" disabled={busy || declaredCash === ""}>{busy?"Enviando cierre…":"Enviar cierre de caja y finalizar ruta"}</button>
        <p className="tiny-note">El sistema guardará el efectivo esperado, el declarado y la diferencia para revisión de administración. El camión quedará pendiente de recepción en planta.</p>
      </form>
    </section>}
    {stop && <section className="driver-panel" id="driver-delivery">
      <div className="driver-section-head"><div><p className="eyebrow">PARADA {stop.route_order}</p><h2>{stop.customer.name}</h2><p>Pedido #{stop.order_number} · {stop.customer.customer_type}</p></div><strong className="driver-order-total">{moneyCLP(stop.total)}</strong></div>
      <div className="driver-contact">
        <div><b>Dirección</b><span>{stop.address?.address || "Dirección no registrada"}{stop.address?.commune ? ", " + stop.address.commune : ""}</span>{stop.address?.reference && <small>Referencia: {stop.address.reference}</small>}</div>
        <div className="driver-actions">{stop.customer.phone && <a href={chilePhoneHref(stop.customer.phone)}>Llamar</a>}{stop.address && <a target="_blank" rel="noreferrer" href={stop.address.latitude && stop.address.longitude ? "https://www.google.com/maps/dir/?api=1&destination="+stop.address.latitude+","+stop.address.longitude : "https://www.google.com/maps/search/?api=1&query="+encodeURIComponent([stop.address.address,stop.address.commune,"Chile"].filter(Boolean).join(", "))}>Cómo llegar</a>}</div>
      </div>
      {route.status === "on_route" && !["delivered","not_delivered","cancelled"].includes(stop.status) ? <form className="driver-form" onSubmit={submitDelivery}>
        <h3>Registrar productos</h3>
        {(stop.items || []).map((item:AnyRow)=><div className="driver-item-row" key={item.order_item_id}><div><b>{item.product_name}</b><small>{item.sku} · Solicitado: {item.quantity} · Pendiente: {Math.max(0,item.quantity-item.already_delivered)} · {moneyCLP(item.unit_price)} c/u</small></div><label>Entregadas<input type="number" min="0" max={Math.max(0,item.quantity-item.already_delivered)} step="1" value={lineValues[item.order_item_id]?.delivered ?? "0"} onChange={e=>setLineValues({...lineValues,[item.order_item_id]:{...lineValues[item.order_item_id],delivered:e.target.value}})}/></label><label>No entregadas<input type="number" min="0" max={Math.max(0,item.quantity-item.already_delivered)} step="1" value={lineValues[item.order_item_id]?.failed ?? "0"} onChange={e=>setLineValues({...lineValues,[item.order_item_id]:{...lineValues[item.order_item_id],failed:e.target.value}})}/></label></div>)}
        <h3>Envases retornables</h3>
        <p className="driver-hint">Registra botellones llenos entregados, vacíos recibidos y dañados que retiras del cliente.</p>
        {(workspace.container_types || []).map((type:AnyRow)=><div className="driver-container-row" key={type.id}><b>{type.name}</b><label>Llenos entregados<input type="number" min="0" step="1" value={containerValues[type.id]?.full ?? "0"} onChange={e=>setContainerValues({...containerValues,[type.id]:{...containerValues[type.id],full:e.target.value}})}/></label><label>Vacíos recibidos<input type="number" min="0" step="1" value={containerValues[type.id]?.empty ?? "0"} onChange={e=>setContainerValues({...containerValues,[type.id]:{...containerValues[type.id],empty:e.target.value}})}/></label><label>Dañados recibidos<input type="number" min="0" step="1" value={containerValues[type.id]?.damaged ?? "0"} onChange={e=>setContainerValues({...containerValues,[type.id]:{...containerValues[type.id],damaged:e.target.value}})}/></label></div>)}
        <h3>Cobro de esta entrega</h3>
        <div className="driver-payment-row"><label>Valor entregado estimado<strong>{moneyCLP(deliveredValue)}</strong></label><label>Abono recibido (CLP)<input type="number" min="0" step="1" value={paymentAmount} onChange={e=>setPaymentAmount(e.target.value)} placeholder="0"/></label><label>Medio de pago<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option value="cash">Efectivo</option><option value="bank_transfer">Transferencia</option><option value="other">Otro</option></select></label></div>
        <label className="driver-label">Observaciones o motivo de no entrega<textarea value={deliveryNotes} onChange={e=>setDeliveryNotes(e.target.value)} placeholder="Ej.: cliente ausente, pidió reagendar, diferencia de productos…"/></label>
        <button className="primary-button driver-submit" disabled={busy}>{busy?"Guardando…":"Guardar entrega y cobro"}</button>
      </form> : <div className="driver-readonly"><b>Estado de esta parada: {statusLabel[stop.status] || stop.status}</b><span>La parada ya fue registrada o debes iniciar el recorrido para modificarla.</span></div>}
      {Number(stop.customer.balance || 0) > 0 && <form className="driver-debt-form" onSubmit={submitOldDebt}>
        <h3>Deuda anterior del cliente</h3><p>Saldo pendiente: <strong>{moneyCLP(stop.customer.balance)}</strong></p>
        <div className="driver-payment-row"><label>Abono a deuda (CLP)<input type="number" min="1" max={stop.customer.balance} step="1" value={debtAmount} onChange={e=>setDebtAmount(e.target.value)}/></label><label>Medio de pago<select value={debtMethod} onChange={e=>setDebtMethod(e.target.value)}><option value="cash">Efectivo</option><option value="bank_transfer">Transferencia</option><option value="other">Otro</option></select></label><label>Referencia transferencia<input value={debtReference} onChange={e=>setDebtReference(e.target.value)} placeholder="Opcional"/></label></div>
        <button className="secondary-button" disabled={busy || Number(debtAmount)<=0}>Registrar abono anterior</button>
      </form>}
    </section>}
    <section className="driver-panel" id="driver-stock">
      <div className="driver-section-head"><div><h2>Inventario del camión</h2><p>Existencias cargadas para esta ruta</p></div></div>
      <div className="driver-stock-grid">{(route.stock || []).map((item:AnyRow)=><div key={item.product_id}><b>{item.quantity}</b><span>{item.name}</span></div>)}{(route.containers || []).map((item:AnyRow)=><div key={item.container_type_id+item.state}><b>{item.quantity}</b><span>{item.name} · {item.state==="full"?"Llenos":item.state==="empty"?"Vacíos":"Dañados"}</span></div>)}</div>
    </section>
    {route.status === "on_route" && <section className="driver-panel" id="driver-expenses">
      <div className="driver-section-head"><div><h2>Gastos del camión</h2><p>Registra combustible, peajes u otros gastos autorizados en CLP</p></div></div>
      <form className="driver-form" onSubmit={submitExpense}>
        <label className="driver-label">Categoría<select required value={expenseCategory} onChange={e=>setExpenseCategory(e.target.value)}><option value="">Seleccionar categoría</option>{(workspace.expense_categories || []).map((c:AnyRow)=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <div className="driver-payment-row"><label>Monto en CLP<input required type="number" min="1" step="1" value={expenseAmount} onChange={e=>setExpenseAmount(e.target.value)}/></label><label>Medio de pago<select value={expenseMethod} onChange={e=>setExpenseMethod(e.target.value)}><option value="cash">Efectivo</option><option value="bank_transfer">Transferencia</option><option value="other">Otro</option></select></label></div>
        <label className="driver-label">Descripción<input required value={expenseDescription} onChange={e=>setExpenseDescription(e.target.value)} placeholder="Ej.: combustible"/></label>
        <button className="secondary-button" disabled={busy || !expenseCategory}>Registrar gasto</button>
      </form>
    </section>}
    <footer className="driver-footer">Agua Lite · Operación en Chile · Pesos chilenos (CLP) · Hora de Santiago</footer>
  </main>;
}

/* Conductor: inicio de jornada y accesos rápidos */
.driver-home-hero{align-items:stretch;gap:22px;background:linear-gradient(125deg,#082f49 0%,#075985 58%,#0e7490 100%);padding:26px}
.driver-home-copy{min-width:0;flex:1}
.driver-home-copy h1{font-size:29px;line-height:1.15;margin:0 0 8px;letter-spacing:-.05em}
.driver-home-copy>p:not(.eyebrow){font-size:12px;color:#d5edf8;line-height:1.6;margin:0}
.driver-home-meta{display:flex;gap:8px;flex-wrap:wrap;margin-top:18px}
.driver-home-meta span{font-size:10px;font-weight:750;color:#e0f2fe;background:#ffffff18;border:1px solid #ffffff25;border-radius:8px;padding:7px 9px}
.driver-home-status{display:flex;flex-direction:column;align-items:flex-end;justify-content:space-between;gap:14px}
.driver-start-button{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:11px;background:#fff;color:#075985;text-decoration:none;padding:13px 17px;font-size:12px;font-weight:900;white-space:nowrap;box-shadow:0 7px 18px #082f4933}
.driver-start-button:disabled{opacity:.6}
.driver-closed-note{font-size:11px;color:#d1fae5;font-weight:800}
.driver-home-stats article{min-height:112px;align-content:center}
.driver-home-stats article strong{font-size:30px;margin:4px 0}
.driver-home-stats article small{font-size:9px;color:#94a3b8}
.driver-home-progress{background:#fff;border:1px solid #e3eaf0;border-radius:17px;padding:17px 19px;margin:0 0 14px;box-shadow:0 4px 14px #0f172a06}
.driver-home-progress>div:first-child{display:flex;justify-content:space-between;align-items:center;font-size:12px;margin-bottom:10px}
.driver-home-progress>div:first-child strong{color:#0369a1;font-size:13px}
.driver-progress-track{height:8px;background:#eaf2f7;border-radius:20px;overflow:hidden}
.driver-progress-track span{display:block;height:100%;border-radius:20px;background:linear-gradient(90deg,#06b6d4,#0284c7);transition:width .25s ease}
.driver-quick-links{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:14px}
.driver-quick-links a{display:flex;align-items:center;justify-content:center;gap:7px;padding:11px 8px;background:#f5f9fc;border:1px solid #e5edf3;border-radius:10px;text-decoration:none;color:#164e63;font-size:10px;font-weight:850}
.driver-quick-links a:hover{background:#e0f2fe;border-color:#bae6fd}
@media(max-width:650px){
 .driver-home-hero{flex-direction:column;padding:19px;gap:17px}
 .driver-home-copy h1{font-size:24px}
 .driver-home-status{align-items:stretch;flex-direction:row;flex-wrap:wrap}
 .driver-start-button{flex:1}
 .driver-home-stats article{min-height:98px;padding:11px}
 .driver-home-stats article strong{font-size:25px}
 .driver-quick-links{grid-template-columns:repeat(2,minmax(0,1fr))}
 .driver-quick-links a{justify-content:flex-start;padding:12px}
}
