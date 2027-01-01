/* ---------- onglet Dépenses : charges fixes (expenses.json) + dépenses réelles (spends.json) ---------- */
const X_START='2026-01'; /* premier mois où les charges fixes sont comptées */
const X_REAL='2027-01'; /* à partir de là, les budgets ne comptent que le réel saisi */
const X_CATS={home:'Logement',sub:'Abonnements',health:'Santé',beauty:'Beauté',daily:'Quotidien',move:'Transport',other:'Autre'};
const X_VAR={beauty:1,daily:1,move:1}; /* catégories où le montant prévu est un budget, remplacé par le réel */
const X_ALIAS={taxi:['taxi','uber','careem'],coiffeur:['coiffeur','coiffure'],ongles:['ongle','ongles','nail','nails','manucure'],noon:['noon'],spinneys:['spinneys','spinney'],laundry:['laundry','pressing','blanchisserie'],
  wi:['wifi','wi','internet'],climatisation:['climatisation','clim','ac'],telephone:['telephone','tel','5g','etisalat'],assurance:['assurance','maladie','mutuelle'],
  loyer:['loyer','rent'],dewa:['dewa']};
const xClean={
  items:x=>x&&x.name&&x.amt>0?{id:String(x.id),name:String(x.name),amt:+x.amt,per:x.per==='y'?'y':'m',cat:X_CATS[x.cat]?x.cat:'other',u:+x.u||0,...(/^\d{4}-\d{2}$/.test(x.from)?{from:x.from}:{})}:null,
  spends:x=>x&&x.name&&x.amt>0&&/^\d{4}-\d{2}-\d{2}$/.test(x.date)?{id:String(x.id),name:String(x.name),amt:+x.amt,date:x.date,u:+x.u||0}:null};
const X_FILE={items:'expenses.json',spends:'spends.json'};
const X={},xState={err:false,busy:false,again:false};
for(const k in X_FILE){X[k]={list:[],del:{}};try{const j=JSON.parse(localStorage.getItem('compta.x.'+k));if(j)X[k]=j}catch(e){}}
const xPersist=k=>{try{localStorage.setItem('compta.x.'+k,JSON.stringify(X[k]))}catch(e){}};
const xCanon=o=>JSON.stringify([o.list.slice().sort((a,b)=>a.id<b.id?-1:1),Object.keys(o.del).sort().map(i=>[i,o.del[i]])]);
async function xSyncFile(k){
  const url=()=>'https://api.github.com/repos/'+GH.repo+'/contents/'+X_FILE[k];
  for(let n=0;n<4;n++){
    const h={Authorization:'Bearer '+GH.token,Accept:'application/vnd.github+json'};
    const r=await fetch(url(),{headers:h,cache:'no-store'});let rem={list:[],del:{}},sha=null;
    if(r.status===200){const j=await r.json();sha=j.sha;const d=JSON.parse(unb64(j.content));rem={list:(d[k]||[]).map(xClean[k]).filter(Boolean),del:d.del||{}}}
    else if(r.status!==404)throw new Error(r.status);
    const del={};for(const d of [rem.del,X[k].del])for(const i in d)del[i]=Math.max(del[i]||0,d[i]);
    const m={};for(const o of [...rem.list,...X[k].list])if(!m[o.id]||o.u>m[o.id].u)m[o.id]=o;
    X[k]={list:Object.values(m).filter(o=>!(o.id in del&&del[o.id]>=o.u)),del};xPersist(k);
    if(xCanon(X[k])===xCanon(rem))return;
    const p=await fetch(url(),{method:'PUT',headers:h,body:JSON.stringify(Object.assign({message:'sync dépenses',content:b64(JSON.stringify({[k]:X[k].list,del}))},sha?{sha}:{}))});
    if(p.ok)return;if(p.status!==409&&p.status!==422)throw new Error(p.status);
  }
  throw new Error('conflit');
}
async function xSync(){if(!GH)return;if(xState.busy){xState.again=true;return}xState.busy=true;
  const sig=()=>xCanon(X.items)+xCanon(X.spends)+xState.err,before=sig();
  try{await xSyncFile('items');await xSyncFile('spends');xState.err=false}catch(e){xState.err=true}
  xState.busy=false;if(sig()!==before&&V.mode==='exp'&&!document.getElementById('layer').innerHTML)render();
  if(xState.again){xState.again=false;xSync()}}

