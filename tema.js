/* Colori dell'app: colore 1 = sfondo, colore 2 = scritte e tasti. Gli altri si ricavano da questi due.
   Si carica per primo, cosi' la pagina non lampeggia con i colori vecchi. */
(()=>{
const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),hex=c=>"#"+c.map(x=>Math.round(x).toString(16).padStart(2,"0")).join(""),mix=(a,b,t)=>{const A=rgb(a),B=rgb(b);return hex(A.map((x,i)=>x+(B[i]-x)*t))};
const lum=h=>{const[r,g,b]=rgb(h).map(x=>(x/=255)<=.03928?x/12.92:((x+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b},contrasto=(a,b)=>{const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
const finoA=(a,b,t,c)=>{while(t<1&&contrasto(a,mix(a,b,t))<c)t+=.03;return mix(a,b,Math.min(1,t))};
/* [nome, colore 1, colore 2]; quanti amici invitati servono */
const GRUPPI=[
[0,"Di partenza",[["Bianco e nero","#000000","#ffffff"],["Cartone","#8f7f60","#17120a"],["Palude","#3b3d1e","#c2bc72"],["Nebbia","#85897f","#10120f"]]],
[1,"FaceDay Silver",[["Argento","#16181c","#cfd6e0"],["Carta","#f4f1ea","#1d1b18"],["Mattone","#3a1512","#f0b7a4"],["Bosco","#0f2a1d","#a9dcb5"],["Notte","#0d1533","#a8bcff"],["Prugna","#2a1030","#e3b3ef"]]],
[2,"FaceDay Gold",[["Oro","#1a1404","#f5c84b"],["Menta","#dff7ec","#0b4a38"],["Corallo","#fff0ea","#a82c15"],["Oceano","#032b3d","#6fe0f5"],["Lavanda","#efeaff","#43299c"],["Lime","#10160a","#c8f54a"],["Rosa","#ffe6ef","#a0134f"],["Rame","#1d0f08","#f09a5f"]]],
[5,"FaceDay Platinum",[["Platino","#eceff3","#1f2733"],["Neon","#07060d","#ff5fdc"],["Aurora","#04151f","#5effc3"],["Tramonto","#2b0a2e","#ff9a5a"],["Elettrico","#1a1aff","#ffffff"],["Fuoco","#c81e08","#ffffff"],["Smeraldo","#00553a","#d7ffe9"],["Banana","#ffe14a","#221a00"],["Zaffiro","#061a5c","#8fd0ff"],["Ciliegia","#5c0620","#ffc2cf"],["Ghiaccio","#d8f1ff","#083b66"],["Reale","#3a0ca3","#ffd9f7"]]]];
/* l'ultimo: trama di diamanti su sfondo, tasti e barre. Il velo tiene leggibili le scritte */
const DIAMANTI=[["Diamante","#0a0c12","#ffffff"],["Diamante chiaro","#f3f5f8","#10131a"]];
const TITOLI=[[1,"FaceDay Silver","silver"],[2,"FaceDay Gold","gold"],[5,"FaceDay Platinum","platinum"],[10,"FaceDay Osmium","osmium"],[1000,"FaceDay Creatore","diamond"]],titolo=n=>TITOLI.filter(t=>n>=t[0]).pop()||null;
/* tavola graduata: 8 gradazioni per 10 tinte piu' i grigi = 88 colori, per tutti e due */
const hsl=(h,s,l)=>{s/=100;l/=100;const a=s*Math.min(l,1-l),f=n=>{const k=(n+h/30)%12;return 255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))};return hex([f(0),f(8),f(4)])};
const TAVOLA=[8,16,26,40,55,68,80,93].map((l,i)=>[...[0,22,42,75,135,172,200,225,268,325].map(h=>hsl(h,l>85?90:78,l)),hsl(0,0,[0,14,26,40,55,70,86,100][i])]);
const buono=c=>/^#[0-9a-f]{6}$/.test(c),valido=t=>!!t&&buono(t.a)&&buono(t.b)&&contrasto(t.a,t.b)>=4.5;
const leggi=()=>{try{const t=JSON.parse(localStorage.getItem("tema"));return valido(t)?{a:t.a,b:t.b,...(t.d?{d:1}:{})}:{a:"#000000",b:"#ffffff"}}catch(e){return{a:"#000000",b:"#ffffff"}}};
function applica(t){const{a,b}=t,s=document.documentElement.style,base=a=="#000000"&&b=="#ffffff",v={bg:a,ink:b,hi:b,deep:mix(a,b,.067),su:mix(a,b,.17),bo:mix(a,b,.27),mut:base?"#b8b8b8":finoA(mix(a,b,.1),b,.62,4.5),line:base?"#5c5c5c":finoA(a,b,.36,3)};
 v.si="#2fbf5b";v.no="#e5383b";for(const k of["si","no"])v[k+"b"]=contrasto(a,v[k])<2?b:v[k];
 if(t.d){v.mut=mix(a,b,.86);v.line=mix(a,b,.62);v.bo=mix(a,b,.45)}
 for(const k in v)s.setProperty("--"+k,v[k]);const e=document.documentElement;if(t.d){e.setAttribute("data-dia",lum(a)<.18?"scuro":"chiaro");v.d=1;if(!Tema.img){Tema.img=new Image();Tema.img.src="diamante.jpg"}}else e.removeAttribute("data-dia");s.colorScheme=lum(a)<.18?"dark":"light";const m=document.querySelector('meta[name="theme-color"]');if(m)m.content=a;self.tinte=v;document.dispatchEvent(new CustomEvent("tema"))}
/* scintille: nascono sui bordi delle cose visibili, poche alla volta; ferme con la fotocamera o a schermo spento */
const CHE="h1,h2,button.main,.tit,.faccia,#pnum div,#pnum dd,#stage,#abar,#pbar,#menu [aria-current=page] svg,#pstrip button,.sfida ol li.si,#pchi b,#titoli li";
setInterval(()=>{const e=document.documentElement;if(!e.hasAttribute("data-dia")||document.hidden||document.body?.dataset.s=="live"||matchMedia("(prefers-reduced-motion:reduce)").matches||document.querySelectorAll(".brillo").length>9)return;
 const dove=document.querySelector("dialog[open]")||document.body,l=[...dove.querySelectorAll(CHE)].map(x=>x.getBoundingClientRect()).filter(r=>r.width>4&&r.bottom>0&&r.top<innerHeight);if(!l.length)return;const r=l[Math.random()*l.length|0],w=Math.min(r.width,innerWidth-r.left),q=document.createElement("i"),z=10+Math.random()*20,lato=Math.random();
 q.className="brillo";q.style.cssText="width:"+z+"px;height:"+z+"px;left:"+(r.left+(lato<.5?Math.random()*w:lato<.75?0:w)-z/2)+"px;top:"+(r.top+(lato<.5?(Math.random()<.5?.1:.9):Math.random())*r.height-z/2)+"px";dove.append(q);setTimeout(()=>q.remove(),1000)},220);
self.Tema={GRUPPI,DIAMANTI,TITOLI,TAVOLA,titolo,contrasto,valido,leggi,applica,scegli:t=>{if(!valido(t))return false;try{localStorage.setItem("tema",JSON.stringify({a:t.a,b:t.b,...(t.d?{d:1}:{})}))}catch(e){}applica(t);return true}};
applica(leggi());
})();
