/* Copia di riserva, video del recap ed esempio */
{
const $=i=>document.getElementById(i),A=self.archivio,te=new TextEncoder();
const consegna=async(f,b,testo)=>{/* sul telefono si apre "Condividi", altrove si scarica */
 if(matchMedia("(pointer:coarse)").matches&&navigator.canShare?.({files:[f]}))try{await navigator.share({files:[f]});return 1}catch(e){if(e.name=="AbortError")return 0;if(e.name=="NotAllowedError"){b.textContent=testo;b.pronto=f;return 2}}
 const a=document.createElement("a"),u=URL.createObjectURL(f);a.href=u;a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);return 1};
/* ---- zip senza compressione: le foto dentro si aprono anche da sole ---- */
const T=new Uint32Array(256).map((_,n)=>{for(let k=0;k<8;k++)n=n&1?0xEDB88320^n>>>1:n>>>1;return n}),crc=b=>{let c=-1;for(const x of b)c=T[(c^x)&255]^c>>>8;return(c^-1)>>>0};
const testa=(sig,n,c,l,off)=>{const locale=off===undefined,h=new DataView(new ArrayBuffer(locale?30:46));h.setUint32(0,sig,true);let o=4;if(!locale){h.setUint16(4,20,true);o=6}h.setUint16(o,20,true);h.setUint16(o+2,0x800,true);h.setUint16(o+8,0x21,true);h.setUint32(o+10,c,true);h.setUint32(o+14,l,true);h.setUint32(o+18,l,true);h.setUint16(o+22,n,true);if(!locale)h.setUint32(42,off,true);return h.buffer};
function zip(file){const p=[],d=[];let o=0,z=0;for(const[nome,b]of file){const n=te.encode(nome),c=crc(b);p.push(testa(0x04034b50,n.length,c,b.length),n,b);d.push(testa(0x02014b50,n.length,c,b.length,o),n);z+=46+n.length;o+=30+n.length+b.length}
 const f=new DataView(new ArrayBuffer(22));f.setUint32(0,0x06054b50,true);f.setUint16(8,file.length,true);f.setUint16(10,file.length,true);f.setUint32(12,z,true);f.setUint32(16,o,true);return new Blob([...p,...d,f.buffer],{type:"application/zip"})}
function unzip(u){const v=new DataView(u.buffer),m=new Map(),td=new TextDecoder();let o=0;while(o+30<=u.length&&v.getUint32(o,true)==0x04034b50){if(v.getUint16(o+8,true)||v.getUint16(o+6,true)&8)throw Error("altro zip");const l=v.getUint32(o+18,true),n=v.getUint16(o+26,true),s=o+30+n+v.getUint16(o+28,true),b=u.subarray(s,s+l);if(b.length!=l||crc(b)!=v.getUint32(o+14,true))throw Error("rovinato");m.set(td.decode(u.subarray(o+30,o+30+n)),b);o=s+l}return m}
const dico=t=>$("bmsg").textContent=t;
$("bsalva").onclick=async()=>{const b=$("bsalva");b.disabled=true;try{let f=b.pronto;if(!f){const l=self.sagoma.tutte();dico("Preparo la copia…");const file=[];for(const d of l)file.push([d.date+".jpg",new Uint8Array(await(await fetch(self.sagoma.url(d))).arrayBuffer())]);
 file.unshift(["dati.json",te.encode(JSON.stringify({sagoma:1,foto:l.map(({date,pose})=>({date,pose})),amici:JSON.parse(localStorage.getItem("amici")||"[]"),nome:JSON.parse(localStorage.getItem("nome")||'""')}))]);const q=new Date();f=new File([zip(file)],"la-mia-sagoma-"+q.getFullYear()+"-"+String(q.getMonth()+1).padStart(2,"0")+"-"+String(q.getDate()).padStart(2,"0")+".zip",{type:"application/zip"})}
 const r=await consegna(f,b,"Copia pronta: salvala");if(r!=2){b.pronto=null;b.textContent="Salva una copia"}dico(r==1?"Copia creata. Tienila al sicuro, per esempio in File, iCloud o Google Drive.":r?"Premi ancora il pulsante per salvarla.":"Copia non salvata.")}catch(e){dico("Non sono riuscito a creare la copia. Riprova.")}b.disabled=false;stato()};