/* l'onglet Dépenses a son propre mois, indépendant des autres onglets */
V.dy=now.getFullYear();V.dm=now.getMonth();

/* ---------- calculs (montants en AED) ---------- */
/* AED → valeur à passer à eur() : en euros, au taux du mois ; en AED et $, la parité est fixe */
const xEur=(a,k)=>a/((CUR==='EUR'&&k?usdFor(k):FX.usd)*AEDPEG);
const xm=(a,k)=>eur(xEur(a,k));
const xKey=(y,m)=>`${y}-${pad(m+1)}`;
const xNowKey=()=>xKey(new Date().getFullYear(),new Date().getMonth());
const words=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/[^a-z0-9]+/).filter(Boolean);
/* Budgets courants (taxi, coiffeur…) : le mot-clé suffit. Factures fixes, loyer, assurance et Noon Minutes :
   tout le libellé doit désigner la charge, sinon (« coque téléphone ») c'est une dépense en plus. */
const X_FILL='facture bill abonnement mensuel mensualite mois paiement pour du de d la le l mon ma janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre'.split(' ');
function xMatch(name){const w=words(name);return X.items.list.find(it=>{const n=words(it.name),f=n[0],keys=X_ALIAS[f]||[f];
  if(!keys.some(a=>w.includes(a)))return false;
  if(X_VAR[it.cat]&&f!=='noon')return true;
  const ok=new Set([...keys,...n,...X_FILL]);return w.every(x=>ok.has(x)||/^\d+$/.test(x))})}
function xMonth(k){
  const spends=X.spends.list.filter(s=>s.date.startsWith(k)),real={},extra=[];
  /* à partir de X_REAL, les budgets variables n'ont plus de ligne : chaque dépense envoyée s'affiche et compte telle quelle */
  const off=it=>(it.from&&k<it.from)||(k>=X_REAL&&X_VAR[it.cat]); /* from : premier mois d'une charge ajoutée après coup */
  spends.forEach(s=>{const it=xMatch(s.name);it&&!off(it)?real[it.id]=(real[it.id]||0)+s.amt:extra.push(s)});
  const lines=(k>=X_START?X.items.list.filter(it=>!off(it)):[]).map(it=>{const plan=it.per==='y'?it.amt/12:it.amt,r=real[it.id]||0;let v=plan;
    /* charge annuelle : déjà répartie sur 12 mois, un paiement saisi ne s'ajoute pas */
    if(it.per!=='y'){if(!X_VAR[it.cat])v=r||plan;else if(r)v=k<xNowKey()?r:Math.max(plan,r)}
    return {it,plan,real:r,v}});
  if(k<X_START)extra.splice(0,extra.length,...spends);
  const out=lines.reduce((a,l)=>a+l.v,0)+extra.reduce((a,s)=>a+s.amt,0);
  return {k,lines,spends,extra,out,inc:sum(S.tx.filter(t=>t.date.startsWith(k)))}}

