"use client";
import { ChangeEvent, useMemo, useState } from "react";

type Sale = { id:string; customer_name?:string; address?:string; route_date?:string; items?:Array<{sku?:string;quantity?:number}>; created_at?:string };
type ImportRow = { date:string; dateKey:string; time:string; source:string; classification:string; firstLine:string; message:string; review:string };
function parseCsv(input:string):string[][] {
 const rows:string[][]=[]; let row:string[]=[]; let cell=""; let quoted=false;
 for(let i=0;i<input.length;i++){const ch=input[i];
  if(ch==='"'){if(quoted&&input[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
  else if(ch===","&&!quoted){row.push(cell);cell="";}
  else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&input[i+1]==="\n")i++;row.push(cell);cell="";if(row.some(v=>v.trim()))rows.push(row);row=[];}
  else cell+=ch;
 }
 row.push(cell);if(row.some(v=>v.trim()))rows.push(row);return rows;
}
function norm(v:string){return v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");}
function dateKey(v:string){
 const m=v.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
 if(m){const year=m[3].length===2?Number("20"+m[3]):Number(m[3]);return year+"-"+m[2].padStart(2,"0")+"-"+m[1].padStart(2,"0");}
 const iso=v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);return iso?iso[0]:v.trim();
}
const ignored=new Set(["minim","minimarket","mayorista","cliente","domicilio","local","tienda","paisas"]);
function findCandidates(row:ImportRow,sales:Sale[]){
 const text=norm(row.message+" "+row.firstLine);\n const header=norm(row.message.split(/\\r?\\n/).slice(0,2).join(" "));
 if(!row.dateKey)return [];
 return sales.filter(s=>{
  if(s.route_date!==row.dateKey)return false;
  const customer=norm(s.customer_name||"");
  const address=norm(s.address||"");
  const exactCustomer=customer.length>=5&&!ignored.has(customer)&&text.includes(customer);
  const addressTokens=address.split(" ").filter(t=>t.length>=4&&!/^\d+$/.test(t));
  const sharedAddress=addressTokens.some(token=>text.split(" ").includes(token));
  const saleNumbers=address.split(" ").filter(t=>/^\d+[a-z]?$/.test(t));
  const headerNumbers=header.split(" ").filter(t=>/^\\d+[a-z]?$/.test(t));\n  const numberMatch=saleNumbers.length===0||headerNumbers.length===0||saleNumbers.some(n=>headerNumbers.includes(n));
  return exactCustomer|| (sharedAddress&&numberMatch);
 });
}
export default function WhatsAppOrdersImport({sales=[]}:{sales?:Sale[]}){
 const [rows,setRows]=useState<ImportRow[]>([]);const [fileName,setFileName]=useState("");const [error,setError]=useState("");
 async function loadFile(event:ChangeEvent<HTMLInputElement>){
  const file=event.target.files?.[0];if(!file)return;setError("");
  try{
   const parsed=parseCsv((await file.text()).replace(/^\uFEFF/,""));if(parsed.length<2)throw new Error("El archivo no contiene filas para revisar.");
   const h=parsed[0].map(v=>norm(v));const ix=(names:string[])=>h.findIndex(v=>names.some(n=>v.includes(n)));
   const d=ix(["fecha original","fecha"]),t=ix(["hora original","hora"]),s=ix(["fuente","origen"]),c=ix(["clasificacion","tipo"]),f=ix(["primera linea","cliente"]),m=ix(["mensaje original","mensaje"]),r=ix(["puntos por revisar","revision"]);
   if([d,s,c,m].some(v=>v<0))throw new Error("No reconozco las columnas. Usa el CSV exportado desde la hoja Mensajes de la conciliación.");
   const data=parsed.slice(1).map(a=>{const date=a[d]||"";return{date,dateKey:dateKey(date),time:t>=0?a[t]||"":"",source:s>=0?a[s]||"":"",classification:a[c]||"",firstLine:f>=0?a[f]||"":"",message:a[m]||"",review:r>=0?a[r]||"":""};}).filter(v=>v.message.trim());
   setRows(data);setFileName(file.name);
  }catch(e){setRows([]);setFileName("");setError(e instanceof Error?e.message:"No se pudo leer el archivo.");}
  finally{event.target.value="";}
 }
 const summary=useMemo(()=>{
  const orders=rows.filter(r=>norm(r.classification).includes("posible pedido"));
  const operational=rows.filter(r=>norm(r.classification).includes("operativo"));
  const dates=new Map<string,number>();const matches=new Map<number,Sale[]>();
  orders.forEach((r,i)=>{dates.set(r.date,(dates.get(r.date)||0)+1);const found=findCandidates(r,sales);if(found.length)matches.set(i,found);});
  const repeated=new Set<string>();const seen=new Set<string>();
  orders.forEach(r=>{const k=[r.dateKey,r.time,norm(r.message)].join("|");if(seen.has(k))repeated.add(k);seen.add(k);});
  return{orders,operational,dates:Array.from(dates.entries()).sort((a,b)=>a[0].localeCompare(b[0])),matches,repeated:repeated.size};
 },[rows,sales]);
 return <section className="panel" style={{marginBottom:18}}>
  <div className="panel-heading"><div><h3>Preparar pedidos desde WhatsApp</h3><p>Compara fecha, cliente y dirección con las ventas de ruta existentes. No registra ventas ni modifica inventario o caja.</p></div>{rows.length>0&&<button type="button" className="secondary-button" onClick={()=>{setRows([]);setFileName("");}}>Limpiar</button>}</div>
  <div className="form-stack"><label>Subir CSV de la hoja “Mensajes”<input type="file" accept=".csv,text/csv" onChange={loadFile}/></label>{fileName&&<p className="tiny-note">Archivo leído: {fileName}</p>}{error&&<div className="alert error">{error}</div>}</div>
  {rows.length>0&&<>
   <div className="kpi-grid" style={{marginTop:16}}><article className="kpi"><span>Mensajes leídos</span><strong>{rows.length}</strong></article><article className="kpi"><span>Pedidos posibles</span><strong>{summary.orders.length}</strong></article><article className="kpi"><span>Posibles coincidencias</span><strong>{summary.matches.size}</strong></article><article className="kpi"><span>Mensajes operativos</span><strong>{summary.operational.length}</strong></article></div>
   {summary.repeated>0&&<div className="alert" style={{marginTop:12}}>Hay {summary.repeated} mensaje(s) repetido(s) dentro del archivo. Revísalos antes de cualquier importación.</div>}
   <div className="table-wrap" style={{marginTop:16}}><table><thead><tr><th>Fecha</th><th>Pedidos</th></tr></thead><tbody>{summary.dates.map(([date,count])=><tr key={date}><td>{date}</td><td><b>{count}</b></td></tr>)}</tbody></table></div>
   <div className="table-wrap" style={{marginTop:16}}><table><thead><tr><th>Fecha / hora</th><th>Cliente / primera línea</th><th>Fuente</th><th>Mensaje original</th><th>Detección</th><th>Revisión</th></tr></thead><tbody>{summary.orders.map((item,i)=>{const found=summary.matches.get(i)||[];return <tr key={i}><td>{item.date}<span className="cell-sub">{item.time}</span></td><td><b>{item.firstLine||"Pedido sin nombre"}</b></td><td>{item.source}</td><td style={{minWidth:240,whiteSpace:"pre-wrap"}}>{item.message}</td><td>{found.length>0?<><b>Posible coincidencia</b>{found.map(s=><span className="cell-sub" key={s.id}>{s.customer_name||"Cliente"} · {s.address||"Sin dirección"} · {s.route_date}</span>)}</>:"Sin coincidencia detectada"}</td><td>{item.review||"Revisar productos, dirección y pago antes de registrar."}</td></tr>;})}</tbody></table></div>
   <p className="tiny-note" style={{marginTop:12}}>La coincidencia es orientativa: fecha y nombre/dirección parecidos no prueban que sea la misma venta. No se omite ningún pedido automáticamente. La importación definitiva permanece bloqueada hasta validar productos, ruta, inventario y pagos.</p>
  </>}
 </section>;
}
