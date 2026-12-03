"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Row = Record<string, any>;
type Tab = "resumen" | "pedidos" | "clientes" | "flota" | "inventario";

const supabase = createClient();
const money = (value: number) => new Intl.NumberFormat("es-VE", { style: "currency", currency: "USD" }).format(Number(value || 0));
const shortDate = (value: string) => new Intl.DateTimeFormat("es-VE", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));

export default function Home() {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<Row | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<Tab>("resumen");
  const [clients, setClients] = useState<Row[]>([]);
  const [orders, setOrders] = useState<Row[]>([]);
  const [trucks, setTrucks] = useState<Row[]>([]);
  const [products, setProducts] = useState<Row[]>([]);
  const [inventory, setInventory] = useState<Row | null>(null);
  const [clientForm, setClientForm] = useState({ nombre: "", telefono: "", direccion: "", zona: "" });
  const [orderForm, setOrderForm] = useState({ cliente_id: "", producto_id: "", cantidad: "1" });
  const [truckForm, setTruckForm] = useState({ nombre: "", repartidor_nombre: "" });
  const [loadForm, setLoadForm] = useState({ camion_id: "", cantidad: "1" });

  const loadData = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setUser(null); setProfile(null); setLoading(false); return; }
    setUser(auth.user);
    const { data: p, error: profileError } = await supabase.from("perfiles").select("id,nombre,rol").eq("id", auth.user.id).maybeSingle();
    if (profileError) throw profileError;
    setProfile(p);
    if (!p) { setLoading(false); return; }
    if (p.rol !== "admin") { setLoading(false); return; }
    const [c, o, t, pr, inv] = await Promise.all([
      supabase.from("clientes").select("id,nombre,telefono,direccion,zona,saldo_pendiente,envases_prestados,created_at").order("created_at", { ascending: false }),
      supabase.from("pedidos").select("id,estado,total,monto_pagado,monto_fiado,created_at,items,clientes(nombre,telefono),camiones(nombre)").order("created_at", { ascending: false }).limit(100),
      supabase.from("camiones").select("id,nombre,repartidor_nombre,llenos_cargados,vacios_en_camion,danados_en_camion,estado").order("nombre"),
      supabase.from("productos").select("id,nombre,precio,requiere_envase,activo").order("nombre"),
      supabase.from("inventario_bodega").select("id,botellones_llenos,botellones_vacios,botellones_danados,updated_at").limit(1).maybeSingle()
    ]);
    for (const result of [c, o, t, pr, inv]) if (result.error) throw result.error;
    setClients(c.data || []); setOrders(o.data || []); setTrucks(t.data || []); setProducts(pr.data || []); setInventory(inv.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (!data.session) { setLoading(false); return; }
      loadData().catch((e) => { setError(e.message || "No se pudieron cargar los datos."); setLoading(false); });
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      if (!session) { setUser(null); setProfile(null); setLoading(false); }
      else { setLoading(true); setTimeout(() => loadData().catch((e) => { setError(e.message || "Error cargando datos."); setLoading(false); }), 0); }
    });
    return () => { active = false; listener.subscription.unsubscribe(); };
  }, [loadData]);

  const todayOrders = useMemo(() => orders.filter((o) => new Date(o.created_at).toDateString() === new Date().toDateString()), [orders]);
  const pending = orders.filter((o) => ["por_confirmar", "pendiente"].includes(o.estado)).length;
  const debtTotal = clients.reduce((sum, c) => sum + Number(c.saldo_pendiente || 0), 0);
  const selectedProduct = products.find((p) => p.id === orderForm.producto_id);
  const orderTotal = Number(selectedProduct?.precio || 0) * Math.max(1, Number(orderForm.cantidad || 1));

  async function handleAuth(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      if (authMode === "login") {
        const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError) throw authError;
      } else {
        const { data, error: authError } = await supabase.auth.signUp({ email, password, options: { data: { nombre: name } } });
        if (authError) throw authError;
        if (!data.session) setNotice("Cuenta creada. Revisa tu correo para confirmar el acceso; después el administrador deberá asignarte el rol correspondiente.");
        else setNotice("Cuenta creada. Por seguridad, tu perfil comienza como repartidor. Para habilitar el panel administrador, cambia tu rol a admin en Supabase.");
      }
    } catch (e: any) { setError(e.message || "No se pudo completar el acceso."); }
    finally { setBusy(false); }
  }

  async function addClient(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const { error: e } = await supabase.from("clientes").insert(clientForm);
    if (e) setError(e.message);
    else { setClientForm({ nombre: "", telefono: "", direccion: "", zona: "" }); setNotice("Cliente guardado correctamente."); await loadData(); }
    setBusy(false);
  }

  async function addOrder(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    if (!selectedProduct || orderTotal <= 0) { setError("Configura primero un precio mayor que cero para este producto."); setBusy(false); return; }
    const quantity = Math.max(1, Number(orderForm.cantidad));
    const item = { producto_id: selectedProduct.id, producto: selectedProduct.nombre, cantidad: quantity, precio_unitario: Number(selectedProduct.precio), subtotal: orderTotal, requiere_envase: selectedProduct.requiere_envase };
    const { error: e } = await supabase.from("pedidos").insert({ cliente_id: orderForm.cliente_id, items: [item], total: orderTotal, estado: "por_confirmar" });
    if (e) setError(e.message);
    else { setOrderForm({ cliente_id: "", producto_id: "", cantidad: "1" }); setNotice("Pedido creado y enviado a la cola de confirmación."); await loadData(); }
    setBusy(false);
  }

  async function addTruck(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const { error: e } = await supabase.from("camiones").insert(truckForm);
    if (e) setError(e.message);
    else { setTruckForm({ nombre: "", repartidor_nombre: "" }); setNotice("Camión registrado."); await loadData(); }
    setBusy(false);
  }

  async function loadTruck(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    const { data, error: e } = await supabase.rpc("cargar_camion", { p_camion_id: loadForm.camion_id, p_cantidad: Number(loadForm.cantidad) });
    if (e) setError(e.message);
    else { setNotice("Carga registrada: " + data.cantidad_cargada + " botellones. El camión pasó a estado en ruta."); setLoadForm({ camion_id: "", cantidad: "1" }); await loadData(); }
    setBusy(false);
  }

  async function savePrice(product: Row, value: string) {
    const price = Number(value);
    if (!Number.isFinite(price) || price < 0) return;
    const { error: e } = await supabase.from("productos").update({ precio: price }).eq("id", product.id);
    if (e) setError(e.message); else { setNotice("Precio actualizado."); await loadData(); }
  }

  async function logout() { await supabase.auth.signOut(); setTab("resumen"); }

  if (loading) return <main className="screen-center"><div className="loader" /><p>Preparando Agua Lite…</p></main>;

  if (!user) return <main className="auth-shell">
    <section className="auth-card">
      <div className="brand-mark">A<span>GUA</span></div>
      <p className="eyebrow">CONTROL OPERATIVO · BARINAS</p>
      <h1>{authMode === "login" ? "Bienvenido de nuevo" : "Crear acceso"}</h1>
      <p className="muted">Pedidos, reparto, envases y caja en un solo lugar.</p>
      <form onSubmit={handleAuth} className="form-stack">
        {authMode === "signup" && <label>Nombre completo<input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre" /></label>}
        <label>Correo electrónico<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="correo@ejemplo.com" /></label>
        <label>Contraseña<input required minLength={6} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mínimo 6 caracteres" /></label>
        <button className="primary-button" disabled={busy}>{busy ? "Procesando…" : authMode === "login" ? "Entrar al sistema" : "Crear cuenta"}</button>
      </form>
      {error && <p className="alert error">{error}</p>}{notice && <p className="alert success">{notice}</p>}
      <button className="text-button" onClick={() => { setAuthMode(authMode === "login" ? "signup" : "login"); setError(""); setNotice(""); }}>
        {authMode === "login" ? "¿Primera vez? Crear cuenta" : "Ya tengo cuenta · Iniciar sesión"}
      </button>
      <p className="tiny-note">El acceso al panel depende del rol asignado en Supabase.</p>
    </section>
  </main>;

  if (!profile) return <main className="screen-center"><section className="notice-card"><div className="brand-mark">A<span>GUA</span></div><h1>Perfil pendiente</h1><p>Tu usuario inició sesión, pero aún no tiene un perfil operativo. Pide al administrador que revise <code>public.perfiles</code> en Supabase.</p><button className="secondary-button" onClick={logout}>Cerrar sesión</button></section></main>;
  if (profile.rol !== "admin") return <main className="screen-center"><section className="notice-card"><div className="brand-mark">A<span>GUA</span></div><h1>Acceso de repartidor</h1><p>Hola {profile.nombre || user.email}. Tu cuenta está creada. La vista móvil de ruta se habilitará en la siguiente fase.</p><button className="secondary-button" onClick={logout}>Cerrar sesión</button></section></main>;

  const nav: { id: Tab; label: string; icon: string }[] = [{ id: "resumen", label: "Resumen", icon: "▦" }, { id: "pedidos", label: "Pedidos", icon: "↗" }, { id: "clientes", label: "Clientes y fiados", icon: "♙" }, { id: "flota", label: "Camiones", icon: "▰" }, { id: "inventario", label: "Inventario", icon: "▤" }];

  return <main className="app-shell">
    <aside className="sidebar">
      <div className="brand-mark">A<span>GUA</span></div><p className="side-caption">LITE · OPERACIONES</p>
      <nav>{nav.map((item) => <button key={item.id} className={tab === item.id ? "nav-item active" : "nav-item"} onClick={() => setTab(item.id)}><span>{item.icon}</span>{item.label}</button>)}</nav>
      <div className="sidebar-bottom"><div className="online-dot" /> Sistema conectado <button onClick={logout}>Salir ↗</button></div>
    </aside>
    <section className="main-area">
      <header className="topbar"><div><p className="eyebrow">DISTRIBUIDORA · BARINAS</p><h1>{nav.find((n) => n.id === tab)?.label}</h1></div><div className="user-chip"><span className="avatar">{(profile.nombre || user.email || "A").slice(0,1).toUpperCase()}</span><span>{profile.nombre || user.email}</span><b>ADMIN</b></div></header>
      {error && <p className="alert error">{error}</p>}{notice && <p className="alert success">{notice}</p>}
      {tab === "resumen" && <><div className="welcome-row"><div><h2>Resumen operativo</h2><p className="muted">Estado actual de tu distribuidora.</p></div><button className="secondary-button" onClick={() => loadData()}>↻ Actualizar</button></div>
        <div className="kpi-grid">
          <article className="kpi"><span>Pedidos de hoy</span><strong>{todayOrders.length}</strong><small>Registrados en el sistema</small></article>
          <article className="kpi"><span>Por confirmar / pendientes</span><strong>{pending}</strong><small>Requieren despacho</small></article>
          <article className="kpi"><span>Llenos en bodega</span><strong>{inventory?.botellones_llenos ?? 0}</strong><small>Unidades disponibles</small></article>
          <article className="kpi"><span>Saldo por cobrar</span><strong>{money(debtTotal)}</strong><small>Fiados de clientes</small></article>
        </div>
        <div className="content-grid"><section className="panel"><div className="panel-heading"><div><h3>Pedidos recientes</h3><p>Últimos movimientos registrados</p></div><button className="link-button" onClick={() => setTab("pedidos")}>Ver todos →</button></div>
          {orders.length ? <div className="table-wrap"><table><thead><tr><th>Cliente</th><th>Fecha</th><th>Total</th><th>Estado</th></tr></thead><tbody>{orders.slice(0,6).map((o) => <tr key={o.id}><td>{o.clientes?.nombre || "Cliente"}</td><td>{shortDate(o.created_at)}</td><td>{money(o.total)}</td><td><span className={"status " + o.estado}>{o.estado.replaceAll("_"," ")}</span></td></tr>)}</tbody></table></div> : <div className="empty-state">Aún no hay pedidos. Registra el primero desde la sección Pedidos.</div>}
        </section><section className="panel"><div className="panel-heading"><div><h3>Control de flota</h3><p>Unidades registradas</p></div><button className="link-button" onClick={() => setTab("flota")}>Ver flota →</button></div>
          {trucks.length ? trucks.map((t) => <div className="truck-row" key={t.id}><span className="truck-icon">▰</span><div><b>{t.nombre}</b><small>{t.repartidor_nombre || "Sin repartidor asignado"}</small></div><span className={"status " + t.estado}>{t.estado.replaceAll("_"," ")}</span></div>) : <div className="empty-state">Todavía no hay camiones registrados.</div>}
        </section></div>
      </>}
      {tab === "pedidos" && <div className="content-grid"><section className="panel"><div className="panel-heading"><div><h3>Nuevo pedido</h3><p>Registra y deja el pedido pendiente de confirmación.</p></div></div>
        <form className="form-stack" onSubmit={addOrder}><label>Cliente<select required value={orderForm.cliente_id} onChange={(e) => setOrderForm({ ...orderForm, cliente_id: e.target.value })}><option value="">Seleccionar cliente</option>{clients.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {c.telefono}</option>)}</select></label>
          <label>Producto<select required value={orderForm.producto_id} onChange={(e) => setOrderForm({ ...orderForm, producto_id: e.target.value })}><option value="">Seleccionar producto</option>{products.filter((p) => p.activo).map((p) => <option key={p.id} value={p.id}>{p.nombre} · {money(p.precio)}</option>)}</select></label>
          <label>Cantidad<input required min="1" type="number" value={orderForm.cantidad} onChange={(e) => setOrderForm({ ...orderForm, cantidad: e.target.value })} /></label>
          <div className="total-preview"><span>Total estimado</span><strong>{money(orderTotal)}</strong></div><button className="primary-button" disabled={busy || !clients.length || !products.length}>Guardar pedido</button>
          {!clients.length && <p className="tiny-note">Primero registra un cliente en Clientes y fiados.</p>}
        </form></section><section className="panel wide-panel"><div className="panel-heading"><div><h3>Cola de pedidos</h3><p>Pedidos más recientes, máximo 100.</p></div></div>
          {orders.length ? <div className="table-wrap"><table><thead><tr><th>Cliente</th><th>Fecha</th><th>Importe</th><th>Pagado</th><th>Fiado</th><th>Estado</th></tr></thead><tbody>{orders.map((o) => <tr key={o.id}><td>{o.clientes?.nombre || "—"}</td><td>{shortDate(o.created_at)}</td><td>{money(o.total)}</td><td>{money(o.monto_pagado)}</td><td>{money(o.monto_fiado)}</td><td><span className={"status " + o.estado}>{o.estado.replaceAll("_"," ")}</span></td></tr>)}</tbody></table></div> : <div className="empty-state">No hay pedidos registrados.</div>}
        </section></div>}
      {tab === "clientes" && <div className="content-grid"><section className="panel"><div className="panel-heading"><div><h3>Nuevo cliente</h3><p>Guarda los datos básicos para sus pedidos.</p></div></div><form className="form-stack" onSubmit={addClient}>
        <label>Nombre<input required value={clientForm.nombre} onChange={(e) => setClientForm({ ...clientForm, nombre: e.target.value })} /></label><label>Teléfono<input required value={clientForm.telefono} onChange={(e) => setClientForm({ ...clientForm, telefono: e.target.value })} placeholder="+58…" /></label><label>Dirección<input required value={clientForm.direccion} onChange={(e) => setClientForm({ ...clientForm, direccion: e.target.value })} /></label><label>Zona<input value={clientForm.zona} onChange={(e) => setClientForm({ ...clientForm, zona: e.target.value })} /></label><button className="primary-button" disabled={busy}>Guardar cliente</button></form></section>
        <section className="panel wide-panel"><div className="panel-heading"><div><h3>Clientes y fiados</h3><p>{clients.length} clientes registrados · Deuda acumulada: {money(debtTotal)}</p></div></div>
          {clients.length ? <div className="table-wrap"><table><thead><tr><th>Cliente</th><th>Teléfono</th><th>Zona</th><th>Saldo pendiente</th><th>Envases prestados</th></tr></thead><tbody>{clients.map((c) => <tr key={c.id}><td><b>{c.nombre}</b><small className="cell-sub">{c.direccion}</small></td><td>{c.telefono}</td><td>{c.zona || "—"}</td><td><span className={Number(c.saldo_pendiente) > 0 ? "debt" : "clear"}>{money(c.saldo_pendiente)}</span></td><td>{c.envases_prestados}</td></tr>)}</tbody></table></div> : <div className="empty-state">Registra el primer cliente para comenzar.</div>}
        </section></div>}
      {tab === "flota" && <div className="content-grid">
        <div className="stack-column">
          <section className="panel"><div className="panel-heading"><div><h3>Registrar camión</h3><p>Agrega una unidad a la flota.</p></div></div>
            <form className="form-stack" onSubmit={addTruck}>
              <label>Nombre o placa<input required value={truckForm.nombre} onChange={(e) => setTruckForm({ ...truckForm, nombre: e.target.value })} placeholder="Camión 01" /></label>
              <label>Repartidor<input value={truckForm.repartidor_nombre} onChange={(e) => setTruckForm({ ...truckForm, repartidor_nombre: e.target.value })} placeholder="Nombre del conductor" /></label>
              <button className="primary-button" disabled={busy}>Guardar camión</button>
            </form>
          </section>
          <section className="panel"><div className="panel-heading"><div><h3>Cargar camión</h3><p>Descuenta los llenos del inventario de bodega.</p></div></div>
            <form className="form-stack" onSubmit={loadTruck}>
              <label>Unidad<select required value={loadForm.camion_id} onChange={(e) => setLoadForm({ ...loadForm, camion_id: e.target.value })}><option value="">Seleccionar camión en bodega</option>{trucks.filter((t) => t.estado === "en_bodega").map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
              <label>Botellones llenos<input required min="1" type="number" value={loadForm.cantidad} onChange={(e) => setLoadForm({ ...loadForm, cantidad: e.target.value })} /></label>
              <button className="primary-button" disabled={busy || !trucks.some((t) => t.estado === "en_bodega")}>Confirmar carga</button>
              <p className="tiny-note">La operación se valida y registra de forma atómica en la base de datos.</p>
            </form>
          </section>
        </div>
        <section className="panel"><div className="panel-heading"><div><h3>Camiones y repartidores</h3><p>Estado y carga actual de cada unidad.</p></div></div>
          {trucks.length ? <div className="truck-grid">{trucks.map((t) => <article className="truck-card" key={t.id}><div className="truck-card-top"><span className="truck-icon">▰</span><span className={"status " + t.estado}>{t.estado.replaceAll("_"," ")}</span></div><h3>{t.nombre}</h3><p>{t.repartidor_nombre || "Sin repartidor asignado"}</p><div className="truck-stats"><div><b>{t.llenos_cargados}</b><small>Llenos</small></div><div><b>{t.vacios_en_camion}</b><small>Vacíos</small></div><div><b>{t.danados_en_camion}</b><small>Dañados</small></div></div></article>)}</div> : <div className="empty-state">Registra el primer camión para comenzar a preparar rutas.</div>}
        </section>
      </div>}
      {tab === "inventario" && <div className="content-grid"><section className="panel"><div className="panel-heading"><div><h3>Inventario de bodega</h3><p>Último registro guardado.</p></div></div>
        <div className="inventory-grid"><div><span>●</span><b>{inventory?.botellones_llenos ?? 0}</b><small>Llenos</small></div><div><span>●</span><b>{inventory?.botellones_vacios ?? 0}</b><small>Vacíos</small></div><div><span>●</span><b>{inventory?.botellones_danados ?? 0}</b><small>Dañados</small></div></div>
      </section><section className="panel"><div className="panel-heading"><div><h3>Precios de productos</h3><p>Actualiza los precios antes de registrar pedidos.</p></div></div>
        {products.map((p) => <div className="price-row" key={p.id}><div><b>{p.nombre}</b><small>{p.requiere_envase ? "Requiere envase" : "No requiere envase"}</small></div><div className="price-edit"><span>$</span><input aria-label={"Precio " + p.nombre} type="number" min="0" step="0.01" defaultValue={p.precio} onBlur={(e) => savePrice(p, e.target.value)} /></div></div>)}
      </section></div>}
      <footer className="footer-note">Agua Lite · Panel de administración · Los datos se guardan en Supabase.</footer>
    </section>
  </main>;
}
