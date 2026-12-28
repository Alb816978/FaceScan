/* Archivio dell'app: foto e date restano in IndexedDB, solo su questo telefono. */
{
const apri=new Promise((y,n)=>{const r=indexedDB.open("sagoma",1);r.onupgradeneeded=()=>{r.result.createObjectStore("dati");r.result.createObjectStore("foto")};r.onsuccess=()=>y(r.result);r.onerror=()=>n(r.error)});
const op=async(tab,modo,f)=>{const db=await apri;return new Promise((y,n)=>{const t=db.transaction(tab,modo),q=f(t.objectStore(tab));t.oncomplete=()=>y(q?.result);t.onerror=t.onabort=()=>n(t.error)})};
const urls=new Map(),ascolta=[];let righe=null;
self.photoURL=id=>urls.get(id);
const carica=async()=>{if(righe)return;const[k,v,fk,fv]=await Promise.all([op("dati","readonly",s=>s.getAllKeys()),op("dati","readonly",s=>s.getAll()),op("foto","readonly",s=>s.getAllKeys()),op("foto","readonly",s=>s.getAll())]);
 fk.forEach((id,i)=>urls.set(id,URL.createObjectURL(new Blob([fv[i]],{type:"image/jpeg"}))));righe=new Map(k.map((id,i)=>[id,v[i]]))};
const avvisa=()=>ascolta.forEach(f=>f({metadata:{fromCache:false},docs:[...righe].map(([id,v])=>({id,data:()=>v}))}));
const db={collection:()=>({doc:id=>({set:async v=>{await op("dati","readwrite",s=>s.put(v,id));righe.set(id,v);avvisa()},delete:async()=>{await op("dati","readwrite",s=>s.delete(id));righe.delete(id);avvisa()}}),
 onSnapshot:(f,e)=>{ascolta.push(f);carica().then(avvisa,e)}})};
/* si salvano i byte, non il Blob: su iOS e' piu' affidabile */
const assets={upload:async b=>{const id=crypto.randomUUID(),a=await b.arrayBuffer();await op("foto","readwrite",s=>s.put(a,id));urls.set(id,URL.createObjectURL(b));return{id}},delete:async id=>{await op("foto","readwrite",s=>s.delete(id));URL.revokeObjectURL(urls.get(id));urls.delete(id)}};
/* ripristino di una copia: tutto insieme, poi un solo avviso */
const importa=async l=>{await carica();for(const n of l){if(!n.foto){await op("dati","readwrite",s=>s.put(n.riga,n.id));righe.set(n.id,n.riga);continue}const id=crypto.randomUUID();await op("foto","readwrite",s=>s.put(n.foto,id));const v={...n.riga,asset:id};await op("dati","readwrite",s=>s.put(v,n.id));urls.set(id,URL.createObjectURL(new Blob([n.foto],{type:"image/jpeg"})));righe.set(n.id,v)}if(l.length)avvisa()};
navigator.storage?.persist?.().catch(()=>{});
self.archivio={importa,use:async n=>({db,assets,user:{id:async()=>"io"}})[n]||null};
}
