"use client";

type Product = { id?: string; name?: string; [key: string]: unknown };
export type ProductCartLine = { product_id: string; quantity: string };

export default function ProductCart({ title, products, items, onChange, quantityLabel = "Cantidad", priceByProduct, formatPrice }: {
  title: string;
  products: Product[];
  items: ProductCartLine[];
  onChange: (items: ProductCartLine[]) => void;
  quantityLabel?: string;
  priceByProduct?: Record<string, number | null | undefined>;
  formatPrice?: (price: number) => string;
}) {
  const add = () => onChange([...items, { product_id: "", quantity: "1" }]);
  const update = (index: number, patch: Partial<ProductCartLine>) =>
    onChange(items.map((item, i) => i === index ? { ...item, ...patch } : item));
  const remove = (index: number) => onChange(items.filter((_, i) => i !== index));
  return <section className="product-cart">
    <div className="product-cart-head"><div><h4>{title}</h4><p>{items.length} producto(s) agregado(s)</p></div><button type="button" className="secondary-button" onClick={add}>+ Agregar producto</button></div>
    {items.length === 0 ? <div className="product-cart-empty">Tu carrito está vacío. Agrega uno o varios productos.</div> : items.map((item, index) => {
      const hasPrice = !!item.product_id && !!priceByProduct && Object.prototype.hasOwnProperty.call(priceByProduct, item.product_id);
      const unitPrice = hasPrice ? priceByProduct?.[item.product_id] : undefined;
      const validQuantity = Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0;
      return <div className="product-cart-line" key={index}>
        <label>Producto<select required value={item.product_id} onChange={e => update(index, { product_id: e.target.value })}>
          <option value="">Seleccionar producto</option>
          {products.filter(p => p.id === item.product_id || !items.some((other, i) => i !== index && other.product_id === p.id)).map(p => <option key={String(p.id)} value={String(p.id ?? "")}>{p.name}</option>)}
        </select></label>
        <label>{quantityLabel}<input required type="number" min="1" step="1" value={item.quantity} onChange={e => update(index, { quantity: e.target.value })}/></label>
        {priceByProduct && item.product_id && <div className={"product-cart-price " + (unitPrice === null ? "missing" : unitPrice === undefined ? "loading" : "ready")}>
          {unitPrice === null ? "No hay tarifa para este producto y cantidad" : unitPrice === undefined ? "Calculando tarifa…" : <><b>{formatPrice ? formatPrice(unitPrice) : unitPrice} / unidad</b><span>{validQuantity ? "Subtotal: " + (formatPrice ? formatPrice(unitPrice * Number(item.quantity)) : unitPrice * Number(item.quantity)) : "Ingresa una cantidad válida"}</span></>}
        </div>}
        <button type="button" className="cart-remove" onClick={() => remove(index)} aria-label="Quitar producto">Quitar</button>
      </div>;
    })}
  </section>;
}