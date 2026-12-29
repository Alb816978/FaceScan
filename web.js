/* Installazione, uso senza internet e promemoria */
{
const $=i=>document.getElementById(i),dentro=matchMedia("(display-mode: standalone)").matches||navigator.standalone===true,ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform=="MacIntel"&&navigator.maxTouchPoints>1);
if("serviceWorker"in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
let invito=null;const mostra=()=>{$("installa").hidden=dentro;$("ios").hidden=!ios;$("altri").hidden=ios;$("metti").hidden=!invito};
addEventListener("beforeinstallprompt",e=>{e.preventDefault();invito=e;mostra()});addEventListener("appinstalled",()=>{$("installa").hidden=true});
$("metti").onclick=async()=>{const e=invito;invito=null;await e?.prompt();mostra()};mostra();
/* conteggi anonimi: partono solo numeri ("una visita", "una foto"), mai chi, mai quale foto */
const L=localStorage,leggi=()=>{try{return JSON.parse(L.getItem("conta"))||{}}catch(e){return{}}},no=()=>navigator.globalPrivacyControl||navigator.doNotTrack=="1"||L.getItem("noconta")=="1";let parte=0;
const manda=async()=>{const q=leggi();if(parte||!Object.keys(q).length)return;parte=1;let poi=0;try{const r=await fetch("/api/conta",{method:"POST",body:JSON.stringify(q),keepalive:true});if(r.ok||r.status==400){const o=leggi();for(const k in q)if(!(o[k]-=q[k]))delete o[k];L.setItem("conta",JSON.stringify(o))}if(r.ok)poi=1}catch(e){}parte=0;if(poi)manda()};
const segna=(...k)=>{try{if(no()){L.removeItem("conta");return}const q=leggi();for(const x of k)q[x]=Math.min(20,(q[x]||0)+1);L.setItem("conta",JSON.stringify(q));manda()}catch(e){}};
/* su iPhone Safari e l'app nella schermata Home hanno memorie separate: in Safari il dispositivo vale solo da quando lo si usa davvero, cosi' chi apre l'invito e poi installa l'app conta uno */
const safari=(/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1))&&!navigator.standalone;
const dispositivo=()=>{const k=[],d=new Date(),g=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"),primo=L.getItem("primo");if(safari&&!primo&&L.getItem("uso")!="1")return k;if(!primo){L.setItem("primo",g);k.push("n")}if(L.getItem("ultimo")!=g){L.setItem("ultimo",g);k.push("p")}
 const eta=primo?Math.round((new Date(g)-new Date(primo))/864e5):0;for(const n of[1,3,7,14,30])if(eta>=n&&!L.getItem("d"+n)){L.setItem("d"+n,"1");k.push("d"+n)}return k};
/* cose che ogni dispositivo segna una volta sola: tipo, app installata, traguardi di foto */
const tipo=/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1)?"ti":/Android/.test(navigator.userAgent)?"ta":"tc";
const una=()=>{if(!L.getItem("primo"))return[];const k=[tipo],S=self.sagoma;if(L.getItem("profilo"))k.push("pf");for(const x of[1,2,5,10])if(+L.getItem("livello")>=x)k.push("l"+x);if(navigator.standalone||matchMedia("(display-mode:standalone)").matches)k.push("app");if(S?.pronta()){const n=S.tutte().length;if(S.periodi().length)k.push("k0");for(const x of[1,3,7,30,100])if(n>=x)k.push("k"+x)}let v=[];try{v=JSON.parse(L.getItem("segnati"))||[]}catch(e){}const q=k.filter(x=>!v.includes(x)&&!(x[0]=="t"&&v.some(y=>y[0]=="t")));if(q.length)L.setItem("segnati",JSON.stringify([...v,...q]));return q};
const visita=()=>{try{if(!no())segna("v",...dispositivo(),...una())}catch(e){}};document.addEventListener("sagoma",()=>{try{if(no())return;const q=una();if(q.length)segna(...q)}catch(e){}});
document.addEventListener("conta",e=>{try{if(no())return;if(e.detail!="s"&&e.detail!="f"){segna(e.detail);return}L.setItem("uso","1");segna(e.detail,...dispositivo(),...una())}catch(x){}});visita();let via=Date.now();document.addEventListener("visibilitychange",()=>{if(document.hidden)via=Date.now();else if(Date.now()-via>18e5)visita()});
}
