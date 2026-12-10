/* eslint-disable @typescript-eslint/no-explicit-any -- Supabase Auth and relation payloads are validated by database constraints and RLS. */
"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import DriverWorkspace from "@/components/DriverWorkspace";
import RouteManagement from "@/components/RouteManagement";
import PricingManagement from "@/components/PricingManagement";
import RouteSalesManagement from "@/components/RouteSalesManagement";
import ProductCart, { ProductCartLine } from "@/components/ProductCart";
import { formatCLP, formatChileDateTime, getChileDateISO } from "@/lib/region";

type Row = Record<string, any>;
type Tab = "resumen" | "pedidos" | "clientes" | "flota" | "inventario" | "finanzas" | "rutas" | "tarifas" | "ventas-ruta";
const supabase = createClient();
const money = formatCLP;
const dateTime = formatChileDateTime;
const roleLabels: Record<string,string> = { admin:"Administración", dispatch:"Despacho", driver:"Conductor", helper:"Ayudante", finance:"Finanzas", plant_supervisor:"Supervisor de planta" };
const getOrderPriceKey=(customerType:string|undefined,line:ProductCartLine)=>`${customerType||"sin-cliente"}:${line.product_id}:${line.quantity}`;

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
  const [plantEntries,setPlantEntries] = useState<Row[]>([]);
  const [truckStock,setTruckStock] = useState<Row[]>([]);
  const [truckContainerStock,setTruckContainerStock] = useState<Row[]>([]);
  const [truckLoads,setTruckLoads] = useState<Row[]>([]);
  const [truckReturns,setTruckReturns] = useState<Row[]>([]);
  const [containers,setContainers] = useState<Row[]>([]);
  const [expenses,setExpenses] = useState<Row[]>([]);
  const [expenseCategories,setExpenseCategories] = useState<Row[]>([]);
  const [containerTypes,setContainerTypes] = useState<Row[]>([]);
  const [balances,setBalances] = useState<Row[]>([]);
  const [orderForm,setOrderForm] = useState({customer_id:"",requested_for:""});
  const [orderItems,setOrderItems] = useState<ProductCartLine[]>([]);
  const [orderPricePreview,setOrderPricePreview] = useState<Record<string,number|null>>({});
  const [expenseForm,setExpenseForm] = useState({category_id:"",truck_id:"",amount:"",description:"",method:"cash"});
  const [openingForm,setOpeningForm] = useState({container_type_id:"",full:"0",empty:"0",damaged:"0"});
  const [openingProductItems,setOpeningProductItems] = useState<ProductCartLine[]>([]);
  const [plantEntryForm,setPlantEntryForm] = useState({product_id:"",quantity:"",reason:"purchase",notes:""});
  const [loadForm,setLoadForm] = useState({truck_id:"",container_type_id:"",container_quantity:"0"});
  const [loadProductItems,setLoadProductItems] = useState<ProductCartLine[]>([]);
  const [returnForm,setReturnForm] = useState({truck_id:"",container_type_id:"",full:"0",empty:"0",damaged:"0"});
  const [returnProductItems,setReturnProductItems] = useState<ProductCartLine[]>([]);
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

    const [c,o,t,p,z,s,ct,e,ec,b,types,allStock,allContainerStock,loads,returns,entries] = await Promise.all([
      supabase.from("al_customers").select("id,name,phone,customer_type,zone_id,created_at").order("created_at",{ascending:false}).limit(100),
      supabase.from("al_orders").select("id,order_number,status,total,requested_for,created_at,customer_id").order("created_at",{ascending:false}).limit(100),
      supabase.from("al_trucks").select("id,code,label,status,operational,plate").order("code"),
      supabase.from("al_products").select("id,sku,name,unit,active,returnable_container").eq("active",true).order("name"),
      supabase.from("al_zones").select("id,name").eq("active",true).order("name"),
      supabase.from("al_stock_balances").select("product_id,sku,product_name,location_code,location_name,quantity").eq("location_code","PLANT"),
      supabase.from("al_container_balances").select("container_code,container_name,location_code,location_name,container_state,quantity").eq("location_code","PLANT"),
      supabase.from("al_expenses").select("id,amount,expense_date,description,truck_id,category_id").order("expense_date",{ascending:false}).limit(50),
      supabase.from("al_expense_categories").select("id,code,name,expense_class").eq("active",true).order("name"),
      supabase.from("al_customer_balances").select("customer_id,balance"),
      supabase.from("al_container_types").select("id,code,name,capacity_liters").eq("active",true).order("capacity_liters"),
      supabase.from("al_stock_balances").select("product_id,sku,product_name,location_code,location_name,quantity"),
      supabase.from("al_container_balances").select("container_code,container_name,location_code,location_name,container_state,quantity"),
      supabase.from("al_truck_loads").select("id,truck_id,loaded_at,notes,status").order("loaded_at",{ascending:false}).limit(20),
      supabase.from("al_truck_returns").select("id,truck_id,returned_at,notes").order("returned_at",{ascending:false}).limit(20),
      supabase.from("al_stock_movements").select("id,product_id,quantity,reason,notes,created_at,product:al_products(name,sku)").eq("reference_type","plant_stock_entry").order("created_at",{ascending:false}).limit(20)
    ]);
    for (const result of [c,o,t,p,z,s,ct,e,ec,b,types,allStock,allContainerStock,loads,returns,entries]) if (result.error) throw result.error;
    setCustomers(c.data||[]); setOrders(o.data||[]); setTrucks(t.data||[]); setProducts(p.data||[]); setZones(z.data||[]);
    setStock(s.data||[]); setPlantEntries(entries.data||[]); setContainers(ct.data||[]); setExpenses(e.data||[]); setExpenseCategories(ec.data||[]); setBalances(b.data||[]); setContainerTypes(types.data||[]);
    setTruckStock((allStock.data||[]).filter((row:Row)=>row.location_code!=="PLANT"));
    setTruckContainerStock((allContainerStock.data||[]).filter((row:Row)=>row.location_code!=="PLANT"));
    setTruckLoads(loads.data||[]); setTruckReturns(returns.data||[]);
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
  const today = getChileDateISO();
  const todayOrders = orders.filter(o=>(o.created_at||"").slice(0,10)===today);
  const todaySales = orders.filter(o=>(o.created_at||"").slice(0,10)===today && o.status==="delivered").reduce((sum,o)=>sum+Number(o.total||0),0);
  const openOrders = orders.filter(o=>!["delivered","cancelled"].includes(o.status)).length;
  const customerNames = useMemo(()=>new Map(customers.map(c=>[c.id,c.name])),[customers]);
  const selectedOrderCustomer = useMemo(()=>customers.find(c=>c.id===orderForm.customer_id),[customers,orderForm.customer_id]);
  useEffect(()=>{
    let active=true;
    async function preview(){
      if(!selectedOrderCustomer || !orderItems.length){setOrderPricePreview({});return;}
      setOrderPricePreview({});
      const entries=await Promise.all(orderItems.map(async line=>{
        const key=getOrderPriceKey(selectedOrderCustomer?.customer_type,line);
        if(!line.product_id || !Number.isInteger(Number(line.quantity)) || Number(line.quantity)<1) return [key,null] as const;
        const {data,error}=await supabase.rpc("al_get_price",{p_customer_type:selectedOrderCustomer.customer_type,p_product_id:line.product_id,p_quantity:Number(line.quantity),p_for_date:getChileDateISO()});
        return [key,error||data===null?null:Number(data)] as const;
      }));
      if(active) setOrderPricePreview(Object.fromEntries(entries));
    }
    preview().catch(()=>{if(active)setOrderPricePreview({});});
    return ()=>{active=false;};
  },[selectedOrderCustomer,orderItems]);
  const orderLinePrice=(line:ProductCartLine)=>orderPricePreview[getOrderPriceKey(selectedOrderCustomer?.customer_type,line)];
  const orderPriceByProduct=Object.fromEntries(orderItems.filter(line=>line.product_id).map(line=>[line.product_id,orderLinePrice(line)]));
  const orderPreviewTotal=orderItems.reduce((sum,line)=>sum+(orderLinePrice(line)??0)*Number(line.quantity||0),0);
  const orderPreviewReady=!!selectedOrderCustomer&&orderItems.length>0&&orderItems.every(line=>line.product_id&&Number.isInteger(Number(line.quantity))&&Number(line.quantity)>0&&orderLinePrice(line)!==undefined&&orderLinePrice(line)!==null);
  const displayName = user?.user_metadata?.full_name?.trim() || "Equipo Agua Lite";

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

  async function createOrder(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try {
      const {data,error:e}=await supabase.rpc("al_create_order",{
        p_customer_id:orderForm.customer_id,
        p_items:orderItems.filter(line=>line.product_id&&Number(line.quantity)>0).map(line=>({product_id:line.product_id,quantity:Number(line.quantity)})),
        p_requested_for:orderForm.requested_for?new Date(orderForm.requested_for).toISOString():null,
        p_channel:"manual",p_idempotency_key:crypto.randomUUID()
      });
      if(e) throw e;
      setNotice("Pedido #"+(data?.order_id||"")+" creado. Total: "+money(Number(data?.total||0)));
      setOrderForm({customer_id:"",requested_for:""}); setOrderItems([]); setOrderPricePreview({});
      await loadData();
    } catch(e:any) {setError(e.message||"No se pudo crear el pedido.");}
    finally {setBusy(false);}
  }

  async function recordExpense(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try {
      const {error:e}=await supabase.rpc("al_record_expense",{
        p_category_id:expenseForm.category_id,p_amount:Number(expenseForm.amount),
        p_description:expenseForm.description,p_truck_id:expenseForm.truck_id||null,
        p_payment_method:expenseForm.method,p_paid:true,p_idempotency_key:crypto.randomUUID()
      });
      if(e) throw e;
      setNotice("Gasto registrado correctamente.");
      setExpenseForm({category_id:"",truck_id:"",amount:"",description:"",method:"cash"});
      await loadData();
    } catch(e:any) {setError(e.message||"No se pudo registrar el gasto.");}
    finally {setBusy(false);}
  }

  async function setOpeningInventory(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try {
      const productItems=openingProductItems.filter(line=>line.product_id&&Number(line.quantity)>0).map(line=>({product_id:line.product_id,quantity:Number(line.quantity)}));
      const containerItems=openingForm.container_type_id?[
        {container_type_id:openingForm.container_type_id,container_state:"full",quantity:Number(openingForm.full)},
        {container_type_id:openingForm.container_type_id,container_state:"empty",quantity:Number(openingForm.empty)},
        {container_type_id:openingForm.container_type_id,container_state:"damaged",quantity:Number(openingForm.damaged)}
      ].filter(x=>x.quantity>0):[];
      const {data,error:e}=await supabase.rpc("al_set_opening_inventory",{p_products:productItems,p_containers:containerItems});
      if(e) throw e;
      const addedProducts=Number(data?.created_products||0);
      const addedContainerGroups=Number(data?.created_container_groups||0);
      const skippedProducts: string[]=Array.isArray(data?.skipped_products)?data.skipped_products.map((name:unknown)=>String(name)):[];
      const skippedContainers: string[]=Array.isArray(data?.skipped_container_types)?data.skipped_container_types.map((name:unknown)=>String(name)):[];
      const resultParts:string[]=[];
      if(addedProducts) resultParts.push(addedProducts+" producto(s) nuevo(s) guardado(s)");
      if(addedContainerGroups) resultParts.push(addedContainerGroups+" grupo(s) de botellones guardado(s)");
      if(skippedProducts.length) resultParts.push("productos ya registrados omitidos: "+skippedProducts.join(", "));
      if(skippedContainers.length) resultParts.push("tipos de botellón ya registrados omitidos: "+skippedContainers.join(", "));
      setNotice(resultParts.length
        ?"Inventario inicial procesado: "+resultParts.join("; ")+". No se duplicaron existencias."
        :"No se agregaron existencias: los elementos seleccionados ya tenían inventario inicial registrado.");
      setOpeningProductItems([]);
      setOpeningForm({container_type_id:"",full:"0",empty:"0",damaged:"0"});
      await loadData();
    } catch(e:any) {setError(e.message||"No se pudo establecer el inventario inicial.");}
    finally {setBusy(false);}
  }

  async function addPlantStock(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try {
      const quantity=Number(plantEntryForm.quantity);
      if(!plantEntryForm.product_id) throw new Error("Selecciona un producto.");
      if(!Number.isSafeInteger(quantity)||quantity<=0) throw new Error("La cantidad debe ser un número entero mayor que cero.");
      const {data,error:e}=await supabase.rpc("al_add_plant_stock",{
        p_product_id:plantEntryForm.product_id,
        p_quantity:quantity,
        p_reason:plantEntryForm.reason,
        p_notes:plantEntryForm.notes.trim()||null,
        p_idempotency_key:crypto.randomUUID()
      });
      if(e) throw e;
      setNotice(data?.duplicate?"Este ingreso ya había sido registrado; no se volvió a sumar.":"Existencias agregadas correctamente a Planta / Bodega.");
      setPlantEntryForm({product_id:"",quantity:"",reason:"purchase",notes:""});
      await loadData();
    } catch(e:any) {setError(e.message||"No se pudieron agregar las existencias.");}
    finally {setBusy(false);}
  }

  async function loadTruck(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try {
      const productsToLoad=loadProductItems.filter(line=>line.product_id&&Number(line.quantity)>0).map(line=>({product_id:line.product_id,quantity:Number(line.quantity)}));
      const containersToLoad=loadForm.container_type_id&&Number(loadForm.container_quantity)>0
        ?[{container_type_id:loadForm.container_type_id,quantity:Number(loadForm.container_quantity)}]:[];
      if(!productsToLoad.length&&!containersToLoad.length) throw new Error("Indica al menos un producto o botellón lleno.");
      const {error:e}=await supabase.rpc("al_register_truck_load",{
        p_truck_id:loadForm.truck_id,p_products:productsToLoad,p_full_containers:containersToLoad,
        p_idempotency_key:crypto.randomUUID()
      });
      if(e) throw e;
      setNotice("Carga registrada y guardada en el inventario del camión. No se creó ni inició ninguna ruta; créala desde Rutas y equipo.");
      setLoadForm({truck_id:"",container_type_id:"",container_quantity:"0"}); setLoadProductItems([]);
      await loadData();
    } catch(e:any) {setError(e.message||"No se pudo registrar la carga.");}
    finally {setBusy(false);}
  }

  async function receiveReturn(event:FormEvent) {
    event.preventDefault();setBusy(true);setError("");setNotice("");
    try {
      const productItems=returnProductItems.filter(line=>line.product_id&&Number(line.quantity)>0).map(line=>({product_id:line.product_id,quantity:Number(line.quantity)}));
      const containerItems=returnForm.container_type_id?[
        {container_type_id:returnForm.container_type_id,container_state:"full",quantity:Number(returnForm.full)},
        {container_type_id:returnForm.container_type_id,container_state:"empty",quantity:Number(returnForm.empty)},
        {container_type_id:returnForm.container_type_id,container_state:"damaged",quantity:Number(returnForm.damaged)}
      ].filter(x=>x.quantity>0):[];
      const {error:e}=await supabase.rpc("al_receive_truck_return",{
        p_truck_id:returnForm.truck_id,p_products:productItems,p_containers:containerItems,
        p_idempotency_key:crypto.randomUUID()
      });
      if(e) throw e;
      setNotice("Devolución registrada. Solo las cantidades indicadas se trasladaron a planta; los productos y envases restantes continúan en el inventario del camión.");
      setReturnForm({truck_id:"",container_type_id:"",full:"0",empty:"0",damaged:"0"}); setReturnProductItems([]);
      await loadData();
    } catch(e:any) {setError(e.message||"No se pudo registrar la devolución.");}
    finally {setBusy(false);}
  }

  async function signOut(){await supabase.auth.signOut();setTab("resumen");}

  if(loading) return <div className="screen-center"><div className="loader"/><p>Conectando con Agua Lite…</p></div>;

  if(!user) return <main className="auth-shell"><section className="auth-card">
    <div className="brand-mark">AGUA<span>LITE</span></div><p className="eyebrow">SANTIAGO DE CHILE · OPERACIONES</p>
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
    <p className="tiny-note">Si eres conductor o ayudante, crea tu propia cuenta con tu correo y contraseña. Administración activará tu rol desde Rutas y equipo; después podrás ingresar aquí y ver tu ruta asignada. La primera cuenta podrá activar la administración inicial.</p>
  </section></main>;

  if(!hasAccess) return <main className="screen-center"><section className="notice-card">
    <div className="brand-mark">AGUA<span>LITE</span></div><p className="eyebrow">ACCESO PENDIENTE</p><h1>Tu cuenta está creada</h1>
    <p>Este usuario todavía no tiene un rol asignado en Agua Lite. Si eres la primera cuenta del sistema, cierra sesión y vuelve a ingresar para activar la administración inicial. Si no, solicita al administrador que te asigne tus permisos.</p>
    <div className="pending-account"><span>CUENTA ACTIVA</span><strong>{displayName}</strong><small>{user.email}</small><small>Sin permisos asignados</small></div>
    {error&&<div className="alert error">{error}</div>}<button className="account-signout" onClick={signOut}>Cerrar sesión</button>
  </section></main>;

  if (!isAdmin && (roles.includes("driver") || roles.includes("helper"))) return <DriverWorkspace user={user} roles={roles} onSignOut={signOut}/>;

  const nav: {id:Tab;label:string;icon:string}[]=[
    {id:"resumen",label:"Resumen",icon:"⌂"},{id:"pedidos",label:"Pedidos",icon:"▤"},
    {id:"clientes",label:"Clientes",icon:"♙"},{id:"flota",label:"Flota",icon:"▰"},
    {id:"inventario",label:"Inventario",icon:"▦"},{id:"finanzas",label:"Finanzas",icon:"$"},
    ...(isAdmin?[{id:"rutas" as Tab,label:"Rutas y equipo",icon:"➤"},{id:"ventas-ruta" as Tab,label:"Ventas de ruta",icon:"↗"},{id:"tarifas" as Tab,label:"Tarifas y precios",icon:"$"}]:[])
  ];

  return <div className="app-shell">
    <aside className="sidebar"><div className="brand-mark">AGUA<span>LITE</span></div><p className="side-caption">CENTRO DE OPERACIONES</p>
      <nav>{nav.map(n=><button key={n.id} className={"nav-item "+(tab===n.id?"active":"")} onClick={()=>setTab(n.id)}><span>{n.icon}</span>{n.label}</button>)}</nav>
      <div className="sidebar-bottom"><span className="online-dot"/> Conectado <button onClick={signOut}>Salir</button></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div><p className="eyebrow">AGUA LITE / OPERACIONES</p><h1>{nav.find(n=>n.id===tab)?.label}</h1></div>
        <div className="account-area"><div className="user-chip"><span className="avatar">{(user.email||"A").slice(0,1).toUpperCase()}</span><div className="account-identity"><strong>{displayName}</strong><span>{user.email}</span><b>{roles.map(r=>roleLabels[r]||r).join(" · ")}</b></div></div><button className="account-signout" onClick={signOut}>Cerrar sesión</button></div>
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
            <label>Teléfono de Chile<input type="tel" inputMode="tel" autoComplete="tel" placeholder="+56 9 1234 5678" value={customerForm.phone} onChange={e=>setCustomerForm({...customerForm,phone:e.target.value})}/></label>
            <label>Tipo de cliente<select value={customerForm.customer_type} onChange={e=>setCustomerForm({...customerForm,customer_type:e.target.value})}><option value="hogar">Hogar</option><option value="minimarket">Minimarket</option><option value="empresa">Empresa</option></select></label>
            <label>Comuna o sector de reparto<select required value={customerForm.zone_id} onChange={e=>{const selected=zones.find(z=>z.id===e.target.value);setCustomerForm({...customerForm,zone_id:e.target.value,commune:selected?.name||""});}}><option value="">Seleccionar comuna</option>{zones.map(z=><option key={z.id} value={z.id}>{z.name}</option>)}</select></label>
            <label>Dirección<input required placeholder="Calle, número, departamento o local" autoComplete="street-address" value={customerForm.address} onChange={e=>setCustomerForm({...customerForm,address:e.target.value})}/></label>
            <label>Referencia<input value={customerForm.reference} onChange={e=>setCustomerForm({...customerForm,reference:e.target.value})}/></label>
            <button className="primary-button" disabled={busy||!isAdmin}>Guardar cliente</button>
            {!isAdmin&&<p className="tiny-note">Tu rol puede consultar clientes, pero no crear registros.</p>}
          </form>
        </section>
        <section className="panel"><div className="panel-heading"><div><h3>Directorio de clientes</h3><p>{customers.length} clientes registrados</p></div></div>
          {customers.length?<div className="table-wrap"><table><thead><tr><th>Cliente</th><th>Teléfono</th><th>Tipo</th></tr></thead><tbody>{customers.map(c=><tr key={c.id}><td><b>{c.name}</b></td><td>{c.phone||"—"}</td><td>{c.customer_type}</td></tr>)}</tbody></table></div>:<div className="empty-state">No hay clientes registrados.</div>}
        </section>
      </div>}
      {tab==="pedidos"&&<div className="content-grid">
        <section className="panel"><div className="panel-heading"><div><h3>Crear pedido</h3><p>El precio se calcula con la tarifa configurada</p></div></div>
          <form className="form-stack" onSubmit={createOrder}>
            <label>Cliente<select required value={orderForm.customer_id} onChange={e=>setOrderForm({...orderForm,customer_id:e.target.value})}><option value="">Seleccionar cliente</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name} · {c.customer_type}</option>)}</select></label>
            {selectedOrderCustomer&&<div className="cart-pricing-context"><span>Tarifa automática aplicada</span><strong>{({hogar:"Hogar",minimarket:"Minimarket",empresa:"Empresa"} as Record<string,string>)[selectedOrderCustomer.customer_type]||selectedOrderCustomer.customer_type}</strong><small>Los precios se calculan según el tipo de cliente, producto y cantidad.</small></div>}
            <ProductCart title="Carrito del pedido" products={products} items={orderItems} onChange={setOrderItems} priceByProduct={orderPriceByProduct} formatPrice={money}/>
            {orderItems.length>0&&<div className="cart-summary"><div><span>Productos agregados</span><b>{orderItems.length}</b></div>{orderItems.map((line,i)=>{const unitPrice=orderLinePrice(line);return <div key={i}><span>{products.find(p=>p.id===line.product_id)?.name||"Selecciona producto"} × {line.quantity}{unitPrice!=null?<small className="cart-line-unit-price"> {money(unitPrice)} c/u</small>:null}</span><b>{unitPrice!=null?money(unitPrice*Number(line.quantity)):unitPrice===null?"Sin tarifa":"Calculando…"}</b></div>;})}<div className="cart-total"><span>Total estimado</span><strong>{orderPreviewReady?money(orderPreviewTotal):!selectedOrderCustomer?"Selecciona un cliente": "Revisa las tarifas pendientes"}</strong></div></div>}
            <label>Fecha solicitada<input type="datetime-local" value={orderForm.requested_for} onChange={e=>setOrderForm({...orderForm,requested_for:e.target.value})}/></label>
            <button className="primary-button" disabled={busy||!isAdmin&&!roles.includes("dispatch")||!selectedOrderCustomer||!orderPreviewReady}>Crear pedido</button>
            <p className="tiny-note">La tarifa se selecciona automáticamente con el tipo del cliente. El total se vuelve a validar en el servidor antes de guardar el pedido.</p>
          </form>
        </section>
        <section className="panel"><div className="panel-heading"><div><h3>Pedidos</h3><p>Registro y seguimiento de solicitudes</p></div></div>
          {orders.length?<div className="table-wrap"><table><thead><tr><th>Número</th><th>Cliente</th><th>Fecha solicitada</th><th>Estado</th><th>Total</th></tr></thead><tbody>{orders.map(o=><tr key={o.id}><td><b>#{o.order_number}</b></td><td>{customerNames.get(o.customer_id)||"Cliente"}</td><td>{dateTime(o.requested_for)}</td><td><span className={"status "+o.status}>{o.status.replaceAll("_"," ")}</span></td><td><b>{money(o.total)}</b></td></tr>)}</tbody></table></div>:<div className="empty-state">Todavía no hay pedidos registrados.</div>}
        </section>
      </div>}
      {tab==="flota"&&<div className="stack-column">
        <section className="panel"><div className="panel-heading"><div><h3>Flota e inventario por camión</h3><p>Existencias actuales según movimientos registrados; cargar no inicia una ruta.</p></div><button className="secondary-button" onClick={()=>{setLoading(true);loadData().catch(e=>{setError(e.message||"No se pudieron actualizar los camiones.");setLoading(false);});}}>Actualizar</button></div>
          <div className="truck-grid">{trucks.map(t=>{
            const productsHere=truckStock.filter(row=>row.location_code===t.code&&Number(row.quantity)!==0);
            const containersHere=truckContainerStock.filter(row=>row.location_code===t.code&&Number(row.quantity)!==0);
            return <article className="truck-card" key={t.id}><div className="truck-card-top"><span className="truck-icon">▰</span><span className={"status "+t.status}>{t.status==="on_route"?"En ruta":t.status==="maintenance"?"Mantención":t.status==="available"?"Disponible":"Inactivo"}</span></div><h3>{t.label}</h3><p>{t.plate||t.code}</p><div className="truck-stats"><div><b>{t.operational?"Sí":"No"}</b><small>Operativo</small></div><div><b>{t.status==="on_route"?"Ruta":"—"}</b><small>Estado</small></div><div><b>{t.code}</b><small>Código</small></div></div>
              <div className="truck-inventory"><b>Productos en el camión</b>{productsHere.length?productsHere.map((row:Row)=><div key={row.product_id}><span>{row.product_name}</span><strong>{row.quantity}</strong></div>):<small>Sin productos registrados.</small>}
                <b>Envases por estado</b>{containersHere.length?containersHere.map((row:Row,i:number)=><div key={row.container_code+row.container_state+i}><span>{row.container_name} · {row.container_state==="full"?"Llenos":row.container_state==="empty"?"Vacíos":"Dañados"}</span><strong>{row.quantity}</strong></div>):<small>Sin envases registrados.</small>}
              </div>
            </article>;
          })}</div>
        </section>
        <section className="panel"><div className="panel-heading"><div><h3>Movimientos recientes de camiones</h3><p>Historial de cargas y devoluciones registradas</p></div></div>
          <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Camión</th><th>Movimiento</th><th>Observación</th></tr></thead><tbody>
            {[...truckLoads.map(row=>({...row,movementAt:row.loaded_at,movementLabel:"Carga"})),...truckReturns.map(row=>({...row,movementAt:row.returned_at,movementLabel:"Devolución"}))].sort((a,b)=>new Date(b.movementAt).getTime()-new Date(a.movementAt).getTime()).slice(0,20).map((row,index)=><tr key={row.movementLabel+row.movementAt+index}><td>{dateTime(row.movementAt)}</td><td>{trucks.find(t=>t.id===(row as Row).truck_id)?.label||"Camión"}</td><td><b>{row.movementLabel}</b></td><td>{(row as Row).notes||"—"}</td></tr>)}
          </tbody></table></div>
          {!truckLoads.length&&!truckReturns.length&&<div className="empty-state">Todavía no hay cargas ni devoluciones registradas.</div>}
        </section>
      </div>}
      {tab==="inventario"&&<div className="stack-column">
        {isAdmin&&<div className="content-grid">
          <section className="panel"><div className="panel-heading"><div><h3>Inventario inicial</h3><p>Solo se registra una vez por producto y tipo de envase</p></div></div>
            <form className="form-stack" onSubmit={setOpeningInventory}>
              <ProductCart title="Productos de inventario inicial" products={products} items={openingProductItems} onChange={setOpeningProductItems} quantityLabel="Unidades"/>
              <label>Tipo de botellón<select value={openingForm.container_type_id} onChange={e=>setOpeningForm({...openingForm,container_type_id:e.target.value})}><option value="">Sin envases</option>{containerTypes.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
              <label>Botellones llenos<input type="number" min="0" value={openingForm.full} onChange={e=>setOpeningForm({...openingForm,full:e.target.value})}/></label>
              <label>Botellones vacíos<input type="number" min="0" value={openingForm.empty} onChange={e=>setOpeningForm({...openingForm,empty:e.target.value})}/></label>
              <label>Botellones dañados<input type="number" min="0" value={openingForm.damaged} onChange={e=>setOpeningForm({...openingForm,damaged:e.target.value})}/></label>
              <button className="primary-button" disabled={busy||(!openingProductItems.some(line=>line.product_id&&Number(line.quantity)>0)&&!openingForm.container_type_id)}>Establecer inventario inicial</button>
            </form>
          </section>
          <section className="panel plant-stock-entry-panel"><div className="panel-heading"><div><h3>Agregar existencias a planta</h3><p>Registra compras y reposiciones las veces que lo necesites. No modifica el inventario inicial.</p></div></div>
            <form className="form-stack" onSubmit={addPlantStock}>
              <label>Producto<select required value={plantEntryForm.product_id} onChange={e=>setPlantEntryForm({...plantEntryForm,product_id:e.target.value})}><option value="">Seleccionar producto</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
              {plantEntryForm.product_id&&<p className="cell-sub">Existencia actual en planta: <b>{Number(stock.find(r=>r.product_id===plantEntryForm.product_id)?.quantity||0)} unidades</b></p>}
              <label>Cantidad que ingresa<input required type="number" min="1" step="1" inputMode="numeric" value={plantEntryForm.quantity} onChange={e=>setPlantEntryForm({...plantEntryForm,quantity:e.target.value})} placeholder="Ej. 50"/></label>
              <label>Motivo<select value={plantEntryForm.reason} onChange={e=>setPlantEntryForm({...plantEntryForm,reason:e.target.value})}><option value="purchase">Compra</option><option value="replenishment">Reposición</option><option value="adjustment">Ajuste positivo</option><option value="other">Otro</option></select></label>
              <label>Nota (opcional)<textarea rows={2} value={plantEntryForm.notes} onChange={e=>setPlantEntryForm({...plantEntryForm,notes:e.target.value})} placeholder="Proveedor, factura o detalle del ingreso"/></label>
              <button className="primary-button" disabled={busy||!plantEntryForm.product_id||!plantEntryForm.quantity||Number(plantEntryForm.quantity)<=0}>Agregar existencias</button>
            </form>
          </section>
          <section className="panel"><div className="panel-heading"><div><h3>Cargar camión</h3><p>Traslada existencias de planta al camión</p></div></div><p className="tiny-note">Esta acción solo mueve inventario. No crea ni inicia rutas. Para asignar un recorrido, utiliza Rutas y equipo.</p>
            <form className="form-stack" onSubmit={loadTruck}>
              <label>Camión<select required value={loadForm.truck_id} onChange={e=>setLoadForm({...loadForm,truck_id:e.target.value})}><option value="">Seleccionar camión</option>{trucks.filter(t=>t.operational&&t.status==="available").map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
              <ProductCart title="Productos que se cargarán al camión" products={products} items={loadProductItems} onChange={setLoadProductItems} quantityLabel="Unidades"/>
              <label>Tipo de botellón lleno<select value={loadForm.container_type_id} onChange={e=>setLoadForm({...loadForm,container_type_id:e.target.value})}><option value="">Sin botellones</option>{containerTypes.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
              <label>Cantidad de botellones<input type="number" min="0" value={loadForm.container_quantity} onChange={e=>setLoadForm({...loadForm,container_quantity:e.target.value})}/></label>
              <button className="primary-button" disabled={busy||!loadForm.truck_id}>Registrar carga</button>
            </form>
          </section>
        </div>}
        {isAdmin&&<section className="panel"><div className="panel-heading"><div><h3>Registrar devolución o descarga parcial</h3><p>Solo se trasladan a planta las cantidades que realmente se descargan. Lo demás permanece en el camión.</p></div></div>
          <form className="form-stack" onSubmit={receiveReturn}>
            <label>Camión<select required value={returnForm.truck_id} onChange={e=>setReturnForm({...returnForm,truck_id:e.target.value})}><option value="">Seleccionar camión</option>{trucks.filter(t=>t.operational).map(t=><option key={t.id} value={t.id}>{t.label} · {t.code}</option>)}</select></label>
            <ProductCart title="Productos sobrantes que regresan a planta" products={products} items={returnProductItems} onChange={setReturnProductItems} quantityLabel="Unidades"/>
            <label>Tipo de botellón<select value={returnForm.container_type_id} onChange={e=>setReturnForm({...returnForm,container_type_id:e.target.value})}><option value="">Sin envases</option>{containerTypes.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
            <label>Llenos sobrantes<input type="number" min="0" value={returnForm.full} onChange={e=>setReturnForm({...returnForm,full:e.target.value})}/></label>
            <label>Vacíos recogidos que regresan<input type="number" min="0" value={returnForm.empty} onChange={e=>setReturnForm({...returnForm,empty:e.target.value})}/></label>
            <label>Dañados que regresan<input type="number" min="0" value={returnForm.damaged} onChange={e=>setReturnForm({...returnForm,damaged:e.target.value})}/></label>
            <button className="primary-button" disabled={busy||!returnForm.truck_id}>Registrar cantidades descargadas en planta</button>
          </form>
        </section>}
        <section className="panel"><div className="panel-heading"><div><h3>Catálogo de productos</h3><p>{products.length} productos activos configurados · existencias calculadas por movimientos</p></div></div>
          <div className="table-wrap"><table><thead><tr><th>Producto</th><th>SKU</th><th>Unidad</th></tr></thead><tbody>{products.map(p=><tr key={p.id}><td><b>{p.name}</b></td><td>{p.sku}</td><td>{p.unit}</td></tr>)}</tbody></table></div>
          {stock.length?<div className="table-wrap"><table><thead><tr><th>Producto</th><th>Código</th><th>Disponible</th></tr></thead><tbody>{stock.map((r,i)=><tr key={i}><td><b>{r.product_name}</b></td><td>{r.sku}</td><td>{r.quantity}</td></tr>)}</tbody></table></div>:<div className="empty-state">No hay movimientos de stock todavía.</div>}
        </section>
        {isAdmin&&<section className="panel"><div className="panel-heading"><div><h3>Historial de ingresos a planta</h3><p>Últimos 20 ingresos registrados, con su motivo y fecha.</p></div></div>
          {plantEntries.length?<div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Producto</th><th>Motivo</th><th>Cantidad</th><th>Nota</th></tr></thead><tbody>{plantEntries.map(r=>{const product=Array.isArray(r.product)?r.product[0]:r.product;const reasonLabels:Record<string,string>={purchase:"Compra",replenishment:"Reposición",adjustment:"Ajuste positivo",other:"Otro"};return <tr key={r.id}><td>{dateTime(r.created_at)}</td><td><b>{product?.name||"Producto"}</b><span className="cell-sub">{product?.sku||""}</span></td><td>{reasonLabels[r.reason]||r.reason||"—"}</td><td><b>+{r.quantity}</b></td><td>{r.notes||"—"}</td></tr>;})}</tbody></table></div>:<div className="empty-state">Todavía no hay ingresos adicionales registrados.</div>}
        </section>}
        <section className="panel"><div className="panel-heading"><div><h3>Botellones por estado</h3><p>Inventario separado de llenos, vacíos y dañados</p></div></div>
          {containers.length?<div className="table-wrap"><table><thead><tr><th>Tipo</th><th>Estado</th><th>En planta</th></tr></thead><tbody>{containers.map((r,i)=><tr key={i}><td>{r.container_name}</td><td>{r.container_state==="full"?"Lleno":r.container_state==="empty"?"Vacío":"Dañado"}</td><td><b>{r.quantity}</b></td></tr>)}</tbody></table></div>:<div className="empty-state">No hay movimientos de envases todavía.</div>}
        </section>
      </div>}
      {tab==="rutas"&&isAdmin&&<RouteManagement/>}
      {tab==="ventas-ruta"&&isAdmin&&<RouteSalesManagement/>}
      {tab==="tarifas"&&isAdmin&&<PricingManagement/>}
      {tab==="finanzas"&&<div className="stack-column">
        {(isAdmin||roles.includes("finance")||roles.includes("driver"))&&<section className="panel"><div className="panel-heading"><div><h3>Registrar gasto</h3><p>Asocia el gasto al negocio o a un camión</p></div></div>
          <form className="form-stack" onSubmit={recordExpense}>
            <label>Categoría<select required value={expenseForm.category_id} onChange={e=>setExpenseForm({...expenseForm,category_id:e.target.value})}><option value="">Seleccionar categoría</option>{expenseCategories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>Camión (opcional)<select value={expenseForm.truck_id} onChange={e=>setExpenseForm({...expenseForm,truck_id:e.target.value})}><option value="">Gasto general</option>{trucks.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
            <label>Monto en CLP<input required type="number" min="1" step="1" value={expenseForm.amount} onChange={e=>setExpenseForm({...expenseForm,amount:e.target.value})}/></label>
            <label>Descripción<input required value={expenseForm.description} onChange={e=>setExpenseForm({...expenseForm,description:e.target.value})}/></label>
            <label>Método de pago<select value={expenseForm.method} onChange={e=>setExpenseForm({...expenseForm,method:e.target.value})}><option value="cash">Efectivo</option><option value="bank_transfer">Transferencia</option></select></label>
            <button className="primary-button" disabled={busy||!expenseForm.category_id}>Guardar gasto</button>
          </form>
        </section>}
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
