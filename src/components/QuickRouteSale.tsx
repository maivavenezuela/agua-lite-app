/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCLP } from "@/lib/region";

type Row = Record<string, any>;
type SaleLine = { product_id: string; quantity: string; unit_price: string };
const supabase = createClient();
const money = formatCLP;

export default function QuickRouteSale({ routeId, onSaved }: { routeId: string; onSaved: () => Promise<void> }) {
  const [products,setProducts]=useState<Row[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [customerName,setCustomerName]=useState("");
  const [address,setAddress]=useState("");
  const [raw,setRaw]=useState("");
  const [lines,setLines]=useState<SaleLine[]>([{product_id:"",quantity:"1",unit_price:""}]);
  const [loaned,setLoaned]=useState("0");
  const [returned,setReturned]=useState("0");
  const [paymentAmount,setPaymentAmount]=useState("");
  const [paymentMethod,setPaymentMethod]=useState<"cash"|"bank_transfer">("cash");
  const [reference,setReference]=useState("");
  const [notes,setNotes]=useState("");

  useEffect(()=>{let active=true;(async()=>{const {data,error:e}=await supabase.from("al_products").select("id,sku,name,unit").eq("active",true).order("name");if(e)throw e;if(active)setProducts(data||[]);})().catch(e=>{if(active)setError(e.message||"No se pudo cargar el catálogo");}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[]);
  const total=useMemo(()=>lines.reduce((s,l)=>s+Math.max(0,Number(l.quantity)||0)*Math.max(0,Number(l.unit_price)||0),0),[lines]);
  const due=Math.max(0,total-Math.max(0,Number(paymentAmount)||0));
  function setLine(index:number,patch:Partial<SaleLine>){setLines(current=>current.map((line,i)=>i===index?{...line,...patch}:line));}
  function parseMessage(){
    setError("");setNotice("");
    const source=raw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(!source.length){setError("Pega primero el mensaje de la venta.");return;}
    const bySku=new Map(products.map(p=>[p.sku,p]));
    const found:SaleLine[]=[];
    const productRegex=/(\d+)\s*(lts?|rec(?:arga)?|bid(?:ones?)?)\s*(20|10|5)\s*(?:l|lt|lts)?\s*x\s*\$?\s*([\d.]+)/ig;
    for(const line of source){
      let match:RegExpExecArray|null;
      while((match=productRegex.exec(line))!==null){
        const qty=Number(match[1]),kind=match[2].toLowerCase(),size=match[3],price=Number(match[4].replace(/\./g,""));
        const sku=kind.startsWith("bid")?"ENV-"+size: size==="20"?"AG-REC-20":size==="10"?( /desechable|descartable/i.test(line)?"AG-DES-10":"AG-REC-10"):"AG-DES-05";
        const product=bySku.get(sku);
        if(product&&qty>0&&price>=0)found.push({product_id:product.id,quantity:String(qty),unit_price:String(price)});
      }
    }
    if(!found.length){setError("No detecté productos. Usa formatos como: 11 Lts 20 x1000 o 2 bid 20lt x2500.");return;}
    if(!customerName.trim())setCustomerName(source[0]);
    if(!address.trim()){
      const candidate=source.slice(1).find(line=>!/(\d+)\s*(?:lts?|rec(?:arga)?|bid(?:ones?)?)\s*(20|10|5)\s*(?:l|lt|lts)?\s*x\s*\$?\s*([\d.]+)/i.test(line)&&!/\b(efectivo|transferencia|pago|prestado|emprestado|regreso|regres[oó])\b/i.test(line));
      if(candidate&&!/^(\d+)\s*(lts?|rec|bid)/i.test(candidate))setAddress(candidate);
    }
    setLines(found);
    const loanMatch=raw.match(/(?:entreg[oó]|prest[oó])\s+(\d+)\s+bid(?:ones?)?\s+(?:emprestados?|prestados?)/i);
    const returnMatch=raw.match(/(?:regres[oó]|devolvi[oó])\s+(\d+)\s+bid(?:ones?)?\s+prestados?/i);
    if(loanMatch)setLoaned(loanMatch[1]);
    if(returnMatch)setReturned(returnMatch[1]);
    const method=/transferencia/i.test(raw)?"bank_transfer":/efectivo/i.test(raw)?"cash":null;
    const amountMatch=raw.match(/([\d.]+)\s*(?:pago\s*)?(?:en\s*)?(efectivo|transferencia)/i);
    const calculated=found.reduce((s,l)=>s+Number(l.quantity)*Number(l.unit_price),0);
    if(method){setPaymentMethod(method);setPaymentAmount(amountMatch?String(Number(amountMatch[1].replace(/\./g,""))):String(calculated));}
    setNotice("Mensaje interpretado. Revisa cliente, dirección, cantidades, precios y pago antes de guardar. En líneas de 10 L, confirma si corresponde recarga o desechable.");
  }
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
        p_route_id:routeId,p_customer_id:null,p_customer_name:customerName.trim(),p_address:address.trim(),
        p_items:valid.map(l=>({product_id:l.product_id,quantity:Number(l.quantity),unit_price:Number(l.unit_price)})),
        p_loaned_containers:Number(loaned||0),p_returned_containers:Number(returned||0),
        p_payment_amount:amount,p_payment_method:paymentMethod,p_payment_reference:reference.trim()||null,
        p_notes:notes.trim()||null,p_idempotency_key:crypto.randomUUID()
      });
      if(e)throw e;
      setNotice(data?.payment_status==="pending_confirmation"?"Venta guardada. La transferencia quedó pendiente de confirmación administrativa.":data?.payment_status==="credit"?"Venta guardada como crédito pendiente.":"Venta guardada y cobro en efectivo registrado.");
      setCustomerName("");setAddress("");setRaw("");setLines([{product_id:"",quantity:"1",unit_price:""}]);setLoaned("0");setReturned("0");setPaymentAmount("");setReference("");setNotes("");
      await onSaved();
    }catch(e:any){setError(e.message||"No se pudo guardar la venta.");}
    finally{setBusy(false);}
  }
  return <section className="driver-panel quick-sale-panel" id="quick-route-sale">
    <div className="driver-section-head"><div><h2>＋ Venta rápida en ruta</h2><p>Registra una venta de minimarket o cliente sin crear un pedido</p></div><span className="driver-route-active">Sin pedido previo</span></div>
    {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
    {loading?<p className="driver-hint">Cargando productos…</p>:<form className="driver-form" onSubmit={submit}>
      <label className="driver-label">Pegar mensaje de la venta<textarea rows={5} value={raw} onChange={e=>setRaw(e.target.value)} placeholder={"MiniM Calipso\n11 Lts 20 x1000\n4 Lts10 x1500\nEntregó 5 bidones emprestado\n17000 pago efectivo"}/></label>
      <button type="button" className="secondary-button" onClick={parseMessage}>Interpretar mensaje</button>
      <div className="quick-sale-two">
        <label className="driver-label">Nombre del minimarket / cliente<input required value={customerName} onChange={e=>setCustomerName(e.target.value)} placeholder="MiniM Calipso"/></label>
        <label className="driver-label">Dirección<input required value={address} onChange={e=>setAddress(e.target.value)} placeholder="Calle y número, comuna"/></label>
      </div>
      <h3>Productos y precios</h3>
      {lines.map((line,index)=><div className="quick-sale-line" key={index}>
        <label className="driver-label">Producto<select required value={line.product_id} onChange={e=>setLine(index,{product_id:e.target.value})}><option value="">Seleccionar producto</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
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
    </form>}
  </section>;
}