/* ---------- rendu ---------- */
function renderExp(){
  const year=V.xv==='year',y=V.dy,m=V.dm;
  const months=year?[...Array(12)].map((_,i)=>xKey(y,i)).filter(k=>k<=xNowKey()&&(k>=X_START||X.spends.list.some(s=>s.date.startsWith(k)))):[xKey(y,m)];
  const ms=months.map(xMonth),inc=ms.reduce((a,o)=>a+o.inc,0),out=ms.reduce((a,o)=>a+xEur(o.out,o.k),0),net=inc-out;
  const spent=ms.flatMap(o=>o.spends),spentT=spent.reduce((a,s)=>a+((xMatch(s.name)||{}).per==='y'?0:xEur(s.amt,s.date.slice(0,7))),0);
  const canNext=year?y<now.getFullYear():xKey(y,m)<xNowKey();
  const row=(act,id,title,sub,val)=>`<button class="row" ${act?`data-act="${act}"`:'style="cursor:default"'} data-id="${esc(id)}"><span style="min-width:0"><div class="n">${esc(title)}</div><div class="s">${sub}</div></span><span class="v">${val}</span></button>`;
  let detail='';
  if(year){detail=`<div class="card"><h2>Mois par mois</h2>${ms.slice().reverse().map(o=>{const n=o.inc-xEur(o.out,o.k),mi=+o.k.slice(5)-1;return row('x-month',o.k,MONTHS[mi][0].toUpperCase()+MONTHS[mi].slice(1),`Rentré ${eur(o.inc)} · dépensé ${xm(o.out,o.k)}`,`<span style="color:var(--${n<0?'bad':'good'})">${eur(n)}</span>`)}).join('')||'<div class="empty">Aucune dépense cette année</div>'}</div>`}
  else{const o=ms[0];
    const cats=Object.keys(X_CATS).map(c=>({c,l:o.lines.filter(l=>l.it.cat===c)})).filter(g=>g.l.length);
    detail=`<div class="card"><h2>Mes dépenses du mois</h2>${o.spends.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(s=>row('',s.id,s.name,fdate(s),xm(s.amt,o.k))).join('')||'<div class="empty">Aucune dépense saisie pour ce mois.</div>'}</div>
    <div class="card"><h2>Charges et budgets</h2>${cats.map(g=>`<div class="al" style="margin-left:0">${X_CATS[g.c]}</div>${g.l.map(l=>row('',l.it.id,l.it.name,X_VAR[l.it.cat]?(l.real?`Réel ${xm(l.real,o.k)} sur ${xm(l.plan,o.k)} prévus`:'Budget prévu'):l.it.per==='y'?xm(l.it.amt,o.k)+' par an':'Chaque mois',xm(l.v,o.k))).join('')}`).join('')||`<div class="empty">${o.k<X_START?'Les charges fixes sont comptées à partir de janvier 2026.':GH?'Aucune charge fixe.':'Active la synchronisation dans les réglages pour récupérer tes charges.'}</div>`}</div>`}
  document.getElementById('app').innerHTML=head()+`
  <div class="nav"><b>${year?'Année '+y:MONTHS[m]+' '+y}</b><span class="nb"><button data-act="x-prev" aria-label="Précédent">${ICON.l}</button><button data-act="x-next" aria-label="Suivant" ${canNext?'':'disabled'}>${ICON.r}</button></span></div>
  <div class="seg" style="margin:10px 0 8px;grid-template-columns:1fr 1fr"><button class="${year?'':'on'}" data-act="x-view" data-v="month">Mois</button><button class="${year?'on':''}" data-act="x-view" data-v="year">Année</button></div>
  ${xState.err?'<p class="hint red">Synchronisation des dépenses impossible pour le moment.</p>':''}
  <div class="card hero"><div class="lbl">Ce qu'il te reste</div><div class="big" style="font-size:${bigSz(bigTxt(eur(net)))}px;color:var(--${net<0?'bad':'good'})">${bigTxt(eur(net))}</div></div>
  <div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat"><span>Rentré</span><b>${eur(inc)}</b></div><div class="stat"><span>Dépensé</span><b class="red">${eur(out)}</b><i>${spent.length?'dont '+eur(spentT)+' saisis':(months.some(k=>k<X_REAL)?'charges prévues':'charges fixes')}</i></div></div>
  ${detail}<div style="height:30px"></div>`}

document.addEventListener('click',e=>{const el=e.target.closest('[data-act]');if(!el)return;const a=el.dataset.act;
  if(a==='mode'&&el.dataset.m==='exp'){xSync();return}
  if(!a.startsWith('x-'))return;
  if(a==='x-view'){V.xv=el.dataset.v;render()}
  else if(a==='x-prev'||a==='x-next'){const d=a==='x-next'?1:-1;if(V.xv==='year')V.dy+=d;else{const t=new Date(V.dy,V.dm+d,1);V.dy=t.getFullYear();V.dm=t.getMonth()}render()}
  else if(a==='x-month'){V.xv='month';V.dy=+el.dataset.id.slice(0,4);V.dm=+el.dataset.id.slice(5)-1;render();window.scrollTo(0,0)}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)xSync()});
setInterval(()=>{if(V.mode==='exp'&&!document.hidden)xSync()},30000);
xSync();
