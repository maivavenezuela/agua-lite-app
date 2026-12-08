"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCLP, formatChileDateTime, getChileDateISO } from "@/lib/region";

type Product = { id: string; sku: string; name: string; unit: string; active: boolean };
type HistoryEntry = { id: string; entity_type: "price_list" | "price_rule"; entity_id: string; action: "INSERT" | "UPDATE" | "DELETE"; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; changed_by: string | null; changed_at: string };
type PriceList = {
  id: string; name: string; customer_type: string; priority: number;
  valid_from: string; valid_to: string | null; active: boolean;
};
type PriceRule = {
  id: string; price_list_id: string; product_id: string; min_quantity: number;
  max_quantity: number | null; unit_price: number; valid_from: string;
  valid_to: string | null; active: boolean;
};
const supabase = createClient();
const customerTypes = [
  { value: "hogar", label: "Hogar" },
  { value: "minimarket", label: "Minimarket" },
  { value: "empresa", label: "Empresa / mayorista" },
  { value: "otro", label: "Otro" },
  { value: "todos", label: "Todos los clientes" }
];

const blankList = () => ({
  id: "", name: "", customer_type: "hogar", priority: "10",
  valid_from: getChileDateISO(), valid_to: "", active: true
});
const blankRule = (listId = "") => ({
  id: "", price_list_id: listId, product_id: "", min_quantity: "1",
  max_quantity: "", unit_price: "", valid_from: getChileDateISO(),
  valid_to: "", active: true
});