$("brip").onchange=async e=>{const f=e.target.files[0];e.target.value="";if(!f)return;dico("Leggo la copia…");try{const m=unzip(new Uint8Array(await f.arrayBuffer())),j=JSON.parse(new TextDecoder().decode(m.get("dati.json")));if(j.sagoma!==1||!Array.isArray(j.foto))throw Error("formato");
 const ho=new Set(self.sagoma.tutte().map(d=>d.date)),num=x=>Number.isFinite(x)?x:0,n=[];for(const d of j.foto){const b=m.get(d.date+".jpg");if(!/^\d{4}-\d\d-\d\d$/.test(d.date)||ho.has(d.date)||!b||b[0]!=255||b[1]!=216)continue;ho.add(d.date);n.push({id:"faccia-"+d.date,foto:b.slice().buffer,riga:{kind:"foto",mode:"faccia",date:d.date,pose:{yaw:num(d.pose?.yaw),pitch:num(d.pose?.pitch),roll:num(d.pose?.roll)}}})}
 await A.importa(n);self.amiciDaCopia?.(j.amici,j.nome);dico(n.length?(n.length==1?"Ripristinata 1 foto.":"Ripristinate "+n.length+" foto."):"In questa copia non c'erano foto nuove.")}catch(x){dico(x.name=="QuotaExceededError"?"Non c'è abbastanza spazio sul telefono.":"Questo file non è una copia di La mia sagoma, oppure è rovinato. Scegli il file .zip che avevi salvato.")}};
/* ---- video del recap: solo il proprio, non quello degli amici ---- */
const tipo=self.MediaRecorder&&HTMLCanvasElement.prototype.captureStream&&["video/mp4;codecs=avc1.42E01F","video/mp4","video/webm;codecs=vp9","video/webm"].find(t=>MediaRecorder.isTypeSupported(t)),V=$("rvid");let anno="",gira=0;
const scritta=(x,t)=>{x.fillStyle="#000000b0";x.fillRect(0,1090,900,110);x.fillStyle="#fff";x.font="700 60px system-ui,sans-serif";x.textAlign="center";x.fillText(t,450,1165)};
self.recapAperto=(y,da)=>{anno=y;$("rd").hidden=!!da?.video;if(!da?.video){gira++;V.pronto=null;V.disabled=false;V.textContent="Salva il video"}V.hidden=!tipo||!!(da&&!da.video)};
V.onclick=async()=>{if(V.pronto){const f=V.pronto;V.pronto=null;V.disabled=true;await consegna(f,V,"Salva il file").catch(()=>{});V.disabled=false;V.pronto=f;return}
 const id=++gira,S=self.sagoma,s=$("rc").captureStream(30),pezzi=[],r=new MediaRecorder(s,{mimeType:tipo,videoBitsPerSecond:6e6});r.ondataavailable=e=>e.data.size&&pezzi.push(e.data);const fine=new Promise(y=>r.onstop=y);V.disabled=true;V.textContent="Registro il video…";r.start(1000);
 const ok=await S.recap(anno,{video:1,l:S.anno(anno),pic:S.pic,dopo:scritta});await new Promise(y=>setTimeout(y,900));r.stop();await fine;s.getTracks().forEach(t=>t.stop());if(id!=gira||!ok){if(id==gira){V.disabled=false;V.textContent="Salva il video"}return}
 const t=tipo.split(";")[0];V.pronto=new File([new Blob(pezzi,{type:t})],"recap-"+anno+(t.endsWith("mp4")?".mp4":".webm"),{type:t});V.disabled=false;V.textContent="Video pronto: salvalo"};
/* ---- parti che dipendono dalle foto ---- */
function stato(){const n=self.sagoma?.tutte().length||0;$("esempio").hidden=!!n;$("bsalva").disabled=!n}
document.addEventListener("sagoma",stato);
}
