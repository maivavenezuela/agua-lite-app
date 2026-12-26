/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase RPC payloads are validated by the database. */
"use client";

import { useCallback,useEffect,useMemo,useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCLP,formatChileDate,formatChileDateTime } from "@/lib/region";
import WhatsAppOrdersImport from "@/components/WhatsAppOrdersImport";

type Row=Record<string,any>;
type EditLine={product_id:string;quantity:string;unit_price:string};
const supabase=createClient();
const money=formatCLP;

export default function RouteSalesManagement({importer=false}:{importer?:boolean}){
 const [sales,setSales]=useState<Row[]>([]);
 const [products,setProducts]=useState<Row[]>([]);
 const [loading,setLoading]=useState(true);
 const [busyId,setBusyId]=useState("");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [search,setSearch]=useState("");
 const [status,setStatus]=useState("all");
 const [routeFilter,setRouteFilter]=useState("all");
 const [editSale,setEditSale]=useState<Row|null>(null);
 const [editLines,setEditLines]=useState<EditLine[]>([]);
 const [editAddress,setEditAddress]=useState("");
 const [editNotes,setEditNotes]=useState("");
 const [editReason,setEditReason]=useState("");
 const load=useCallback(async()=>{
  const [sr,pr]=await Promise.all([
   supabase.rpc("al_admin_route_sales"),
   supabase.from("al_products").select("id,name,sku").eq("active",true).order("name")
  ]);
  if(sr.error)throw sr.error;
  if(pr.error)throw pr.error;
  setSales(Array.isArray(sr.data)?sr.data:[]);
  setProducts(pr.data||[]);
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
 function startEdit(s:Row){
  setError("");setNotice("");setEditSale(s);
  setEditLines((s.items||[]).map((item:Row)=>({product_id:item.product_id,quantity:String(item.quantity),unit_price:String(item.unit_price)})));
  setEditAddress(s.address||"");setEditNotes(s.notes||"");setEditReason("");
 }
 function patchLine(index:number,patch:Partial<EditLine>){
  setEditLines(current=>current.map((line,i)=>i===index?{...line,...patch}:line));
 }
 const editTotal=editLines.reduce((sum,line)=>sum+(Number(line.quantity)||0)*(Number(line.unit_price)||0),0);
 async function saveCorrection(){
  if(!editSale)return;
  setError("");setNotice("");
  const valid=editLines.filter(line=>line.product_id&&Number(line.quantity)>0&&Number(line.unit_price)>=0);
  if(!valid.length){setError("Agrega al menos un producto válido.");return;}
  if(new Set(valid.map(line=>line.product_id)).size!==valid.length){setError("No repitas productos; combina sus cantidades.");return;}
  if(editReason.trim().length<5){setError("Indica el motivo de la corrección (mínimo 5 caracteres).");return;}
  const paymentTotal=(editSale.payments||[]).filter((p:Row)=>["confirmed","pending"].includes(p.status)).reduce((sum:number,p:Row)=>sum+Number(p.amount||0),0);
  if(editTotal<paymentTotal){setError("El total corregido no puede ser menor que los pagos registrados o transferencias pendientes. Los pagos se conservan.");return;}
  if(!window.confirm("¿Guardar la corrección? Se conservará la venta original en la auditoría. Los pagos, referencias, bidones y cierres no se modificarán."))return;
  setBusyId(editSale.id);
  try{
   const {error:e}=await supabase.rpc("al_admin_correct_route_sale",{
    p_sale_id:editSale.id,
    p_items:valid.map(line=>({product_id:line.product_id,quantity:Number(line.quantity),unit_price:Number(line.unit_price)})),
    p_address:editAddress.trim()||null,p_notes:editNotes.trim()||null,p_reason:editReason.trim()
   });
   if(e)throw e;
   setNotice("Venta corregida. Inventario y saldo del cliente ajustados; pagos, bidones y cierres anteriores quedaron intactos.");
   setEditSale(null);await load();
  }catch(e:any){setError(e.message||"No se pudo corregir la venta.");}
  finally{setBusyId("");}
 }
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
 if(importer) return error ? <div className="alert error">{error}</div> : <WhatsAppOrdersImport sales={sales} products={products as Array<{id:string;name:string;sku:string}>} onImported={load}/>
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
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:12}}>
       <button type="button" className="secondary-button" disabled={!!busyId} onClick={()=>startEdit(s)}>Editar venta</button>
       {!!(s.corrections||[]).length&&<span className="tiny-note">{s.corrections.length} corrección(es) auditada(s)</span>}
      </div>
      {editSale?.id===s.id&&<div style={{marginTop:16,padding:16,border:"1px solid #cbd5e1",borderRadius:12,background:"#f8fafc"}}>
       <h4 style={{margin:"0 0 6px"}}>Corregir venta · {s.customer_name}</h4>
       <p className="tiny-note">Puedes corregir productos, cantidades, precios, dirección y nota. El cliente, los pagos y los bidones quedan vinculados sin cambios. Si hay pagos, el nuevo total no puede quedar por debajo de ellos.</p>
       <label style={{display:"grid",gap:6,marginTop:12,fontSize:12,fontWeight:700}}>Dirección<input value={editAddress} onChange={e=>setEditAddress(e.target.value)}/></label>
       <div style={{display:"grid",gap:10,marginTop:12}}>
        {editLines.map((line,index)=><div key={index} style={{display:"grid",gridTemplateColumns:"minmax(150px,2fr) minmax(70px,.7fr) minmax(100px,1fr) auto",gap:8,alignItems:"end"}}>
         <label style={{display:"grid",gap:5,fontSize:11}}>Producto<select value={line.product_id} onChange={e=>patchLine(index,{product_id:e.target.value})}><option value="">Seleccionar</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
         <label style={{display:"grid",gap:5,fontSize:11}}>Cantidad<input type="number" min="1" step="1" value={line.quantity} onChange={e=>patchLine(index,{quantity:e.target.value})}/></label>
         <label style={{display:"grid",gap:5,fontSize:11}}>Precio unitario<input type="number" min="0" step="1" value={line.unit_price} onChange={e=>patchLine(index,{unit_price:e.target.value})}/></label>
         <button type="button" className="secondary-button" disabled={editLines.length===1} onClick={()=>setEditLines(current=>current.filter((_,i)=>i!==index))}>Quitar</button>
        </div>)}
        <button type="button" className="secondary-button" style={{justifySelf:"start"}} onClick={()=>setEditLines(current=>[...current,{product_id:"",quantity:"1",unit_price:"0"}])}>Agregar producto</button>
       </div>
       <label style={{display:"grid",gap:6,marginTop:12,fontSize:12,fontWeight:700}}>Nota<input value={editNotes} onChange={e=>setEditNotes(e.target.value)}/></label>
       <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:12,fontWeight:800}}>Total corregido <strong>{money(editTotal)}</strong></div>
       <label style={{display:"grid",gap:6,marginTop:12,fontSize:12,fontWeight:700}}>Motivo obligatorio<textarea rows={2} value={editReason} onChange={e=>setEditReason(e.target.value)} placeholder="Ej.: se registró una cantidad incorrecta…"/></label>
       <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:14}}>
        <button type="button" className="primary-button" disabled={!!busyId||editReason.trim().length<5} onClick={saveCorrection}>{busyId===s.id?"Guardando…":"Guardar corrección"}</button>
        <button type="button" className="secondary-button" disabled={!!busyId} onClick={()=>setEditSale(null)}>Cancelar</button>
       </div>
      </div>}
      {!!(s.corrections||[]).length&&<details style={{marginTop:12}}><summary style={{cursor:"pointer",fontSize:12,fontWeight:700}}>Ver historial de correcciones</summary>
       {(s.corrections||[]).map((c:Row)=><div key={c.id} style={{borderTop:"1px solid #e2e8f0",padding:"10px 0",fontSize:12}}>
        <b>{formatChileDateTime(c.created_at)} · {c.corrected_by||"Administración"}</b><p style={{margin:"4px 0"}}>Motivo: {c.reason}</p>
        <small>Total anterior: {money(Number(c.before_data?.total||0))} · Total corregido: {money(Number(c.after_data?.total||0))}</small>
       </div>)}
      </details>}
     </article>;
    })}
   </div>}
  </section>
 </div>;
}
