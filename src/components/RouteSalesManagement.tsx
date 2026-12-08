/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase RPC payloads are validated by the database. */
"use client";

import { useCallback,useEffect,useMemo,useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCLP,formatChileDate,formatChileDateTime } from "@/lib/region";

type Row=Record<string,any>;
const supabase=createClient();
const money=formatCLP;

export default function RouteSalesManagement(){
 const [sales,setSales]=useState<Row[]>([]);
 const [loading,setLoading]=useState(true);
 const [busyId,setBusyId]=useState("");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [search,setSearch]=useState("");
 const [status,setStatus]=useState("all");
 const [routeFilter,setRouteFilter]=useState("all");
 const load=useCallback(async()=>{
  const {data,error:e}=await supabase.rpc("al_admin_route_sales");
  if(e)throw e;
  setSales(Array.isArray(data)?data:[]);
  setLoading(false);
 },[]);
 useEffect(()=>{load().catch(e=>{setError(e.message||"No se pudo cargar el historial de ventas.");setLoading(false);});},[load]);
 const routeOptions=useMemo(()=>{const unique=new Map<string,Row>();for(const sale of sales)unique.set(sale.route_id,sale);return Array.from(unique.values());},[sales]);
 const filtered=useMemo(()=>sales.filter(s=>{
  const haystack=[s.customer_name,s.address,s.truck_label,s.driver_name,s.helper_name].join(" ").toLowerCase();
  const matches=haystack.includes(search.toLowerCase());
  const pending=(s.payments||[]).some((p:Row)=>p.status==="pending");
  return matches&&(routeFilter==="all"||s.route_id===routeFilter)&&(status==="all"||(status==="pending"&&pending)||(status==="confirmed"&&!pending));
 }),[sales,search,status,routeFilter]);
 const totals=useMemo(()=>sales.reduce((a,s)=>{
  const confirmed=(s.payments||[]).filter((p:Row)=>p.status==="confirmed").reduce((n:number,p:Row)=>n+Number(p.amount||0),0);
  const pending=(s.payments||[]).filter((p:Row)=>p.status==="pending").reduce((n:number,p:Row)=>n+Number(p.amount||0),0);
  a.sales+=Number(s.total||0);a.confirmed+=confirmed;a.pending+=pending;a.credit+=Math.max(0,Number(s.total||0)-confirmed-pending);return a;
 },{sales:0,confirmed:0,pending:0,credit:0}),[sales]);
 async function confirm(id:string){
  setBusyId(id);setError("");setNotice("");
  try{
   const {error:e}=await supabase.rpc("al_admin_confirm_route_sale_payment",{p_payment_id:id});
   if(e)throw e;
   setNotice("Transferencia confirmada. El pago ya se refleja en caja y en la cuenta del cliente.");
   await load();
  }catch(e:any){setError(e.message||"No se pudo confirmar la transferencia.");}
  finally{setBusyId("");}
 }
 if(loading)return <section className="panel"><div className="empty-state">Cargando historial de ventas de ruta…</div></section>;
 return <div className="stack-column route-sales-admin">
  {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
  <div className="kpi-grid">
   <article className="kpi"><span>Ventas directas</span><strong>{money(totals.sales)}</strong><small>{sales.length} registros en rutas</small></article>
   <article className="kpi"><span>Pagos confirmados</span><strong>{money(totals.confirmed)}</strong><small>Efectivo y transferencias validadas</small></article>
   <article className="kpi"><span>Transferencias pendientes</span><strong>{money(totals.pending)}</strong><small>No ingresan a caja hasta confirmar</small></article>
   <article className="kpi"><span>Crédito pendiente</span><strong>{money(totals.credit)}</strong><small>Saldo no pagado ni pendiente de validar</small></article>
  </div>
  <section className="panel">
   <div className="panel-heading"><div><h3>Historial de ventas por ruta</h3><p>Ventas sin pedido previo, asociadas al camión, conductor, ayudante y recorrido</p></div><button className="secondary-button" onClick={()=>{setLoading(true);load().catch(e=>{setError(e.message);setLoading(false);});}}>Actualizar</button></div>
   <div className="route-sales-filters">
    <label>Buscar<input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Cliente, dirección, camión o trabajador"/></label>
    <label>Ruta<select value={routeFilter} onChange={e=>setRouteFilter(e.target.value)}><option value="all">Todas las rutas</option>{routeOptions.map(s=><option key={s.route_id} value={s.route_id}>{s.truck_label} · {formatChileDate(s.route_date)} · {s.driver_name||"Conductor"}</option>)}</select></label>
    <label>Estado de transferencia<select value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Todas las ventas</option><option value="pending">Con transferencia pendiente</option><option value="confirmed">Sin transferencias pendientes</option></select></label>
   </div>
   {!filtered.length?<div className="empty-state">No hay ventas directas que coincidan con el filtro.</div>:<div className="route-sales-list">
    {filtered.map(s=>{
     const payments:Row[]=s.payments||[];
     const confirmed=payments.filter(p=>p.status==="confirmed").reduce((n,p)=>n+Number(p.amount||0),0);
     const pending=payments.filter(p=>p.status==="pending").reduce((n,p)=>n+Number(p.amount||0),0);
     const credit=Math.max(0,Number(s.total||0)-confirmed-pending);
     return <article className="route-sale-card" key={s.id}>
      <div className="route-sale-card-head"><div><span className="eyebrow">{formatChileDateTime(s.created_at)} · {s.truck_label||"Camión"}</span><h4>{s.customer_name}</h4><p>{s.address||"Sin dirección"} · Ruta {formatChileDate(s.route_date)}</p></div><strong>{money(Number(s.total||0))}</strong></div>
      <div className="route-sale-meta"><span>Conductor: {s.driver_name||"—"}</span><span>Ayudante: {s.helper_name||"—"}</span><span>Bidones prestados: {Number(s.loaned_containers||0)}</span><span>Bidones devueltos: {Number(s.returned_containers||0)}</span></div>
      <div className="route-sale-items">{(s.items||[]).map((item:Row,i:number)=><div key={i}><span>{item.quantity} × {item.product_name} ({money(Number(item.unit_price||0))})</span><b>{money(Number(item.line_total||0))}</b></div>)}</div>
      <div className="route-sale-balances"><div><small>Confirmado</small><b>{money(confirmed)}</b></div><div><small>Transferencia pendiente</small><b>{money(pending)}</b></div><div><small>Crédito</small><b>{money(credit)}</b></div></div>
      {payments.length>0&&<div className="route-sale-payments">{payments.map((p:Row)=><div className="route-sale-payment" key={p.id}>
       <div><b>{money(Number(p.amount||0))} · {p.method==="cash"?"Efectivo":"Transferencia"}</b><small>{p.reference?"Referencia: "+p.reference:"Sin referencia"} · {formatChileDateTime(p.created_at)}</small></div>
       {p.status==="pending"?<button className="primary-button" disabled={busyId===p.id} onClick={()=>confirm(p.id)}>{busyId===p.id?"Confirmando…":"Confirmar transferencia"}</button>:<span className="pricing-state active">Confirmado</span>}
      </div>)}</div>}
      {s.notes&&<p className="route-sale-notes">Nota: {s.notes}</p>}
     </article>;
    })}
   </div>}
  </section>
 </div>;
}
