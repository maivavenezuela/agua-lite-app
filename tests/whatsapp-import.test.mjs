import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeChats, parseImportedText, issue, totalOf, rowKey, savedKeys, seenBefore, TRUCK_ID, decodeConversation } from "../src/lib/whatsapp-parser.ts";

const catalog = ["AG-REC-20","AG-REC-10","AG-DES-10","AG-DES-05","ENV-20","HI-TRA-01","HI-TRA-02","HI-GOU-01"]
  .map(sku => ({sku,id:sku,name:sku}));
const head = "[14/12/26, 12:54:26 PM] Chofer: ";
const read = body => parseImportedText(head + body, catalog, [])[0];
const parse = body => read("Tienda\nCalle 123\n"+body);
const lines = row => row.items.map(i=>[i.product_id,+i.quantity,+i.unit_price]);

test("dos tamaños y dos precios en una misma entrega", () => {
  for (const [qty,price,n] of [[8,1000,2],[15,900,6],[14,900,8]]) {
    const row = parse(qty+" Lts20 "+price+"\n"+n+" Lts20 1400");
    assert.equal(issue(row),"");
    assert.deepEqual(lines(row),[["AG-REC-20",qty,price],["AG-DES-10",n,1400]]);
  }
  assert.match(issue(parse("4 Lts20 900\n2 Lts20 950")), /dos precios/);
  assert.deepEqual(lines(parse("4 Lts20 900\n2 Lts20 900")),[["AG-REC-20",6,900]]);
});

test("un completo respeta el total escrito y separa el envase", () => {
  const row = parse("11 Lts20 900\n1 completa 2500\n12400");
  assert.equal(issue(row),"");
  assert.deepEqual(lines(row),[["AG-REC-20",11,900],["ENV-20",1,2500]]);
  assert.equal(totalOf(parse("10 Lts20 900\n1 completa 900+2500").items),12400);
  assert.equal(lines(parse("1 bid de 20lt x2500"))[0][0],"ENV-20");
});

test("los totales numéricos no agregan productos", () => {
  const row = parse("23 Lts 20 950\n10 Lts10 1400\n35850");
  assert.equal(issue(row),"");
  assert.equal(row.items.length,2);
  assert.equal(row.paymentAmount,"35850");
  assert.equal(lines(parse("7 Lts20\n7.000"))[0][2],1000);
  assert.match(issue(parse("4 Lts20 900\n3 Lts5 900\n5400")), /difiere/);
  assert.match(issue(read("Tienda\n5 Lts20 900\n5 en prestada\n4500")),/dirección/);
  assert.equal(lines(parse("5 Lts 20 x1000"))[0][1],5);
});

test("hielo, envases, pagos y codificación", () => {
  assert.deepEqual(lines(parse("Kilo de hielo 400\n10 hielo 2 Kilo\n5 kg hielo gourmet 400")),
    [["HI-TRA-01",1,400],["HI-TRA-02",10,700],["HI-GOU-01",5,400]]);
  for (const credit of ["Crédito","Cr�dito","Crdito",decodeConversation(Uint8Array.from([67,114,233,100,105,116,111]).buffer)]) {
    assert.equal(parse("2 Lts20 900\n"+credit).paymentAmount,"0");
  }
  assert.equal(parse("2 Lts20 2500\nTransferencia").paymentMethod,"bank_transfer");
  assert.deepEqual(lines(parse("3 rec 10lt 800\n2x1500 de 10lt")), [["AG-REC-10",3,800],["AG-DES-10",2,1500]]);
});

test("un precio agregado no cambia la identidad de una venta previa", () => {
  const original = parse("7 Lts20\n7000");
  const priced = parse("7 Lts20 900\n7000");
  const keys = savedKeys([{truck_id:TRUCK_ID,route_date:original.dateKey,created_at:"2026-12-14T16:54:26Z",
    notes:"Importado desde WhatsApp · Fuente: Chofer\nMensaje original: "+original.message}]);
  assert.equal(rowKey(original),rowKey(priced));
  assert.ok(seenBefore(keys,priced));
  assert.ok(!seenBefore(keys,{...priced,time:"12:54:27"}));
  assert.ok(!seenBefore(keys,parse("8 Lts20 900")));
  assert.ok(!seenBefore(keys,read("Tienda\nCalle 124\n7 Lts20 900")));
});

test("une conversaciones, conserva una copia y separa gastos y mensajes sin venta", () => {
  const text = head + "Tienda\nCalle 123\n2 Lts20 900";
  const merged = mergeChats([{name:"a.txt",text},{name:"b.txt",text:[
    text,head+"Gasolina 58740",head+"Salimos 121 Lts20",text.replace("14/12","15/12")
  ].join("\n")}],catalog,[]);
  assert.deepEqual(merged.rows.map(r=>r.id),[0,1]);
  assert.equal(merged.expenses.length,1);
  assert.equal(merged.review.length,2);
  assert.match(merged.review[0],/Copia omitida/);
});

test("abreviaturas de diciembre y límites del reconocimiento", () => {
  for (const [line,sku,qty,price] of [
    ["6 Lts 10 ret x850","AG-REC-10",6,850],["10kg x400","HI-TRA-01",10,400],
    ["10x1000","AG-REC-20",10,1000],["1x2000","AG-REC-20",1,2000],
    ["4x2500","AG-REC-20",4,2500],["2x2500","AG-REC-20",2,2500],
    ["3x1500","AG-DES-10",3,1500]
  ]) assert.deepEqual(lines(parse(line)),[[sku,qty,price]]);
  assert.match(issue(parse("1 x5000")),/identificar/);
  assert.match(issue(parse("6 bidones 20 Lts 20 arrendadas x 1700")),/Arriendo/);
  assert.match(issue(parse("12x900\n3600")),/difiere/);
  assert.equal(read("Slaimos\n121 Lts20"),undefined);
});
test("direcciones, sucursales e historial sin elegir entre dos ubicaciones",()=>{
  for(const [name,address] of [["Victoria 1472 casa 9","Victoria 1472 casa 9"],["557 san isidro","san isidro"],["Paisa san diego","san diego"],["24 siete carmen","carmen"],["A7 Curicó","Curicó"]]){
    const row=read(name+"\n2x1000");
    assert.equal(issue(row),"");
    assert.ok(row.address.includes(address));
  }
  const load = addresses=>mergeChats([{name:"a.txt",text:head+"Barbería Didier\n1x2000"}],catalog,[],addresses.map(address=>({customer_name:"Barbería Didier",address}))).rows[0];
  assert.equal(load(["Carmen 21"]).address,"Carmen 21");
  assert.equal(load(["Carmen 21","Carmen 22"]).address,"");
});
