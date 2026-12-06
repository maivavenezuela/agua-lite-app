"use client";

type Product = { id?: string; name?: string; [key: string]: unknown };
export type ProductCartLine = { product_id: string; quantity: string };

export default function ProductCart({ title, products, items, onChange, quantityLabel = "Cantidad" }: {
  title: string;
  products: Product[];
  items: ProductCartLine[];
  onChange: (items: ProductCartLine[]) => void;
  quantityLabel?: string;
}) {
  const add = () => onChange([...items, { product_id: "", quantity: "1" }]);
  const update = (index: number, patch: Partial<ProductCartLine>) =>
    onChange(items.map((item, i) => i === index ? { ...item, ...patch } : item));
  const remove = (index: number) => onChange(items.filter((_, i) => i !== index));
  return <section className="product-cart">
    <div className="product-cart-head"><div><h4>{title}</h4><p>{items.length} producto(s) agregado(s)</p></div><button type="button" className="secondary-button" onClick={add}>+ Agregar producto</button></div>
    {items.length === 0 ? <div className="product-cart-empty">Tu carrito está vacío. Agrega uno o varios productos.</div> : items.map((item, index) => <div className="product-cart-line" key={index}>
      <label>Producto<select required value={item.product_id} onChange={e => update(index, { product_id: e.target.value })}>
        <option value="">Seleccionar producto</option>
        {products.filter(p => p.id === item.product_id || !items.some((other, i) => i !== index && other.product_id === p.id)).map(p => <option key={String(p.id)} value={String(p.id ?? "")}>{p.name}</option>)}
      </select></label>
      <label>{quantityLabel}<input required type="number" min="1" step="1" value={item.quantity} onChange={e => update(index, { quantity: e.target.value })}/></label>
      <button type="button" className="cart-remove" onClick={() => remove(index)} aria-label="Quitar producto">Quitar</button>
    </div>)}
  </section>;
}
