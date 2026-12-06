/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase RPC payloads are validated by database constraints. */
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type AnyRow = Record<string, any>;
const supabase = createClient();
const roleOptions = [
  { code: "driver", label: "Conductor" },
  { code: "helper", label: "Ayudante" },
  { code: "dispatch", label: "Despacho" },
  { code: "finance", label: "Finanzas" },
  { code: "plant_supervisor", label: "Supervisor de planta" }
];
const dateInChile = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

export default function RouteManagement() {
  const [staff, setStaff] = useState<AnyRow[]>([]);
  const [orders, setOrders] = useState<AnyRow[]>([]);
  const [customers, setCustomers] = useState<AnyRow[]>([]);
  const [trucks, setTrucks] = useState<AnyRow[]>([]);
  const [routes, setRoutes] = useState<AnyRow[]>([]);
  const [closings, setClosings] = useState<AnyRow[]>([]);
  const [selectedOrders, setSelectedOrders] = useState<string[]>([]);
  const [truckId, setTruckId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [helperId, setHelperId] = useState("");
  const [routeDate, setRouteDate] = useState(dateInChile());
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadData = useCallback(async () => {
    const [staffResult, orderResult, customerResult, truckResult, routeOrderResult, routeResult, closingResult] = await Promise.all([
      supabase.rpc("al_admin_list_staff"),
      supabase.from("al_orders").select("id,order_number,status,total,requested_for,customer_id").in("status", ["pending","assigned","partially_delivered"]).order("requested_for", { ascending: true }),
      supabase.from("al_customers").select("id,name").order("name"),
      supabase.from("al_trucks").select("id,label,code,status,operational").eq("operational", true).order("code"),
      supabase.from("al_route_orders").select("order_id"),
      supabase.from("al_routes").select("id,route_date,status,truck_id,driver_id,helper_id,created_at").order("created_at", { ascending: false }).limit(30),
      supabase.from("al_truck_closings").select("id,route_id,truck_id,closing_date,expected_cash,declared_cash,cash_difference,status,notes,prepared_by,created_at").order("created_at", { ascending: false }).limit(30)
    ]);
    for (const result of [staffResult,orderResult,customerResult,truckResult,routeOrderResult,routeResult,closingResult]) if (result.error) throw result.error;
    setStaff(staffResult.data || []);
    const alreadyAssigned = new Set((routeOrderResult.data || []).map((r:AnyRow)=>r.order_id));
    setOrders((orderResult.data || []).filter((o:AnyRow)=>!alreadyAssigned.has(o.id)));
    setCustomers(customerResult.data || []);
    setTrucks(truckResult.data || []);
    setRoutes(routeResult.data || []);
    setClosings(closingResult.data || []);
    setLoading(false);
  }, []);

  useEffect(() => { loadData().catch((e:AnyRow)=>{setError(e.message || "No se pudo cargar despacho.");setLoading(false);}); }, [loadData]);

  const customerName = useMemo(()=>new Map(customers.map(c=>[c.id,c.name])),[customers]);
  const availableTrucks = trucks.filter(t=>t.status === "available");
  const drivers = staff.filter(s=>(s.roles || []).includes("driver"));
  const helpers = staff.filter(s=>(s.roles || []).includes("helper"));

  async function createRoute() {
    setBusy(true); setError(""); setNotice("");
    try {
      if (!truckId || !driverId || !selectedOrders.length) throw new Error("Selecciona un camión, un conductor y al menos un pedido.");
      const { error: rpcError } = await supabase.rpc("al_create_route", {
        p_truck_id: truckId,
        p_route_date: routeDate,
        p_driver_id: driverId,
        p_order_ids: selectedOrders,
        p_helper_id: helperId || null,
        p_notes: notes.trim() || null
      });
      if (rpcError) throw rpcError;
      setNotice("Ruta creada y asignada correctamente. El conductor ya puede verla en su teléfono.");
      setSelectedOrders([]); setTruckId(""); setDriverId(""); setHelperId(""); setNotes("");
      await loadData();
    } catch (e:unknown) { setError(e instanceof Error ? e.message : "No se pudo crear la ruta."); }
    finally { setBusy(false); }
  }

  async function toggleRole(userId: string, roleCode: string, enabled: boolean) {
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: rpcError } = await supabase.rpc("al_admin_set_role", { p_user_id: userId, p_role_code: roleCode, p_enabled: enabled });
      if (rpcError) throw rpcError;
      setNotice("Permisos actualizados.");
      await loadData();
    } catch (e:unknown) { setError(e instanceof Error ? e.message : "No se pudo actualizar el rol."); }
    finally { setBusy(false); }
  }

  if (loading) return <section className="panel"><div className="empty-state">Cargando equipo y pedidos…</div></section>;

  return <div className="stack-column">
    {error && <div className="alert error">{error}</div>}{notice && <div className="alert success">{notice}</div>}
    <section className="panel">
      <div className="panel-heading"><div><h3>Crear ruta y asignar camión</h3><p>Planifica el reparto de Santiago de Chile y asigna los pedidos al conductor</p></div></div>
      <div className="route-form-grid">
        <label>Fecha de reparto<input type="date" value={routeDate} onChange={e=>setRouteDate(e.target.value)}/></label>
        <label>Camión disponible<select value={truckId} onChange={e=>setTruckId(e.target.value)}><option value="">Seleccionar camión</option>{availableTrucks.map(t=><option key={t.id} value={t.id}>{t.label} · {t.code}</option>)}</select></label>
        <label>Conductor<select value={driverId} onChange={e=>setDriverId(e.target.value)}><option value="">Seleccionar conductor</option>{drivers.map(s=><option key={s.id} value={s.id}>{s.name} · {s.email}</option>)}</select></label>
        <label>Ayudante (opcional)<select value={helperId} onChange={e=>setHelperId(e.target.value)}><option value="">Sin ayudante</option>{helpers.map(s=><option key={s.id} value={s.id}>{s.name} · {s.email}</option>)}</select></label>
      </div>
      <label className="route-notes-label">Instrucciones para el conductor<textarea value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Indicaciones, horario o información de la jornada…"/></label>
      <div className="route-order-picker">
        <div className="panel-heading"><div><h3>Pedidos sin ruta asignada</h3><p>{selectedOrders.length} seleccionados · {orders.length} disponibles</p></div></div>
        {orders.length ? orders.map(o=><label className="route-order-option" key={o.id}><input type="checkbox" checked={selectedOrders.includes(o.id)} onChange={e=>setSelectedOrders(current=>e.target.checked?[...current,o.id]:current.filter(id=>id!==o.id))}/><span><b>Pedido #{o.order_number} · {customerName.get(o.customer_id) || "Cliente"}</b><small>{o.status.replaceAll("_"," ")} · {o.requested_for ? new Date(o.requested_for).toLocaleString("es-CL",{timeZone:"America/Santiago"}) : "Sin horario"} · {new Intl.NumberFormat("es-CL",{style:"currency",currency:"CLP",maximumFractionDigits:0}).format(Number(o.total||0))}</small></span></label>) : <div className="empty-state">No hay pedidos disponibles. Los pedidos que ya pertenecen a una ruta no se pueden asignar otra vez.</div>}
      </div>
      <button className="primary-button" disabled={busy || !truckId || !driverId || !selectedOrders.length} onClick={createRoute}>{busy ? "Procesando…" : "Crear y asignar ruta"}</button>
      {(!drivers.length || !availableTrucks.length) && <p className="tiny-note">Para crear una ruta necesitas al menos un usuario con rol Conductor y un camión operativo disponible. Primero registra la cuenta del trabajador y asígnale su rol en Equipo.</p>}
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h3>Equipo y permisos</h3><p>Asigna responsabilidades a las cuentas que ya se registraron en Agua Lite</p></div></div>
      <p className="tiny-note">Cada trabajador debe crear su propia cuenta desde la pantalla de acceso. Después podrás activar aquí los permisos. No compartas la cuenta de administración.</p>
      <div className="table-wrap"><table><thead><tr><th>Persona</th>{roleOptions.map(r=><th key={r.code}>{r.label}</th>)}</tr></thead><tbody>{staff.map(s=><tr key={s.id}><td><b>{s.name}</b><span className="cell-sub">{s.email}</span></td>{roleOptions.map(r=><td key={r.code}><input aria-label={r.label+" para "+s.email} type="checkbox" checked={(s.roles || []).includes(r.code)} disabled={busy} onChange={e=>toggleRole(s.id,r.code,e.target.checked)}/></td>)}</tr>)}</tbody></table></div>
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h3>Cuadres de caja enviados</h3><p>Revisa el efectivo declarado por los conductores y las diferencias detectadas</p></div></div>
      {closings.length ? <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Camión</th><th>Esperado</th><th>Declarado</th><th>Diferencia</th><th>Estado</th></tr></thead><tbody>{closings.map(c=><tr key={c.id}><td>{new Date(c.closing_date+"T12:00:00-03:00").toLocaleDateString("es-CL",{timeZone:"America/Santiago"})}</td><td>{trucks.find(t=>t.id===c.truck_id)?.label || "Camión"}</td><td>{new Intl.NumberFormat("es-CL",{style:"currency",currency:"CLP",maximumFractionDigits:0}).format(Number(c.expected_cash||0))}</td><td>{new Intl.NumberFormat("es-CL",{style:"currency",currency:"CLP",maximumFractionDigits:0}).format(Number(c.declared_cash||0))}</td><td><b className={Number(c.cash_difference)===0?"clear":"debt"}>{new Intl.NumberFormat("es-CL",{style:"currency",currency:"CLP",maximumFractionDigits:0}).format(Number(c.cash_difference||0))}</b></td><td><span className={"status "+c.status}>{c.status==="submitted"?"Por revisar":c.status}</span></td></tr>)}</tbody></table></div> : <div className="empty-state">Todavía no se han recibido cierres de caja.</div>}
    </section>
    <section className="panel">
      <div className="panel-heading"><div><h3>Rutas recientes</h3><p>Seguimiento de rutas creadas</p></div></div>
      {routes.length ? <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Camión</th><th>Conductor</th><th>Estado</th></tr></thead><tbody>{routes.map(r=><tr key={r.id}><td>{new Date(r.route_date+"T12:00:00-03:00").toLocaleDateString("es-CL",{timeZone:"America/Santiago"})}</td><td>{trucks.find(t=>t.id===r.truck_id)?.label || "Camión asignado"}</td><td>{staff.find(s=>s.id===r.driver_id)?.name || "Conductor"}</td><td><span className={"status "+r.status}>{r.status==="on_route"?"En ruta":r.status==="closed"?"Cerrada":r.status==="planned"?"Planificada":r.status}</span></td></tr>)}</tbody></table></div> : <div className="empty-state">Todavía no se han creado rutas.</div>}
    </section>
  </div>;
}
