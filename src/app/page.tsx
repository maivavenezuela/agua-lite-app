/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase Auth and relation payloads are validated by database constraints and RLS. */
"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

type Row = Record<string, any>;
type Tab = "resumen" | "pedidos" | "clientes" | "flota" | "inventario" | "finanzas";
const supabase = createClient();
const money = (value: number) => new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(Number(value || 0));
const dateTime = (value?: string | null) => value ? new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago" }).format(new Date(value)) : "Sin programar";
const roleLabels: Record<string,string> = { admin:"Administración", dispatch:"Despacho", driver:"Conductor", helper:"Ayudante", finance:"Finanzas", plant_supervisor:"Supervisor de planta" };

export default function Home() {
  const [loading,setLoading] = useState(true);
  const [busy,setBusy] = useState(false);
  const [user,setUser] = useState<any>(null);
  const [roles,setRoles] = useState<string[]>([]);
  const [authMode,setAuthMode] = useState<"login"|"signup">("login");
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [fullName,setFullName] = useState("");
  const [tab,setTab] = useState<Tab>("resumen");
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [customers,setCustomers] = useState<Row[]>([]);
  const [orders,setOrders] = useState<Row[]>([]);
  const [trucks,setTrucks] = useState<Row[]>([]);
  const [products,setProducts] = useState<Row[]>([]);
  const [zones,setZones] = useState<Row[]>([]);
  const [stock,setStock] = useState<Row[]>([]);
  const [containers,setContainers] = useState<Row[]>([]);
  const [expenses,setExpenses] = useState<Row[]>([]);
  const [expenseCategories,setExpenseCategories] = useState<Row[]>([]);
  const [balances,setBalances] = useState<Row[]>([]);
  const [customerForm,setCustomerForm] = useState({name:"",phone:"",customer_type:"hogar",zone_id:"",address:"",commune:"",reference:""});

  const loadData = useCallback(async () => {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setUser(null); setRoles([]); setLoading(false); return; }
    setUser(auth.user);
    const { data: initialRoleRows, error: roleError } = await supabase.from("al_user_roles").select("role_code").eq("user_id",auth.user.id);
    if (roleError) throw roleError;
    let roleRows = initialRoleRows;
    if (!roleRows?.length) {
      const { error: bootstrapError } = await supabase.rpc("al_claim_initial_admin");
      if (!bootstrapError) {
        const refreshed = await supabase.from("al_user_roles").select("role_code").eq("user_id",auth.user.id);
        roleRows = refreshed.data || [];
      }
    }
    const roleCodes = (roleRows || []).map((r:Row)=>r.role_code as string);
    setRoles(roleCodes);
    if (!roleCodes.length) { setLoading(false); return; }

    const [c,o,t,p,z,s,ct,e,ec,b] = await Promise.all([
      supabase.from("al_customers").select("id,name,phone,customer_type,zone_id,created_at").order("created_at",{ascending:false}).limit(100),
      supabase.from("al_orders").select("id,order_number,status,total,requested_for,created_at,customer_id").order("created_at",{ascending:false}).limit(100),
      supabase.from("al_trucks").select("id,code,label,status,operational,plate").order("code"),
      supabase.from("al_products").select("id,sku,name,unit,active,returnable_container").eq("active",true).order("name"),
      supabase.from("al_zones").select("id,name").eq("active",true).order("name"),
      supabase.from("al_stock_balances").select("product_id,sku,product_name,location_code,location_name,quantity").eq("location_code","PLANT"),
      supabase.from("al_container_balances").select("container_code,container_name,location_code,location_name,container_state,quantity").eq("location_code","PLANT"),
      supabase.from("al_expenses").select("id,amount,expense_date,description,truck_id,category_id").order("expense_date",{ascending:false}).limit(50),
      supabase.from("al_expense_categories").select("id,code,name,expense_class").eq("active",true).order("name"),
      supabase.from("al_customer_balances").select("customer_id,balance")
    ]);
    for (const result of [c,o,t,p,z,s,ct,e,ec,b]) if (result.error) throw result.error;
    setCustomers(c.data||[]); setOrders(o.data||[]); setTrucks(t.data||[]); setProducts(p.data||[]); setZones(z.data||[]);
    setStock(s.data||[]); setContainers(ct.data||[]); setExpenses(e.data||[]); setExpenseCategories(ec.data||[]); setBalances(b.data||[]);
    setLoading(false);
  },[]);

  useEffect(()=>{
    let active=true;
    supabase.auth.getSession().then(({data})=>{
      if (!active) return;
      if (!data.session) { setLoading(false); return; }
      loadData().catch((e)=>{setError(e.message||"No se pudieron cargar los datos.");setLoading(false);});
    });
    const {data:listener}=supabase.auth.onAuthStateChange((_event,session)=>{
      if (!active) return;
      if (!session) {setUser(null);setRoles([]);setLoading(false);}
      else {setLoading(true);setTimeout(()=>loadData().catch((e)=>{setError(e.message||"Error cargando datos.");setLoading(false);}),0);}
    });
    return ()=>{active=false;listener.subscription.unsubscribe();};
  },[loadData]);

  const hasAccess = roles.length>0;
  const isAdmin = roles.includes("admin");
  const totalDebt = balances.reduce((sum,r)=>sum+Math.max(0,Number(r.balance||0)),0);
  const plantFull = stock.filter(r=>r.sku==="AG-REC-20").reduce((sum,r)=>sum+Number(r.quantity||0),0);
  const plantEmpty = containers.filter(r=>r.container_state==="empty").reduce((sum,r)=>sum+Number(r.quantity||0),0);
  const today = new Date().toLocaleDateString("en-CA",{timeZone:"America/Santiago"});
  const todayOrders = orders.filter(o=>(o.created_at||"").slice(0,10)===today);
  const todaySales = orders.filter(o=>(o.created_at||"").slice(0,10)===today && o.status==="delivered").reduce((sum,o)=>sum+Number(o.total||0),0);
  const openOrders = orders.filter(o=>!["delivered","cancelled"].includes(o.status)).length;
  const customerNames = useMemo(()=>new Map(customers.map(c=>[c.id,c.name])),[customers]);

  async function handleAuth(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try {
      if(authMode==="login") {
        const {error:e}=await supabase.auth.signInWithPassword({email,password}); if(e) throw e;
      } else {
        const {data,error:e}=await supabase.auth.signUp({email,password,options:{data:{full_name:fullName}}}); if(e) throw e;
        if(!data.session) setNotice("Cuenta creada. Confirma tu correo y luego inicia sesión. La primera cuenta podrá activar la administración inicial.");
        else setNotice("Cuenta creada. Preparando el acceso administrativo inicial.");
      }
    } catch(e:any) {setError(e.message||"No se pudo completar el acceso.");}
    finally {setBusy(false);}
  }

  async function addCustomer(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try {
      const {data:customer,error:e}=await supabase.from("al_customers").insert({
        name:customerForm.name.trim(),phone:customerForm.phone.trim()||null,
        customer_type:customerForm.customer_type,zone_id:customerForm.zone_id||null
      }).select("id").single();
      if(e) throw e;
      if(customerForm.address.trim()) {
        const {error:addressError}=await supabase.from("al_customer_addresses").insert({
          customer_id:customer.id,address:customerForm.address.trim(),
          commune:customerForm.commune.trim()||null,reference:customerForm.reference.trim()||null,is_primary:true
        });
        if(addressError) throw addressError;
      }
      setCustomerForm({name:"",phone:"",customer_type:"hogar",zone_id:"",address:"",commune:"",reference:""});
      setNotice("Cliente registrado correctamente.");await loadData();
    } catch(e:any) {setError(e.message||"No se pudo registrar el cliente.");}
    finally {setBusy(false);}
  }

  async function signOut(){await supabase.auth.signOut();setTab("resumen");}

  if(loading) return <div className="screen-center"><div className="loader"/><p>Conectando con Agua Lite…</p></div>;

  if(!user) return <main className="auth-shell"><section className="auth-card">
    <div className="brand-mark">AGUA<span>LITE</span></div><p className="eyebrow">GESTIÓN INTELIGENTE DE REPARTO</p>
    <h1>{authMode==="login"?"Bienvenido de nuevo":"Crear acceso"}</h1>
    <p className="muted">Control de clientes, pedidos, camiones e inventario en un solo lugar.</p>
    {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
    <form className="form-stack" onSubmit={handleAuth}>
      {authMode==="signup"&&<label>Nombre completo<input required value={fullName} onChange={e=>setFullName(e.target.value)} placeholder="Tu nombre"/></label>}
      <label>Correo electrónico<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="correo@empresa.cl"/></label>
      <label>Contraseña<input required type="password" minLength={8} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Mínimo 8 caracteres"/></label>
      <button className="primary-button" disabled={busy}>{busy?"Procesando…":authMode==="login"?"Ingresar":"Crear cuenta"}</button>
    </form>
    <button className="text-button" onClick={()=>{setAuthMode(authMode==="login"?"signup":"login");setError("");setNotice("");}}>
      {authMode==="login"?"¿Primera vez? Crear cuenta":"Ya tengo cuenta. Iniciar sesión"}
    </button>
    <p className="tiny-note">Los accesos se asignan por responsabilidades. La primera cuenta registrada podrá activar el rol de administración inicial.</p>
  </section></main>;

  if(!hasAccess) return <main className="screen-center"><section className="notice-card">
    <div className="brand-mark">AGUA<span>LITE</span></div><p className="eyebrow">ACCESO PENDIENTE</p><h1>Tu cuenta está creada</h1>
    <p>Este usuario todavía no tiene un rol asignado en Agua Lite. Si eres la primera cuenta del sistema, cierra sesión y vuelve a ingresar para activar la administración inicial. Si no, solicita al administrador que te asigne tus permisos.</p>
    {error&&<div className="alert error">{error}</div>}<button className="secondary-button" onClick={signOut}>Cerrar sesión</button>
  </section></main>;

  const nav: {id:Tab;label:string;icon:string}[]=[
    {id:"resumen",label:"Resumen",icon:"⌂"},{id:"pedidos",label:"Pedidos",icon:"▤"},
    {id:"clientes",label:"Clientes",icon:"♙"},{id:"flota",label:"Flota",icon:"▰"},
    {id:"inventario",label:"Inventario",icon:"▦"},{id:"finanzas",label:"Finanzas",icon:"$"}
  ];

  return <div className="app-shell">
    <aside className="sidebar"><div className="brand-mark">AGUA<span>LITE</span></div><p className="side-caption">CENTRO DE OPERACIONES</p>
      <nav>{nav.map(n=><button key={n.id} className={"nav-item "+(tab===n.id?"active":"")} onClick={()=>setTab(n.id)}><span>{n.icon}</span>{n.label}</button>)}</nav>
      <div className="sidebar-bottom"><span className="online-dot"/> Conectado <button onClick={signOut}>Salir</button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div><p className="eyebrow">AGUA LITE / OPERACIONES</p><h1>{nav.find(n=>n.id===tab)?.label}</h1></div>
        <div className="user-chip"><span className="avatar">{(user.email||"A").slice(0,1).toUpperCase()}</span><span>{user.email}</span><b>{roles.map(r=>roleLabels[r]||r).join(" · ")}</b></div>
      </header>
      {error&&<div className="alert error">{error}</div>}{notice&&<div className="alert success">{notice}</div>}
      {tab==="resumen"&&<>
        <div className="welcome-row"><div><h2>Panel general</h2><p className="muted">Vista de la operación de Agua Lite · Santiago de Chile</p></div><button className="secondary-button" onClick={()=>{setLoading(true);loadData().catch(e=>{setError(e.message);setLoading(false);});}}>Actualizar datos</button></div>
        <div className="kpi-grid">
          <article className="kpi"><span>Clientes registrados</span><strong>{customers.length}</strong><small>Base de clientes</small></article>
          <article className="kpi"><span>Pedidos abiertos</span><strong>{openOrders}</strong><small>{todayOrders.length} creados hoy</small></article>
          <article className="kpi"><span>Ventas entregadas hoy</span><strong>{money(todaySales)}</strong><small>Valor de pedidos entregados</small></article>
          <article className="kpi"><span>Deuda de clientes</span><strong>{money(totalDebt)}</strong><small>Saldo pendiente calculado</small></article>
        </div>
        <div className="content-grid">
          <section className="panel"><div className="panel-heading"><div><h3>Estado de la flota</h3><p>Camiones registrados y disponibilidad</p></div></div>
            {trucks.map(t=><div className="truck-row" key={t.id}><span className="truck-icon">▰</span><div><b>{t.label}</b><small>{t.code} · {t.operational?"Operativo":"Fuera de servicio"}</small></div><span className={"status "+t.status}>{t.status==="on_route"?"En ruta":t.status==="maintenance"?"Mantención":t.status==="available"?"Disponible":"Inactivo"}</span></div>)}
          </section>
          <section className="panel"><div className="panel-heading"><div><h3>Pedidos recientes</h3><p>Últimos movimientos de venta</p></div></div>
            {orders.slice(0,6).length?<div className="table-wrap"><table><thead><tr><th>Pedido</th><th>Cliente</th><th>Estado</th><th>Total</th></tr></thead><tbody>{orders.slice(0,6).map(o=><tr key={o.id}><td><b>#{o.order_number}</b><span className="cell-sub">{dateTime(o.created_at)}</span></td><td>{customerNames.get(o.customer_id)||"Cliente"}</td><td><span className={"status "+o.status}>{o.status.replaceAll("_"," ")}</span></td><td><b>{money(o.total)}</b></td></tr>)}</tbody></table></div>:<div className="empty-state">Todavía no hay pedidos. Cuando registres el primero aparecerá aquí.</div>}
          </section>
        </div>
        <section className="panel"><div className="panel-heading"><div><h3>Inventario de planta</h3><p>Los saldos comienzan en cero y se alimentan con movimientos registrados</p></div></div>
          <div className="inventory-grid"><div><span>●</span><b>{plantFull}</b><small>Recargas 20 L en stock</small></div><div><span>●</span><b>{plantEmpty}</b><small>Botellones vacíos</small></div><div><span>●</span><b>{trucks.filter(t=>t.status==="on_route").length}</b><small>Camiones en ruta</small></div></div>
        </section>
      </>}
      {tab==="clientes"&&<div className="content-grid">
        <section className="panel"><div className="panel-heading"><div><h3>Nuevo cliente</h3><p>Registra cliente y dirección principal</p></div></div>
          <form className="form-stack" onSubmit={addCustomer}>
            <label>Nombre o razón social<input required value={customerForm.name} onChange={e=>setCustomerForm({...customerForm,name:e.target.value})}/></label>
            <label>Teléfono<input value={customerForm.phone} onChange={e=>setCustomerForm({...customerForm,phone:e.target.value})}/></label>
            <label>Tipo de cliente<select value={customerForm.customer_type} onChange={e=>setCustomerForm({...customerForm,customer_type:e.target.value})}><option value="hogar">Hogar</option><option value="minimarket">Minimarket</option><option value="empresa">Empresa</option></select></label>
            <label>Zona<select value={customerForm.zone_id} onChange={e=>setCustomerForm({...customerForm,zone_id:e.target.value})}><option value="">Seleccionar zona</option>{zones.map(z=><option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
            <label>Dirección<input required value={customerForm.address} onChange={e=>setCustomerForm({...customerForm,address:e.target.value})}/></label>
            <label>Comuna<input value={customerForm.commune} onChange={e=>setCustomerForm({...customerForm,commune:e.target.value})}/></label>
            <label>Referencia<input value={customerForm.reference} onChange={e=>setCustomerForm({...customerForm,reference:e.target.value})}/></label>
            <button className="primary-button" disabled={busy||!isAdmin}>Guardar cliente</button>
            {!isAdmin&&<p className="tiny-note">Tu rol puede consultar clientes, pero no crear registros.</p>}
          </form>
        </section>
        <section className="panel"><div className="panel-heading"><div><h3>Directorio de clientes</h3><p>{customers.length} clientes registrados</p></div></div>
          {customers.length?<div className="table-wrap"><table><thead><tr><th>Cliente</th><th>Teléfono</th><th>Tipo</th></tr></thead><tbody>{customers.map(c=><tr key={c.id}><td><b>{c.name}</b></td><td>{c.phone||"—"}</td><td>{c.customer_type}</td></tr>)}</tbody></table></div>:<div className="empty-state">No hay clientes registrados.</div>}
        </section>
      </div>}
      {tab==="pedidos"&&<section className="panel"><div className="panel-heading"><div><h3>Pedidos</h3><p>Registro y seguimiento de solicitudes</p></div></div>
        {orders.length?<div className="table-wrap"><table><thead><tr><th>Número</th><th>Cliente</th><th>Fecha solicitada</th><th>Estado</th><th>Total</th></tr></thead><tbody>{orders.map(o=><tr key={o.id}><td><b>#{o.order_number}</b></td><td>{customerNames.get(o.customer_id)||"Cliente"}</td><td>{dateTime(o.requested_for)}</td><td><span className={"status "+o.status}>{o.status.replaceAll("_"," ")}</span></td><td><b>{money(o.total)}</b></td></tr>)}</tbody></table></div>:<div className="empty-state">Todavía no hay pedidos registrados.</div>}
      </section>}
      {tab==="flota"&&<section className="panel"><div className="panel-heading"><div><h3>Flota de camiones</h3><p>Estado operativo y disponibilidad</p></div></div>
        <div className="truck-grid">{trucks.map(t=><article className="truck-card" key={t.id}><div className="truck-card-top"><span className="truck-icon">▰</span><span className={"status "+t.status}>{t.status==="on_route"?"En ruta":t.status==="maintenance"?"Mantención":t.status==="available"?"Disponible":"Inactivo"}</span></div><h3>{t.label}</h3><p>{t.plate||t.code}</p><div className="truck-stats"><div><b>{t.operational?"Sí":"No"}</b><small>Operativo</small></div><div><b>{t.status==="on_route"?"Ruta":"—"}</b><small>Estado</small></div><div><b>{t.code}</b><small>Código</small></div></div></article>)}</div>
      </section>}
      {tab==="inventario"&&<div className="stack-column">
        <section className="panel"><div className="panel-heading"><div><h3>Catálogo de productos</h3><p>{products.length} productos activos configurados · existencias calculadas por movimientos</p></div></div>
          <div className="table-wrap"><table><thead><tr><th>Producto</th><th>SKU</th><th>Unidad</th></tr></thead><tbody>{products.map(p=><tr key={p.id}><td><b>{p.name}</b></td><td>{p.sku}</td><td>{p.unit}</td></tr>)}</tbody></table></div>
          {stock.length?<div className="table-wrap"><table><thead><tr><th>Producto</th><th>Código</th><th>Disponible</th></tr></thead><tbody>{stock.map((r,i)=><tr key={i}><td><b>{r.product_name}</b></td><td>{r.sku}</td><td>{r.quantity}</td></tr>)}</tbody></table></div>:<div className="empty-state">No hay movimientos de stock todavía.</div>}
        </section>
        <section className="panel"><div className="panel-heading"><div><h3>Botellones por estado</h3><p>Inventario separado de llenos, vacíos y dañados</p></div></div>
          {containers.length?<div className="table-wrap"><table><thead><tr><th>Tipo</th><th>Estado</th><th>En planta</th></tr></thead><tbody>{containers.map((r,i)=><tr key={i}><td>{r.container_name}</td><td>{r.container_state==="full"?"Lleno":r.container_state==="empty"?"Vacío":"Dañado"}</td><td><b>{r.quantity}</b></td></tr>)}</tbody></table></div>:<div className="empty-state">No hay movimientos de envases todavía.</div>}
        </section>
      </div>}
      {tab==="finanzas"&&<div className="stack-column">
        <div className="kpi-grid"><article className="kpi"><span>Deuda de clientes</span><strong>{money(totalDebt)}</strong><small>Calculada desde cargos y abonos</small></article><article className="kpi"><span>Gastos registrados</span><strong>{expenses.length}</strong><small>Últimos movimientos</small></article></div>
        <section className="panel"><div className="panel-heading"><div><h3>Categorías de gastos</h3><p>Clasificación financiera configurada</p></div></div>
          <div className="table-wrap"><table><thead><tr><th>Categoría</th><th>Clasificación</th></tr></thead><tbody>{expenseCategories.map(c=><tr key={c.id}><td><b>{c.name}</b></td><td>{c.expense_class==="financial"?"Financiero":c.expense_class==="operational"?"Operativo":"Otros"}</td></tr>)}</tbody></table></div>
        </section>
        <section className="panel"><div className="panel-heading"><div><h3>Últimos gastos</h3><p>Montos expresados en pesos chilenos</p></div></div>
          {expenses.length?<div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Descripción</th><th>Monto</th></tr></thead><tbody>{expenses.map(e=><tr key={e.id}><td>{dateTime(e.expense_date)}</td><td>{e.description}</td><td><b>{money(e.amount)}</b></td></tr>)}</tbody></table></div>:<div className="empty-state">Todavía no hay gastos registrados.</div>}
        </section>
      </div>}
      <footer className="footer-note">Agua Lite · Gestión de reparto · Datos almacenados en Supabase · CLP</footer>
    </main>
  </div>;
}
