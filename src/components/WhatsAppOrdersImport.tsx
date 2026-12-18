"use client";
import { ChangeEvent, useMemo, useState } from "react";
type ImportRow = { date:string; time:string; source:string; classification:string; firstLine:string; message:string; review:string };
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
function norm(v:string){return v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();}
export default function WhatsAppOrdersImport(){
 const [rows,setRows]=useState<ImportRow[]>([]);const [fileName,setFileName]=useState("");const [error,setError]=useState("");
 async function loadFile(event:ChangeEvent<HTMLInputElement>){
  const file=event.target.files?.[0];if(!file)return;setError("");
  try{
   const parsed=parseCsv((await file.text()).replace(/^\uFEFF/,""));if(parsed.length<2)throw new Error("El archivo no contiene filas para revisar.");
   const h=parsed[0].map(norm);const ix=(names:string[])=>h.findIndex(v=>names.some(n=>v.includes(n)));
   const d=ix(["fecha original","fecha"]),t=ix(["hora original","hora"]),s=ix(["fuente","origen"]),c=ix(["clasificacion","clasificación","tipo"]),f=ix(["primera linea","primera línea","cliente"]),m=ix(["mensaje original","mensaje"]),r=ix(["puntos por revisar","revision","revisión"]);
   if([d,s,c,m].some(v=>v<0))throw new Error("No reconozco las columnas. Usa el CSV exportado desde la hoja Mensajes de la conciliación.");
   const data=parsed.slice(1).map(a=>({date:a[d]||"",time:t>=0?a[t]||"":"",source:a[s]||"",classification:a[c]||"",firstLine:f>=0?a[f]||"":"",message:a[m]||"",review:r>=0?a[r]||"":""})).filter(v=>v.message.trim());
   setRows(data);setFileName(file.name);
  }catch(e){setRows([]);setFileName("");setError(e instanceof Error?e.message:"No se pudo leer el archivo.");}
  finally{event.target.value="";}
 }
 const summary=useMemo(()=>{const orders=rows.filter(r=>norm(r.classification).includes("posible pedido"));const operational=rows.filter(r=>norm(r.classification).includes("operativo"));const dates=new Map<string,number>();for(const r of orders)dates.set(r.date,(dates.get(r.date)||0)+1);return{orders,operational,dates:Array.from(dates.entries()).sort((a,b)=>a[0].localeCompare(b[0]))};},[rows]);
 return <section className="panel" style={{marginBottom:18}}>
  <div className="panel-heading"><div><h3>Preparar pedidos desde WhatsApp</h3><p>Lee el CSV de conciliación, agrupa por fecha y conserva la fuente original. No registra ventas ni modifica inventario.</p></div>{rows.length>0&&<button type="button" className="secondary-button" onClick={()=>{setRows([]);setFileName("");}}>Limpiar</button>}</div>
  <div className="form-stack"><label>Subir CSV de la hoja “Mensajes”<input type="file" accept=".csv,text/csv" onChange={loadFile}/></label>{fileName&&<p className="tiny-note">Archivo leído: {fileName}</p>}{error&&<div className="alert error">{error}</div>}</div>
  {rows.length>0&&<>
   <div className="kpi-grid" style={{marginTop:16}}><article className="kpi"><span>Mensajes leídos</span><strong>{rows.length}</strong></article><article className="kpi"><span>Pedidos posibles</span><strong>{summary.orders.length}</strong></article><article className="kpi"><span>Mensajes operativos</span><strong>{summary.operational.length}</strong></article></div>
   <div className="table-wrap" style={{marginTop:16}}><table><thead><tr><th>Fecha</th><th>Pedidos</th></tr></thead><tbody>{summary.dates.map(([date,count])=><tr key={date}><td>{date}</td><td><b>{count}</b></td></tr>)}</tbody></table></div>
   <div className="table-wrap" style={{marginTop:16}}><table><thead><tr><th>Fecha / hora</th><th>Cliente / primera línea</th><th>Fuente</th><th>Mensaje original</th><th>Revisión</th></tr></thead><tbody>{summary.orders.map((item,i)=><tr key={i}><td>{item.date}<span className="cell-sub">{item.time}</span></td><td><b>{item.firstLine||"Pedido sin nombre"}</b></td><td>{item.source}</td><td style={{minWidth:260,whiteSpace:"pre-wrap"}}>{item.message}</td><td>{item.review||"Revisar productos, dirección y pago antes de registrar."}</td></tr>)}</tbody></table></div>
   <p className="tiny-note" style={{marginTop:12}}>Esta pantalla es una vista previa. La importación definitiva se habilitará cuando esté lista la validación histórica de rutas, inventario y pagos; no se permite crear ventas desde este paso.</p>
  </>}
 </section>;
}