export default function PricingManagement() {
  const [lists, setLists] = useState<PriceList[]>([]);
  const [rules, setRules] = useState<PriceRule[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [selectedList, setSelectedList] = useState("");
  const [filterType, setFilterType] = useState("todos");
  const [listDraft, setListDraft] = useState(blankList());
  const [ruleDraft, setRuleDraft] = useState(blankRule());
  const [editingList, setEditingList] = useState(false);
  const [editingRule, setEditingRule] = useState(false);
  const [showListForm, setShowListForm] = useState(false);
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [listResult, productResult, historyResult] = await Promise.all([
        supabase.from("al_price_lists")
          .select("id,name,customer_type,priority,valid_from,valid_to,active")
          .order("customer_type").order("priority").order("name"),
        supabase.from("al_products")
          .select("id,sku,name,unit,active").eq("active", true).order("name"),
        supabase.from("al_price_history")
          .select("id,entity_type,entity_id,action,old_data,new_data,changed_by,changed_at")
          .order("changed_at", { ascending: false }).limit(100)
      ]);
      if (listResult.error) throw listResult.error;
      if (productResult.error) throw productResult.error;
      if (historyResult.error) throw historyResult.error;
      const nextLists = (listResult.data || []) as PriceList[];
      setLists(nextLists);
      setProducts((productResult.data || []) as Product[]);
      setHistory((historyResult.data || []) as HistoryEntry[]);
      const nextSelected = nextLists.some((list) => list.id === selectedList)
        ? selectedList : nextLists[0]?.id || "";
      setSelectedList(nextSelected);
      if (!nextSelected) setRules([]);
      else {
        const ruleResult = await supabase.from("al_price_rules")
          .select("id,price_list_id,product_id,min_quantity,max_quantity,unit_price,valid_from,valid_to,active")
          .eq("price_list_id", nextSelected)
          .order("product_id").order("min_quantity");
        if (ruleResult.error) throw ruleResult.error;
        setRules((ruleResult.data || []) as PriceRule[]);
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las tarifas.");
    } finally {
      setLoading(false);
    }
  }, [selectedList]);

  useEffect(() => { void load(); }, [load]);

  const selected = useMemo(
    () => lists.find((list) => list.id === selectedList) || null,
    [lists, selectedList]
  );
  const visibleLists = lists.filter((list) => filterType === "todos" || list.customer_type === filterType);
  const productNames = useMemo(() => new Map(products.map((product) => [product.id, product.name])), [products]);

  async function saveList(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const payload = {
        name: listDraft.name.trim(),
        customer_type: listDraft.customer_type,
        priority: Number(listDraft.priority),
        valid_from: listDraft.valid_from,
        valid_to: listDraft.valid_to || null,
        active: listDraft.active
      };
      if (!payload.name || !payload.valid_from || !Number.isInteger(payload.priority)) {
        throw new Error("Completa el nombre, la prioridad y la fecha de inicio.");
      }
      if (payload.valid_to && payload.valid_to < payload.valid_from) {
        throw new Error("La fecha final no puede ser anterior a la fecha inicial.");
      }
      const result = editingList
        ? await supabase.from("al_price_lists").update(payload).eq("id", listDraft.id)
        : await supabase.from("al_price_lists").insert(payload);
      if (result.error) throw result.error;
      setNotice(editingList ? "Lista de precios actualizada." : "Lista de precios creada.");
      setShowListForm(false); setEditingList(false); setListDraft(blankList());
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la lista.");
    } finally { setBusy(false); }
  }

  async function saveRule(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const min = Number(ruleDraft.min_quantity);
      const max = ruleDraft.max_quantity === "" ? null : Number(ruleDraft.max_quantity);
      const price = Number(ruleDraft.unit_price);
      if (!ruleDraft.price_list_id || !ruleDraft.product_id || !Number.isInteger(min) || min < 1 ||
          (max !== null && (!Number.isInteger(max) || max < min)) ||
          !Number.isInteger(price) || price < 0 || !ruleDraft.valid_from) {
        throw new Error("Revisa producto, cantidades, precio y vigencia. Usa cantidades enteras y precios en CLP.");
      }
      if (ruleDraft.valid_to && ruleDraft.valid_to < ruleDraft.valid_from) {
        throw new Error("La fecha final no puede ser anterior a la fecha inicial.");
      }
      const conflicts = rules.filter((rule) => rule.id !== ruleDraft.id && rule.active &&
        rule.product_id === ruleDraft.product_id &&
        rule.valid_from <= (ruleDraft.valid_to || "9999-12-31") &&
        (rule.valid_to || "9999-12-31") >= ruleDraft.valid_from &&
        min <= (rule.max_quantity ?? Number.MAX_SAFE_INTEGER) &&
        (max ?? Number.MAX_SAFE_INTEGER) >= rule.min_quantity);
      if (conflicts.length) {
        throw new Error("Este producto ya tiene un tramo de cantidad que se cruza con esas fechas. Ajusta el tramo o la vigencia.");
      }
      const payload = {
        price_list_id: ruleDraft.price_list_id,
        product_id: ruleDraft.product_id,
        min_quantity: min,
        max_quantity: max,
        unit_price: price,
        valid_from: ruleDraft.valid_from,
        valid_to: ruleDraft.valid_to || null,
        active: ruleDraft.active
      };
      const result = editingRule
        ? await supabase.from("al_price_rules").update(payload).eq("id", ruleDraft.id)
        : await supabase.from("al_price_rules").insert(payload);
      if (result.error) throw result.error;
      setNotice(editingRule ? "Regla de precio actualizada." : "Regla de precio creada.");
      setShowRuleForm(false); setEditingRule(false); setRuleDraft(blankRule(selectedList));
      await load();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la regla.");
    } finally { setBusy(false); }
  }

  function editList(list: PriceList) {
    setListDraft({
      id: list.id, name: list.name, customer_type: list.customer_type,
      priority: String(list.priority), valid_from: list.valid_from,
      valid_to: list.valid_to || "", active: list.active
    });
    setEditingList(true); setShowListForm(true); setShowRuleForm(false);
  }

  function editRule(rule: PriceRule) {
    setRuleDraft({
      id: rule.id, price_list_id: rule.price_list_id, product_id: rule.product_id,
      min_quantity: String(rule.min_quantity), max_quantity: rule.max_quantity === null ? "" : String(rule.max_quantity),
      unit_price: String(rule.unit_price), valid_from: rule.valid_from,
      valid_to: rule.valid_to || "", active: rule.active
    });
    setEditingRule(true); setShowRuleForm(true); setShowListForm(false);
  }

  async function toggleList(list: PriceList) {
    const action = list.active ? "desactivar" : "activar";
    if (!window.confirm(`¿Quieres ${action} la lista “${list.name}”?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: updateError } = await supabase.from("al_price_lists")
        .update({ active: !list.active }).eq("id", list.id);
      if (updateError) throw updateError;
      setNotice(`Lista ${list.active ? "desactivada" : "activada"}.`);
      await load();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "No se pudo cambiar el estado."); }
    finally { setBusy(false); }
  }

  async function deleteList(list: PriceList) {
    const listRules = rules.filter((rule) => rule.price_list_id === list.id);
    if (listRules.length) {
      setError("No puedes eliminar una lista que todavía contiene reglas. Elimina o conserva sus tarifas y desactiva la lista.");
      return;
    }
    if (!window.confirm(`¿Eliminar definitivamente la lista “${list.name}”? El cambio quedará guardado en el historial.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: deleteError } = await supabase.from("al_price_lists").delete().eq("id", list.id);
      if (deleteError) throw deleteError;
      setNotice("Lista eliminada. El movimiento quedó registrado en el historial.");
      setSelectedList("");
      await load();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "No se pudo eliminar la lista."); }
    finally { setBusy(false); }
  }

  async function toggleRule(rule: PriceRule) {
    const action = rule.active ? "desactivar" : "activar";
    if (!window.confirm(`¿Quieres ${action} esta tarifa de ${productNames.get(rule.product_id) || "producto"}?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: updateError } = await supabase.from("al_price_rules")
        .update({ active: !rule.active }).eq("id", rule.id);
      if (updateError) throw updateError;
      setNotice(`Tarifa ${rule.active ? "desactivada" : "activada"}.`);
      await load();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "No se pudo cambiar el estado."); }
    finally { setBusy(false); }
  }

  async function deleteRule(rule: PriceRule) {
    if (!window.confirm("¿Eliminar definitivamente esta regla? El cambio quedará guardado en el historial. Los pedidos anteriores conservarán sus importes.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: deleteError } = await supabase.from("al_price_rules").delete().eq("id", rule.id);
      if (deleteError) throw deleteError;
      setNotice("Regla eliminada. El movimiento quedó registrado en el historial.");
      await load();
    } catch (e: unknown) { setError(e instanceof Error ? e.message : "No se pudo eliminar la regla."); }
    finally { setBusy(false); }
  }

  function openNewRule() {
    if (!selectedList) return;
    setRuleDraft(blankRule(selectedList)); setEditingRule(false);
    setShowRuleForm(true); setShowListForm(false);
  }

  const historyLabel = (entry: HistoryEntry) => {
    const data = entry.new_data || entry.old_data || {};
    if (entry.entity_type === "price_list") return typeof data.name === "string" ? data.name : "Lista de precios";
    return productNames.get(typeof data.product_id === "string" ? data.product_id : "") || "Regla de producto";
  };

  return (
    <div className="pricing-page">
      <section className="panel pricing-intro">
        <div className="panel-heading">
          <div><h3>Tarifas y precios</h3><p>Administra listas, tramos por cantidad y fechas de vigencia. Los cambios solo afectan pedidos nuevos.</p></div>
          <button className="primary-button" onClick={() => { setListDraft(blankList()); setEditingList(false); setShowListForm(true); setShowRuleForm(false); }}>+ Nueva lista</button>
        </div>
        <div className="pricing-toolbar">
          <label>Filtrar por cliente
            <select value={filterType} onChange={(e) => setFilterType(e.target.value)}>
              <option value="todos">Todos los tipos</option>
              {customerTypes.filter((type) => type.value !== "todos").map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </label>
          <button className="secondary-button" onClick={() => { setShowHistory((value) => !value); }}>{showHistory ? "Ocultar historial" : "Ver historial de cambios"}</button>
        </div>
        {error && <div className="alert error">{error}</div>}
        {notice && <div className="alert success">{notice}</div>}
      </section>

      {showListForm && <section className="panel pricing-form-panel">
        <div className="panel-heading"><div><h3>{editingList ? "Editar lista" : "Crear lista de precios"}</h3><p>Una lista agrupa tarifas para un tipo de cliente.</p></div><button className="text-button" onClick={() => setShowListForm(false)}>Cerrar</button></div>
        <form className="form-stack pricing-form-grid" onSubmit={saveList}>
          <label>Nombre de la lista<input required value={listDraft.name} onChange={(e) => setListDraft({ ...listDraft, name: e.target.value })} placeholder="Ej. Tarifa hogar temporada verano"/></label>
          <label>Tipo de cliente<select value={listDraft.customer_type} onChange={(e) => setListDraft({ ...listDraft, customer_type: e.target.value })}>{customerTypes.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
          <label>Prioridad<input required type="number" min="1" step="1" value={listDraft.priority} onChange={(e) => setListDraft({ ...listDraft, priority: e.target.value })}/></label>
          <label>Válida desde<input required type="date" value={listDraft.valid_from} onChange={(e) => setListDraft({ ...listDraft, valid_from: e.target.value })}/></label>
          <label>Válida hasta (opcional)<input type="date" value={listDraft.valid_to} onChange={(e) => setListDraft({ ...listDraft, valid_to: e.target.value })}/></label>
          <label className="pricing-check"><input type="checkbox" checked={listDraft.active} onChange={(e) => setListDraft({ ...listDraft, active: e.target.checked })}/> Lista activa</label>
          <div className="pricing-form-actions"><button className="primary-button" disabled={busy}>{busy ? "Guardando…" : "Guardar lista"}</button><button type="button" className="secondary-button" onClick={() => setShowListForm(false)}>Cancelar</button></div>
        </form>
      </section>}

      <div className="pricing-layout">
        <section className="panel pricing-lists">
          <div className="panel-heading"><div><h3>Listas configuradas</h3><p>{visibleLists.length} listas</p></div></div>
          {loading ? <div className="empty-state">Cargando tarifas…</div> : visibleLists.length ? visibleLists.map((list) => (
            <button key={list.id} className={"pricing-list-card " + (selectedList === list.id ? "selected" : "")} onClick={() => { setSelectedList(list.id); setShowRuleForm(false); }}>
              <span><b>{list.name}</b><small>{customerTypes.find((type) => type.value === list.customer_type)?.label || list.customer_type} · Prioridad {list.priority}</small><small>Desde {list.valid_from}{list.valid_to ? " hasta " + list.valid_to : ""}</small></span>
              <span className={"pricing-state " + (list.active ? "active" : "inactive")}>{list.active ? "Activa" : "Inactiva"}</span>
            </button>
          )) : <div className="empty-state">No hay listas para este filtro. Crea una para comenzar.</div>}
        </section>

        <section className="panel pricing-rules">
          <div className="panel-heading">
            <div><h3>{selected?.name || "Reglas de precio"}</h3><p>{selected ? "Precios en pesos chilenos (CLP)" : "Selecciona o crea una lista"}</p></div>
            {selected && <div className="pricing-actions"><button className="secondary-button" onClick={() => editList(selected)}>Editar lista</button><button className="secondary-button" onClick={() => toggleList(selected)} disabled={busy}>{selected.active ? "Desactivar" : "Activar"}</button>{rules.length === 0 && <button className="secondary-button danger-link" onClick={() => deleteList(selected)} disabled={busy}>Eliminar lista</button>}<button className="primary-button" onClick={openNewRule}>+ Añadir tarifa</button></div>}
          </div>
          {selected && <div className="pricing-rule-note">Las reglas inactivas se conservan en el historial y no se aplican a nuevos pedidos.</div>}
          {showRuleForm && <form className="form-stack pricing-rule-form" onSubmit={saveRule}>
            <div className="pricing-form-title"><b>{editingRule ? "Editar tarifa" : "Nueva tarifa"}</b><button type="button" className="text-button" onClick={() => setShowRuleForm(false)}>Cerrar</button></div>
            <label>Producto<select required value={ruleDraft.product_id} onChange={(e) => setRuleDraft({ ...ruleDraft, product_id: e.target.value })}><option value="">Seleccionar producto</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
            <div className="pricing-range-grid">
              <label>Cantidad mínima<input required type="number" min="1" step="1" value={ruleDraft.min_quantity} onChange={(e) => setRuleDraft({ ...ruleDraft, min_quantity: e.target.value })}/></label>
              <label>Cantidad máxima<input type="number" min="1" step="1" placeholder="Sin límite" value={ruleDraft.max_quantity} onChange={(e) => setRuleDraft({ ...ruleDraft, max_quantity: e.target.value })}/></label>
              <label>Precio unitario (CLP)<input required type="number" min="0" step="1" value={ruleDraft.unit_price} onChange={(e) => setRuleDraft({ ...ruleDraft, unit_price: e.target.value })}/></label>
            </div>
            <div className="pricing-range-grid">
              <label>Válida desde<input required type="date" value={ruleDraft.valid_from} onChange={(e) => setRuleDraft({ ...ruleDraft, valid_from: e.target.value })}/></label>
              <label>Válida hasta (opcional)<input type="date" value={ruleDraft.valid_to} onChange={(e) => setRuleDraft({ ...ruleDraft, valid_to: e.target.value })}/></label>
              <label className="pricing-check"><input type="checkbox" checked={ruleDraft.active} onChange={(e) => setRuleDraft({ ...ruleDraft, active: e.target.checked })}/> Tarifa activa</label>
            </div>
            <div className="pricing-form-actions"><button className="primary-button" disabled={busy}>{busy ? "Guardando…" : editingRule ? "Guardar cambios" : "Crear tarifa"}</button><button type="button" className="secondary-button" onClick={() => setShowRuleForm(false)}>Cancelar</button></div>
          </form>}
          {!selected ? <div className="empty-state">No hay una lista seleccionada.</div> :
            loading ? <div className="empty-state">Cargando reglas…</div> :
            rules.length ? <div className="table-wrap pricing-table-wrap"><table><thead><tr><th>Producto</th><th>Tramo</th><th>Precio unitario</th><th>Vigencia</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
              {rules.map((rule) => <tr key={rule.id}>
                <td><b>{productNames.get(rule.product_id) || "Producto"}</b></td>
                <td>{rule.min_quantity}–{rule.max_quantity ?? "∞"} u.</td>
                <td><b>{formatCLP(Number(rule.unit_price))}</b></td>
                <td>{rule.valid_from}{rule.valid_to ? " → " + rule.valid_to : " → Sin término"}</td>
                <td><span className={"pricing-state " + (rule.active ? "active" : "inactive")}>{rule.active ? "Activa" : "Inactiva"}</span></td>
                <td><div className="pricing-row-actions"><button className="link-button" onClick={() => editRule(rule)}>Editar</button><button className="link-button" onClick={() => toggleRule(rule)} disabled={busy}>{rule.active ? "Desactivar" : "Activar"}</button><button className="link-button danger-link" onClick={() => deleteRule(rule)} disabled={busy}>Eliminar</button></div></td>
              </tr>)}
            </tbody></table></div> : <div className="empty-state">Esta lista todavía no tiene tarifas. Usa “Añadir tarifa” para registrar la primera.</div>}
        </section>
      </div>

      {showHistory && <section className="panel pricing-history">
        <div className="panel-heading"><div><h3>Historial de cambios</h3><p>Últimos 100 cambios de listas y reglas de precios</p></div><button className="secondary-button" onClick={() => void load()}>Actualizar</button></div>
        {history.length ? <div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Elemento</th><th>Acción</th><th>Usuario</th><th>Detalle</th></tr></thead><tbody>
          {history.map((entry) => {
            const before = entry.old_data || {};
            const after = entry.new_data || {};
            const snapshot = entry.action === "DELETE" ? before : after;
            const changed = entry.entity_type === "price_rule"
              ? String(snapshot.min_quantity ?? 1) + "–" + String(snapshot.max_quantity ?? "∞") + " u. · " + formatCLP(Number(snapshot.unit_price ?? 0))
              : String(snapshot.customer_type ?? "");
            return <tr key={entry.id}><td>{formatChileDateTime(entry.changed_at)}</td><td><b>{historyLabel(entry)}</b><span className="cell-sub">{entry.entity_type === "price_list" ? "Lista de precios" : "Regla de producto"}</span></td><td>{entry.action === "INSERT" ? "Creación" : entry.action === "UPDATE" ? "Edición" : "Eliminación"}</td><td><span title={entry.changed_by || ""}>{entry.changed_by ? String(entry.changed_by).slice(0, 8) : "Sistema"}</span></td><td>{changed}</td></tr>;
          })}
        </tbody></table></div> : <div className="empty-state">Todavía no hay cambios registrados.</div>}
      </section>}
      <p className="tiny-note pricing-footnote">Los pedidos guardan su propio precio unitario y total. Editar, desactivar o eliminar una regla no modifica operaciones anteriores.</p>
    </div>
  );
}
