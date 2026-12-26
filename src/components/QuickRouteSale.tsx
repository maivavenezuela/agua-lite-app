/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCLP } from "@/lib/region";

type Row = Record<string, any>;
type Location = {customer_id:string; name:string; address:string; commune:string|null};
type SaleLine = { product_id: string; quantity: string; unit_price: string };
const supabase = createClient();
const money = formatCLP;

export default function QuickRouteSale({ routeId, truckCode, truckStock, onSaved }: { routeId: string; truckCode: string; truckStock: Row[]; onSaved: () => Promise<void> }) {
  // DriverWorkspace receives this stock from al_driver_workspace(), a SECURITY DEFINER RPC.
  // Do not query al_stock_balances directly here: drivers/helpers may not have table SELECT access.
  // Keep quick sale available without a pre-existing order.
  // Zero-stock products remain visible but cannot be selected.
  const products = useMemo<Row[]>(() => (truckStock || [])
    .map((item: Row): Row => ({
      product_id: String(item.product_id),
      sku: item.sku,
      quantity: Number(item.quantity),
      product_name: String(item.name ?? item.product_name ?? "Producto")
    })), [truckStock]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [customerName,setCustomerName]=useState("");
  const [address,setAddress]=useState("");
  const [selected,setSelected]=useState<Location|null>(null);
  const [query,setQuery]=useState("");
  const [matches,setMatches]=useState<Location[]>([]);
  const [hint,setHint]=useState("");
  function search(value:string){
    setMatches([]);
    setQuery(value);
    setHint(value.trim().length>=2 ? "Buscando…" : "");
  }
  useEffect(()=>{
    if(query.trim().length<2)return;
    let active=true;
    const timer=setTimeout(async()=>{
      const result=await supabase.rpc("al_driver_locations",{p_route_id:routeId,p_query:query.trim()});
      if(!active)return;
      setMatches(result.data || []);
      setHint(result.error?"No se pudo buscar. Puedes ingresar los datos manualmente.":result.data?.length?"":"Sin coincidencias. Puedes ingresar una dirección nueva.");
    },250);
    return ()=>{active=false;clearTimeout(timer);};
  },[query,routeId]);
  const [lines,setLines]=useState<SaleLine[]>([{product_id:"",quantity:"1",unit_price:""}]);
  const [loaned,setLoaned]=useState("0");
  const [returned,setReturned]=useState("0");
  const [paymentAmount,setPaymentAmount]=useState("");
  const [paymentMethod,setPaymentMethod]=useState<"cash"|"bank_transfer">("cash");
  const [reference,setReference]=useState("");
  const [notes,setNotes]=useState("");

  const total=useMemo(()=>lines.reduce((s,l)=>s+Math.max(0,Number(l.quantity)||0)*Math.max(0,Number(l.unit_price)||0),0),[lines]);
  const due=Math.max(0,total-Math.max(0,Number(paymentAmount)||0));
  function setLine(index:number,patch:Partial<SaleLine>){setLines(current=>current.map((line,i)=>i===index?{...line,...patch}:line));}
  async function submit(event:FormEvent){
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try{
      if(!customerName.trim()||!address.trim())throw new Error("Completa el nombre del cliente y su dirección.");
      const valid=lines.filter(l=>l.product_id&&Number(l.quantity)>0&&Number(l.unit_price)>=0);
      if(!valid.length)throw new Error("Agrega al menos un producto.");
      const amount=Number(paymentAmount||0);
      const productIds=valid.map(l=>l.product_id);
      if(new Set(productIds).size!==productIds.length)throw new Error("No repitas el mismo producto en dos líneas; combina las cantidades.");
      if(amount>total)throw new Error("El pago no puede superar el total.");
      const {data,error:e}=await supabase.rpc("al_create_route_sale",{
        p_route_id:routeId,p_customer_id:selected?.customer_id??null,p_customer_name:customerName.trim(),p_address:address.trim(),
        p_items:valid.map(l=>({product_id:l.product_id,quantity:Number(l.quantity),unit_price:Number(l.unit_price)})),
        p_loaned_containers:Number(loaned||0),p_returned_containers:Number(returned||0),
        p_payment_amount:amount,p_payment_method:paymentMethod,p_payment_reference:reference.trim()||null,
        p_notes:notes.trim()||null,p_idempotency_key:crypto.randomUUID()
      });
      if(e)throw e;
      setSelected(null);search("");
      setNotice(data?.payment_status==="pending_confirmation"?"Venta guardada. La transferencia quedó pendiente de confirmación administrativa.":data?.payment_status==="credit"?"Venta guardada como crédito pendiente.":"Venta guardada y cobro en efectivo registrado.");
      setCustomerName("");setAddress("");setLines([{product_id:"",quantity:"1",unit_price:""}]);setLoaned("0");setReturned("0");setPaymentAmount("");setReference("");setNotes("");
      await onSaved();
    }catch(e:any){setError(e.message||"No se pudo guardar la venta.");}
    finally{setBusy(false);}
  }
  return <section className="driver-panel quick-sale-panel" id="quick-route-sale">
    <div className="driver-section-head"><div><h2>＋ Venta rápida en ruta</h2><p>Registra una venta de minimarket o cliente sin crear un pedido</p></div><span className="driver-route-active">Sin pedido previo</span></div>
    {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
    {products.length===0&&<p className="driver-hint">No se recibió el inventario de {truckCode}. Puedes preparar la venta sin pedido previo; para guardarla, el camión debe tener existencias disponibles.</p>}
    <form className="driver-form" onSubmit={submit}>
      <p className="driver-hint">No necesitas crear un pedido previo. Selecciona un producto con existencias en {truckCode}; el inventario se valida nuevamente al guardar.</p>
      <div className="quick-sale-two">
        <label className="driver-label">🔍 Buscar cliente o dirección
          <input required autoComplete="off" value={customerName} disabled={busy}
            onChange={e=>{if(selected)setAddress("");setSelected(null);setCustomerName(e.target.value);search(e.target.value);}}
            onKeyDown={e=>{if(e.key==="Escape")search("");if(e.key==="Enter"&&query)e.preventDefault();}}
            placeholder="Ej. Los Paisas o San Diego"/>
        </label>
        <label className="driver-label">Dirección<input required disabled={busy} value={address} onChange={e=>{setSelected(null);search("");setAddress(e.target.value);}} placeholder="Calle y número, comuna"/></label>
      </div>
      {hint&&<p role="status" className="driver-hint">{hint}</p>}
      {matches.length>0&&<div className="driver-stop-list" style={{maxHeight:300,overflowY:"auto"}} aria-label="Ubicaciones registradas">
        {matches.map((m,i)=><button type="button" disabled={busy} className="driver-stop" key={m.customer_id+i}
          onClick={()=>{setCustomerName(m.name);setAddress(m.address);setSelected(m);search("");}}>
          <span className="driver-stop-main"><b>{m.name}</b><small>{[m.address,m.commune].filter(Boolean).join(", ")}</small></span>
          <span>Elegir</span>
        </button>)}
        <button type="button" className="secondary-button" onClick={()=>search("")}>Continuar manualmente</button>
      </div>}
      {selected&&<p className="driver-hint" role="status">Cliente vinculado · {selected.address} {selected.commune}</p>}
      <h3>Productos y precios</h3>
      {lines.map((line,index)=><div className="quick-sale-line" key={index}>
        <label className="driver-label">Producto<select required value={line.product_id} onChange={e=>setLine(index,{product_id:e.target.value})}><option value="">Seleccionar producto</option>{products.map(p=><option key={p.product_id} value={p.product_id} disabled={Number(p.quantity)<=0}>{p.product_name} · {Number(p.quantity)>0 ? "Disponible: " + p.quantity : "Sin existencias"}</option>)}</select></label>
        <label className="driver-label">Cantidad<input required type="number" min="1" step="1" value={line.quantity} onChange={e=>setLine(index,{quantity:e.target.value})}/></label>
        <label className="driver-label">Precio unitario<input required type="number" min="0" step="1" value={line.unit_price} onChange={e=>setLine(index,{unit_price:e.target.value})} placeholder="CLP"/></label>
        <button type="button" className="cart-remove" onClick={()=>setLines(current=>current.filter((_,i)=>i!==index))}>Quitar</button>
      </div>)}
      <button type="button" className="secondary-button" onClick={()=>setLines(current=>[...current,{product_id:"",quantity:"1",unit_price:""}])}>＋ Agregar producto</button>
      <div className="quick-sale-two">
        <label className="driver-label">Bidones prestados<input type="number" min="0" step="1" value={loaned} onChange={e=>setLoaned(e.target.value)}/></label>
        <label className="driver-label">Bidones prestados devueltos<input type="number" min="0" step="1" value={returned} onChange={e=>setReturned(e.target.value)}/></label>
      </div>
      <h3>Cobro</h3>
      <div className="quick-sale-two">
        <label className="driver-label">Método de pago<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value as "cash"|"bank_transfer")}><option value="cash">Efectivo</option><option value="bank_transfer">Transferencia</option></select></label>
        <label className="driver-label">Monto recibido<input type="number" min="0" max={total} step="1" value={paymentAmount} onChange={e=>setPaymentAmount(e.target.value)} placeholder="0 = queda a crédito"/></label>
      </div>
      {paymentMethod==="bank_transfer"&&Number(paymentAmount)>0&&<label className="driver-label">Referencia de transferencia (opcional)<input value={reference} onChange={e=>setReference(e.target.value)} placeholder="N.º de operación"/></label>}
      <div className="quick-sale-total"><div><span>Total de la venta</span><b>{money(total)}</b></div><div><span>Pago registrado</span><b>{money(Number(paymentAmount||0))}</b></div><div><span>Saldo a crédito</span><b>{money(due)}</b></div></div>
      <label className="driver-label">Observaciones<textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Detalles de la parada…"/></label>
      <button className="primary-button driver-submit" disabled={busy||!lines.some(l=>l.product_id&&Number(l.quantity)>0)||!customerName.trim()||!address.trim()}>{busy?"Guardando venta…":"Guardar venta en esta ruta"}</button>
      <p className="tiny-note">Solo se permiten efectivo y transferencia. La transferencia queda pendiente hasta que administración la confirme. El saldo no pagado queda como crédito del cliente.</p>
    </form>
  </section>;
}
