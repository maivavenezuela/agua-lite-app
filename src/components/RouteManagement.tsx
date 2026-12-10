/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase RPC payloads are validated by database constraints. */
"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCLP, formatChileDate, formatChileDateTime, getChileDateISO } from "@/lib/region";

type AnyRow = Record<string, any>;
const supabase = createClient();
const roleOptions = [
  { code: "driver", label: "Conductor" }, { code: "helper", label: "Ayudante" },
  { code: "dispatch", label: "Despacho" }, { code: "finance", label: "Finanzas" },
  { code: "plant_supervisor", label: "Supervisor de planta" }
];
const protectedStatuses = new Set(["delivered","partially_delivered","not_delivered","cancelled"]);

export default function RouteManagement() {
  const [staff,setStaff]=useState<AnyRow[]>([]);
  const [orders,setOrders]=useState<AnyRow[]>([]);
  const [customers,setCustomers]=useState<AnyRow[]>([]);
  const [trucks,setTrucks]=useState<AnyRow[]>([]);
  const [routes,setRoutes]=useState<AnyRow[]>([]);
  const [routeOrders,setRouteOrders]=useState<AnyRow[]>([]);
  const [deliveryOrderIds,setDeliveryOrderIds]=useState<string[]>([]);
  const [closings,setClosings]=useState<AnyRow[]>([]);
  const [selectedOrders,setSelectedOrders]=useState<string[]>([]);
  const [truckId,setTruckId]=useState("");
  const [driverId,setDriverId]=useState("");
  const [helperId,setHelperId]=useState("");
  const [routeDate,setRouteDate]=useState(getChileDateISO());
  const [notes,setNotes]=useState("");
  const [editRouteId,setEditRouteId]=useState("");
  const [editTruckId,setEditTruckId]=useState("");
  const [editDriverId,setEditDriverId]=useState("");
  const [editHelperId,setEditHelperId]=useState("");
  const [editRouteDate,setEditRouteDate]=useState(getChileDateISO());
  const [editNotes,setEditNotes]=useState("");
  const [editOrderIds,setEditOrderIds]=useState<string[]>([]);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");

  const loadData=useCallback(async()=>{
    const [sr,orr,cr,tr,ror,rr,clr,dr]=await Promise.all([
      supabase.rpc("al_admin_list_staff"),
      supabase.from("al_orders").select("id,order_number,status,total,requested_for,customer_id").in("status",["pending","assigned","partially_delivered","on_route","delivered","not_delivered","cancelled"]).order("requested_for",{ascending:true}).limit(1000),
      supabase.from("al_customers").select("id,name").order("name"),
      supabase.from("al_trucks").select("id,label,code,status,operational").order("code"),
      supabase.from("al_route_orders").select("route_id,order_id,stop_order").order("stop_order"),
      supabase.from("al_routes").select("id,route_date,status,truck_id,driver_id,helper_id,notes,started_at,closed_at,created_at").order("created_at",{ascending:false}).limit(50),
      supabase.from("al_route_closings").select("id,route_id,truck_id,closing_date,expected_cash,declared_cash,cash_difference,status,notes,prepared_by,created_at").order("created_at",{ascending:false}).limit(30),
      supabase.from("al_deliveries").select("order_id").limit(2000)
    ]);
    for(const result of [sr,orr,cr,tr,ror,rr,clr,dr]) if(result.error) throw result.error;
    setStaff(sr.data||[]); setOrders(orr.data||[]); setCustomers(cr.data||[]); setTrucks(tr.data||[]);
    setRouteOrders(ror.data||[]); setRoutes(rr.data||[]); setClosings(clr.data||[]);
    setDeliveryOrderIds((dr.data||[]).map((x:AnyRow)=>x.order_id)); setLoading(false);
  },[]);
  useEffect(()=>{loadData().catch((e:AnyRow)=>{setError(e.message||"No se pudo cargar despacho.");setLoading(false);});},[loadData]);

  const customerName=useMemo(()=>new Map(customers.map(c=>[c.id,c.name])),[customers]);
  const orderById=useMemo(()=>new Map(orders.map(o=>[o.id,o])),[orders]);
  const availableTrucks=trucks.filter(t=>t.operational&&t.status==="available");
  const drivers=staff.filter(s=>(s.roles||[]).includes("driver"));
  const helpers=staff.filter(s=>(s.roles||[]).includes("helper"));
  const idsForRoute=(routeId:string)=>routeOrders.filter(x=>x.route_id===routeId).sort((a,b)=>Number(a.stop_order)-Number(b.stop_order)).map(x=>x.order_id);
  const protectedOrder=(id:string)=>{
    const order=orderById.get(id);
    return !!order&&(protectedStatuses.has(order.status)||deliveryOrderIds.includes(id));
  };
  const orderLabel=(id:string)=>{
    const o=orderById.get(id);
    return o?`Pedido #${o.order_number} · ${customerName.get(o.customer_id)||"Cliente"}`:"Pedido";
  };

  async function createRoute(){
    setBusy(true);setError("");setNotice("");
    try{
      if(!truckId||!driverId) throw new Error("Selecciona un camión y un conductor.");
      const {error:e}=await supabase.rpc("al_create_route",{p_truck_id:truckId,p_route_date:routeDate,p_driver_id:driverId,p_order_ids:selectedOrders,p_helper_id:helperId||null,p_notes:notes.trim()||null});
      if(e) throw e;
      setNotice(selectedOrders.length?"Ruta creada y asignada correctamente con los pedidos seleccionados. El conductor ya puede verla en su teléfono.":"Ruta creada y asignada correctamente sin pedidos previos. El conductor ya puede registrar ventas y visitas durante el recorrido.");
      setSelectedOrders([]);setTruckId("");setDriverId("");setHelperId("");setNotes("");await loadData();
    }catch(e:unknown){setError(e instanceof Error?e.message:"No se pudo crear la ruta.");}
    finally{setBusy(false);}
  }

  function openEditor(route:AnyRow){
    setError("");setNotice("");setEditRouteId(route.id);setEditTruckId(route.truck_id);
    setEditDriverId(route.driver_id||"");setEditHelperId(route.helper_id||"");
    setEditRouteDate(route.route_date);setEditNotes(route.notes||"");setEditOrderIds(idsForRoute(route.id));
  }

  async function saveEdits(){
    const route=routes.find(r=>r.id===editRouteId);if(!route)return;
    setBusy(true);setError("");setNotice("");
    try{
      const {error:e}=await supabase.rpc("al_admin_update_route",{
        p_route_id:editRouteId,p_truck_id:editTruckId,p_route_date:editRouteDate,
        p_driver_id:editDriverId,p_helper_id:editHelperId||null,p_order_ids:editOrderIds,p_notes:editNotes.trim()||null
      });
      if(e)throw e;
      setNotice(route.status==="on_route"?"Ruta activa actualizada. Se conservaron las entregas registradas y solo se modificaron los datos permitidos.":"Cambios de ruta guardados correctamente. El historial se conservó.");
      setEditRouteId("");await loadData();
    }catch(e:unknown){setError(e instanceof Error?e.message:"No se pudo actualizar la ruta.");}
    finally{setBusy(false);}
  }

  async function cancelRoute(route:AnyRow){
    const assignedCount=idsForRoute(route.id).length;
    const message=assignedCount
      ? `¿Anular la ruta del ${formatChileDate(route.route_date)}? Los ${assignedCount} pedidos pendientes volverán a quedar disponibles. No se borrarán ventas, movimientos ni historial.`
      : `¿Anular la ruta del ${formatChileDate(route.route_date)}? La ruta quedará en el historial como anulada. No se borrará información.`;
    if(!window.confirm(message))return;
    setBusy(true);setError("");setNotice("");
    try{
      const {data,error:e}=await supabase.rpc("al_admin_cancel_route",{p_route_id:route.id});
      if(e)throw e;
      setNotice(data?.released_orders? `Ruta anulada. ${data.released_orders} pedido(s) volvieron a quedar disponibles.`:"Ruta anulada correctamente. El registro se conserva en el historial.");
      setEditRouteId("");await loadData();
    }catch(e:unknown){setError(e instanceof Error?e.message:"No se pudo anular la ruta.");}
    finally{setBusy(false);}
  }

  function toggleEditOrder(id:string,checked:boolean){
    setEditOrderIds(current=>checked?[...current,id]:current.filter(x=>x!==id));
  }
  function movePendingOrder(id:string,direction:-1|1){
    setEditOrderIds(current=>{
      const pending=current.filter(x=>!protectedOrder(x));const index=pending.indexOf(id);const next=index+direction;
      if(index<0||next<0||next>=pending.length)return current;
      [pending[index],pending[next]]=[pending[next],pending[index]];
      return [...current.filter(protectedOrder),...pending];
    });
  }
  async function toggleRole(userId:string,roleCode:string,enabled:boolean){
    setBusy(true);setError("");setNotice("");
    try{const {error:e}=await supabase.rpc("al_admin_set_role",{p_user_id:userId,p_role_code:roleCode,p_enabled:enabled});if(e)throw e;setNotice("Permisos actualizados.");await loadData();}
    catch(e:unknown){setError(e instanceof Error?e.message:"No se pudo actualizar el rol.");}
    finally{setBusy(false);}
  }

  if(loading)return <section className="panel"><div className="empty-state">Cargando equipo y pedidos…</div></section>;
  return <div className="stack-column">
    {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
    <section className="panel">
      <div className="panel-heading"><div><h3>Crear ruta y asignar camión</h3><p>Crea una ruta para el conductor con o sin pedidos previos</p></div></div>
      <div className="route-form-grid">
        <label>Fecha de reparto<input type="date" value={routeDate} onChange={e=>setRouteDate(e.target.value)}/></label>
        <label>Camión disponible<select value={truckId} onChange={e=>setTruckId(e.target.value)}><option value="">Seleccionar camión</option>{availableTrucks.map(t=><option key={t.id} value={t.id}>{t.label} · {t.code}</option>)}</select></label>
        <label>Conductor<select value={driverId} onChange={e=>setDriverId(e.target.value)}><option value="">Seleccionar conductor</option>{drivers.map(s=><option key={s.id} value={s.id}>{s.name} · {s.email}</option>)}</select></label>
        <label>Ayudante (opcional)<select value={helperId} onChange={e=>setHelperId(e.target.value)}><option value="">Sin ayudante</option>{helpers.map(s=><option key={s.id} value={s.id}>{s.name} · {s.email}</option>)}</select></label>
      </div>
      <label className="route-notes-label">Instrucciones para el conductor<textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Indicaciones, horario o información de la jornada…"/></label>
      <div className="route-order-picker">
        <div className="panel-heading"><div><h3>Pedidos (opcional)</h3><p>{selectedOrders.length} seleccionados · {orders.filter(o=>["pending","assigned"].includes(o.status)&&!routeOrders.some(ro=>ro.order_id===o.id)).length} disponibles</p></div></div>
        {orders.filter(o=>["pending","assigned"].includes(o.status)&&!routeOrders.some(ro=>ro.order_id===o.id)).map(o=><label className="route-order-option" key={o.id}>
          <input type="checkbox" checked={selectedOrders.includes(o.id)} onChange={e=>setSelectedOrders(current=>e.target.checked?[...current,o.id]:current.filter(id=>id!==o.id))}/>
          <span><b>Pedido #{o.order_number} · {customerName.get(o.customer_id)||"Cliente"}</b><small>{o.status.replaceAll("_"," ")} · {o.requested_for?formatChileDateTime(o.requested_for):"Sin horario"} · {formatCLP(Number(o.total||0))}</small></span>
        </label>)}
        {!orders.some(o=>["pending","assigned"].includes(o.status)&&!routeOrders.some(ro=>ro.order_id===o.id))&&<div className="empty-state">No hay pedidos pendientes para agregar. Puedes crear la ruta igualmente.</div>}
      </div>
      <button className="primary-button" disabled={busy||!truckId||!driverId} onClick={createRoute}>{busy?"Procesando…":selectedOrders.length?"Crear y asignar ruta":"Crear ruta sin pedidos"}</button>
      {(!drivers.length||!availableTrucks.length)&&<p className="tiny-note">Para crear una ruta necesitas al menos un usuario con rol Conductor y un camión operativo disponible. Primero registra la cuenta del trabajador y asígnale su rol en Equipo.</p>}
    </section>

    <section className="panel">
      <div className="panel-heading"><div><h3>Equipo y permisos</h3><p>Asigna responsabilidades a las cuentas que ya se registraron en Agua Lite</p></div></div>
      <p className="tiny-note">Cada trabajador debe crear su propia cuenta desde la pantalla de acceso. Después podrás activar aquí los permisos. No compartas la cuenta de administración.</p>
      <div className="table-wrap"><table><thead><tr><th>Persona</th>{roleOptions.map(r=><th key={r.code}>{r.label}</th>)}</tr></thead><tbody>{staff.map(s=><tr key={s.id}><td><b>{s.name}</b><span className="cell-sub">{s.email}</span></td>{roleOptions.map(r=><td key={r.code}><input aria-label={r.label+" para "+s.email} type="checkbox" checked={(s.roles||[]).includes(r.code)} disabled={busy} onChange={e=>toggleRole(s.id,r.code,e.target.checked)}/></td>)}</tr>)}</tbody></table></div>
    </section>

    <section className="panel">
      <div className="panel-heading"><div><h3>Cierres de ruta enviados</h3><p>Revisa el efectivo declarado en cada recorrido y las diferencias detectadas</p></div></div>
      {closings.length?<div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Camión</th><th>Ruta</th><th>Esperado</th><th>Declarado</th><th>Diferencia</th><th>Estado</th></tr></thead><tbody>{closings.map(c=><tr key={c.id}><td>{formatChileDate(c.closing_date)}</td><td>{trucks.find(t=>t.id===c.truck_id)?.label||"Camión"}</td><td>{String(c.route_id||"").slice(0,8).toUpperCase()}</td><td>{formatCLP(Number(c.expected_cash||0))}</td><td>{formatCLP(Number(c.declared_cash||0))}</td><td><b className={Number(c.cash_difference)===0?"clear":"debt"}>{formatCLP(Number(c.cash_difference||0))}</b></td><td><span className={"status "+c.status}>{c.status==="submitted"?"Por revisar":c.status}</span></td></tr>)}</tbody></table></div>:<div className="empty-state">Todavía no se han recibido cierres de caja.</div>}
    </section>

    <section className="panel">
      <div className="panel-heading"><div><h3>Rutas recientes</h3><p>Edita rutas planificadas o activas; las cerradas quedan protegidas</p></div></div>
      {routes.length?<div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Camión</th><th>Conductor</th><th>Estado</th><th>Acción</th></tr></thead><tbody>{routes.map(r=><tr key={r.id}>
        <td>{formatChileDate(r.route_date)}</td><td>{trucks.find(t=>t.id===r.truck_id)?.label||"Camión asignado"}</td>
        <td>{staff.find(s=>s.id===r.driver_id)?.name||"Conductor"}</td>
        <td><span className={"status "+r.status}>{r.status==="on_route"?"En ruta":r.status==="closed"?"Cerrada":r.status==="planned"?"Planificada":r.status==="loading"?"En carga":r.status==="cancelled"?"Anulada":r.status}</span></td>
        <td><div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
          {["planned","loading","on_route"].includes(r.status)&&!closings.some(c=>c.route_id===r.id)?<button className="secondary-button" disabled={busy} onClick={()=>editRouteId===r.id?setEditRouteId(""):openEditor(r)}>{editRouteId===r.id?"Cerrar editor":"Editar ruta"}</button>:null}
          {r.status==="planned"?<button type="button" className="secondary-button" disabled={busy} onClick={()=>cancelRoute(r)}>Anular ruta</button>:r.status==="cancelled"?<span className="tiny-note">Anulada</span>:r.status==="closed"||closings.some(c=>c.route_id===r.id)?<span className="tiny-note">Protegida</span>:<span className="tiny-note">No anulable: ya iniciada</span>}
        </div></td>
      </tr>)}</tbody></table></div>:<div className="empty-state">Todavía no se han creado rutas.</div>}

      {editRouteId&&(()=>{
        const route=routes.find(r=>r.id===editRouteId);if(!route)return null;
        const started=route.status==="on_route"||!!route.started_at;
        const currentIds=idsForRoute(route.id);
        const protectedIds=currentIds.filter(protectedOrder);
        const available=orders.filter(o=>["pending","assigned"].includes(o.status)&&!routeOrders.some(ro=>ro.order_id===o.id&&ro.route_id!==route.id));
        const pendingIds=editOrderIds.filter(id=>!protectedOrder(id));
        return <div style={{marginTop:20,padding:18,border:"1px solid var(--border, #ddd)",borderRadius:14}}>
          <div className="panel-heading"><div><h3>Editar ruta · {formatChileDate(route.route_date)}</h3><p>{started?"Ruta iniciada: camión, fecha y paradas con historial quedan protegidos.":"Puedes actualizar fecha, camión, equipo, instrucciones y pedidos."}</p></div></div>
          <div className="route-form-grid">
            <label>Fecha<input type="date" value={editRouteDate} disabled={started} onChange={e=>setEditRouteDate(e.target.value)}/></label>
            <label>Camión<select value={editTruckId} disabled={started||route.status==="loading"} onChange={e=>setEditTruckId(e.target.value)}>{trucks.map(t=><option key={t.id} value={t.id}>{t.label} · {t.code}</option>)}</select></label>
            <label>Conductor<select value={editDriverId} onChange={e=>setEditDriverId(e.target.value)}><option value="">Seleccionar conductor</option>{drivers.map(s=><option key={s.id} value={s.id}>{s.name} · {s.email}</option>)}</select></label>
            <label>Ayudante<select value={editHelperId} onChange={e=>setEditHelperId(e.target.value)}><option value="">Sin ayudante</option>{helpers.map(s=><option key={s.id} value={s.id}>{s.name} · {s.email}</option>)}</select></label>
          </div>
          <label className="route-notes-label">Instrucciones<textarea value={editNotes} onChange={e=>setEditNotes(e.target.value)} placeholder="Indicaciones para el equipo…"/></label>
          <div className="route-order-picker">
            <div className="panel-heading"><div><h3>Pedidos de esta ruta</h3><p>{editOrderIds.length} paradas · {protectedIds.length} protegidas por historial</p></div></div>
            {editOrderIds.map(id=>{
              const locked=protectedOrder(id);const order=orderById.get(id);const position=pendingIds.indexOf(id);
              return <div className="route-order-option" key={id} style={{display:"flex",alignItems:"center",gap:10}}>
                <input type="checkbox" checked disabled={locked} onChange={e=>toggleEditOrder(id,e.target.checked)}/>
                <span style={{flex:1}}><b>{orderLabel(id)}</b><small>{order?.status?.replaceAll("_"," ")||"Asignado"}{locked?" · Historial protegido":""}</small></span>
                {!locked&&<span style={{display:"flex",gap:5}}>
                  <button type="button" className="secondary-button" disabled={busy||position<=0} onClick={()=>movePendingOrder(id,-1)} aria-label="Subir parada">↑</button>
                  <button type="button" className="secondary-button" disabled={busy||position===pendingIds.length-1} onClick={()=>movePendingOrder(id,1)} aria-label="Bajar parada">↓</button>
                </span>}
              </div>;
            })}
            <div className="panel-heading" style={{marginTop:16}}><div><h3>Agregar pedidos</h3><p>Solo pedidos pendientes o asignados que no estén en otra ruta</p></div></div>
            {available.filter(o=>!editOrderIds.includes(o.id)).map(o=><label className="route-order-option" key={o.id}>
              <input type="checkbox" checked={false} onChange={e=>toggleEditOrder(o.id,e.target.checked)}/>
              <span><b>Pedido #{o.order_number} · {customerName.get(o.customer_id)||"Cliente"}</b><small>{o.status.replaceAll("_"," ")} · {o.requested_for?formatChileDateTime(o.requested_for):"Sin horario"} · {formatCLP(Number(o.total||0))}</small></span>
            </label>)}
          </div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:16}}>
            <button className="primary-button" disabled={busy||!editTruckId||!editDriverId} onClick={saveEdits}>{busy?"Guardando…":"Guardar cambios"}</button>
            <button className="secondary-button" disabled={busy} onClick={()=>setEditRouteId("")}>Cancelar</button>
          </div>
          {started&&<p className="tiny-note" style={{marginTop:12}}>Las entregas, cobros, ventas y movimientos ya registrados no se modifican. En una ruta iniciada solo puedes reorganizar o quitar paradas sin actividad y agregar pedidos nuevos elegibles.</p>}
        </div>;
      })()}
    </section>
  </div>;
}
