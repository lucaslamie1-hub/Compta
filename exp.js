/* ---------- onglet Dépenses : charges fixes (expenses.json) + dépenses réelles (spends.json) ---------- */
const X_START='2026-12'; /* premier mois où les charges fixes sont comptées */
const X_CATS={home:'Logement',sub:'Abonnements',health:'Santé',beauty:'Beauté',daily:'Quotidien',move:'Transport',other:'Autre'};
const X_VAR={beauty:1,daily:1,move:1}; /* catégories où le montant prévu est un budget, remplacé par le réel */
const X_ALIAS={taxi:['taxi','uber','careem'],coiffeur:['coiffeur','coiffure'],ongles:['ongle','ongles','nails','manucure'],noon:['noon'],spinneys:['spinneys','spinney'],laundry:['laundry','pressing','blanchisserie']};
const xClean={
  items:x=>x&&x.name&&x.amt>0?{id:String(x.id),name:String(x.name),amt:+x.amt,per:x.per==='y'?'y':'m',cat:X_CATS[x.cat]?x.cat:'other',u:+x.u||0}:null,
  spends:x=>x&&x.name&&x.amt>0&&/^\d{4}-\d{2}-\d{2}$/.test(x.date)?{id:String(x.id),name:String(x.name),amt:+x.amt,date:x.date,u:+x.u||0}:null};
const X_FILE={items:'expenses.json',spends:'spends.json'};
const X={},xState={err:false,busy:false,again:false};
for(const k in X_FILE){X[k]={list:[],del:{}};try{const j=JSON.parse(localStorage.getItem('compta.x.'+k));if(j)X[k]=j}catch(e){}}
const xPersist=k=>{try{localStorage.setItem('compta.x.'+k,JSON.stringify(X[k]))}catch(e){}};
function xPut(k,o){o.u=Date.now();const l=X[k].list,i=l.findIndex(y=>y.id===o.id);i<0?l.push(o):l[i]=o;delete X[k].del[o.id];xPersist(k)}
function xDel(k,id){X[k].list=X[k].list.filter(y=>y.id!==id);X[k].del[id]=Date.now();xPersist(k)}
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

/* ---------- calculs (montants en AED) ---------- */
const xEur=a=>a/(FX.usd*AEDPEG);
const xm=a=>eur(xEur(a));
const xKey=(y,m)=>`${y}-${pad(m+1)}`;
const xNowKey=()=>xKey(new Date().getFullYear(),new Date().getMonth());
const words=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/[^a-z0-9]+/).filter(Boolean);
function xMatch(name){const w=words(name);return X.items.list.find(it=>{if(!X_VAR[it.cat])return false;const f=words(it.name)[0];return (X_ALIAS[f]||[f]).some(a=>w.includes(a))})}
function xMonth(k){
  const spends=X.spends.list.filter(s=>s.date.startsWith(k)),real={},extra=[];
  spends.forEach(s=>{const it=xMatch(s.name);it?real[it.id]=(real[it.id]||0)+s.amt:extra.push(s)});
  const lines=(k>=X_START?X.items.list:[]).map(it=>{const plan=it.per==='y'?it.amt/12:it.amt,r=real[it.id]||0;
    /* mois en cours : au moins le budget ; mois passé : le réel s'il existe */
    return {it,plan,real:r,v:!X_VAR[it.cat]||!r?plan:k<xNowKey()?r:Math.max(plan,r)}});
  if(k<X_START)extra.splice(0,extra.length,...spends);
  const out=lines.reduce((a,l)=>a+l.v,0)+extra.reduce((a,s)=>a+s.amt,0);
  return {k,lines,spends,extra,out,inc:sum(S.tx.filter(t=>t.date.startsWith(k)))}}

/* ---------- rendu ---------- */
function renderExp(){
  const year=V.xv==='year',y=V.y,m=V.m;
  const months=year?[...Array(12)].map((_,i)=>xKey(y,i)).filter(k=>k<=xNowKey()&&(k>=X_START||X.spends.list.some(s=>s.date.startsWith(k)))):[xKey(y,m)];
  const ms=months.map(xMonth),inc=ms.reduce((a,o)=>a+o.inc,0),out=ms.reduce((a,o)=>a+o.out,0),net=inc-xEur(out);
  const spent=ms.flatMap(o=>o.spends),spentT=spent.reduce((a,s)=>a+s.amt,0);
  const canNext=year?y<now.getFullYear():xKey(y,m)<xNowKey();
  const row=(act,id,title,sub,val)=>`<button class="row" data-act="${act}" data-id="${esc(id)}"><span style="min-width:0"><div class="n">${esc(title)}</div><div class="s">${sub}</div></span><span class="v">${val}</span></button>`;
  let detail='';
  if(year){detail=`<div class="card"><h2>Mois par mois</h2>${ms.slice().reverse().map(o=>{const n=o.inc-xEur(o.out),mi=+o.k.slice(5)-1;return row('x-month',o.k,MONTHS[mi][0].toUpperCase()+MONTHS[mi].slice(1),`Rentré ${eur(o.inc)} · dépensé ${xm(o.out)}`,`<span style="color:var(--${n<0?'bad':'good'})">${eur(n)}</span>`)}).join('')||'<div class="empty">Aucune dépense cette année</div>'}</div>`}
  else{const o=ms[0];
    const cats=Object.keys(X_CATS).map(c=>({c,l:o.lines.filter(l=>l.it.cat===c)})).filter(g=>g.l.length);
    detail=`<div class="card"><h2>Mes dépenses du mois<button data-act="x-paste">Coller une liste</button></h2>${o.spends.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(s=>row('x-spend',s.id,s.name,fdate(s),xm(s.amt))).join('')||'<div class="empty">Rien pour ce mois. Appuie sur + ou colle ta liste.</div>'}</div>
    <div class="card"><h2>Charges et budgets<button data-act="x-item">Ajouter</button></h2>${cats.map(g=>`<div class="al" style="margin-left:0">${X_CATS[g.c]}</div>${g.l.map(l=>row('x-item',l.it.id,l.it.name,X_VAR[l.it.cat]?(l.real?`Réel ${xm(l.real)} sur ${xm(l.plan)} prévus`:'Budget prévu'):l.it.per==='y'?xm(l.it.amt)+' par an':'Chaque mois',xm(l.v))).join('')}`).join('')||`<div class="empty">${o.k<X_START?'Les charges fixes sont comptées à partir de décembre 2026.':GH?'Aucune charge fixe.':'Active la synchronisation dans les réglages pour récupérer tes charges.'}</div>`}</div>`}
  document.getElementById('app').innerHTML=head()+`
  <div class="seg" style="margin-top:8px;grid-template-columns:1fr 1fr"><button class="${year?'':'on'}" data-act="x-view" data-v="month">Mois</button><button class="${year?'on':''}" data-act="x-view" data-v="year">Année</button></div>
  <div class="nav"><b>${year?'Année '+y:MONTHS[m]+' '+y}</b><span class="nb"><button data-act="x-prev" aria-label="Précédent">${ICON.l}</button><button data-act="x-next" aria-label="Suivant" ${canNext?'':'disabled'}>${ICON.r}</button></span></div>
  ${xState.err?'<p class="hint red">Synchronisation des dépenses impossible pour le moment.</p>':''}
  <div class="card hero"><div class="lbl">Ce qu'il te reste</div><div class="big" style="font-size:${bigSz(bigTxt(eur(net)))}px;color:var(--${net<0?'bad':'good'})">${bigTxt(eur(net))}</div></div>
  <div class="stats" style="grid-template-columns:1fr 1fr"><div class="stat"><span>Rentré</span><b>${eur(inc)}</b></div><div class="stat"><span>Dépensé</span><b class="red">${xm(out)}</b><i>${spent.length?'dont '+xm(spentT)+' saisis':'charges prévues'}</i></div></div>
  ${detail}<div style="height:30px"></div>`}

/* ---------- saisie ---------- */
function xParse(text,def){
  let date=def;const out=[];
  text.split(/\r?\n/).forEach(raw=>{let l=raw.trim();if(!l)return;
    const d=l.match(/^(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?(?=\s|:|$)/);let day=date;
    if(d&&+d[1]>=1&&+d[1]<=31&&+d[2]>=1&&+d[2]<=12){let y=d[3]?+(d[3].length===2?'20'+d[3]:d[3]):+def.slice(0,4);
      if(!d[3]&&`${y}-${pad(+d[2])}-${pad(+d[1])}`>todayStr())y--;
      day=`${y}-${pad(+d[2])}-${pad(+d[1])}`;l=l.slice(d[0].length).replace(/^\s*:?\s*/,'');if(!l){date=day;return}}
    const re=/\d+(?:[ \u00a0]\d{3})*(?:[.,]\d+)?/g;let a,last=null;while(a=re.exec(l))last=a;if(!last)return;
    const amt=amtNum(last[0]),name=(l.slice(0,last.index)+l.slice(last.index+last[0].length)).replace(/\b(aed|dhs?|dirhams?)\b/gi,'').replace(/^[\s:=\-–]+|[\s:=\-–]+$/g,'').replace(/\s+/g,' ');
    if(amt>0)out.push({name:name||'Dépense',amt,date:day})});
  return out}
function xSheetPaste(){layer(`<div class="grab"></div><h3>Coller mes dépenses</h3>
  <div class="grp"><div class="fld"><label>Date</label><input id="x-date" type="date" value="${todayStr()}"></div></div>
  <textarea id="x-text" aria-label="Liste des dépenses" placeholder="Une dépense par ligne, en AED :&#10;taxi 45&#10;noon 120&#10;28/12 restaurant 300" style="width:100%;height:200px;margin-top:12px;border:0;border-radius:14px;padding:14px;background:var(--card);color:var(--ink);font:16px/1.4 inherit;outline:0;resize:none"></textarea>
  <p class="hint" id="x-prev">Une date au début d'une ligne (28/12) remplace la date du haut.</p>
  <button class="btn p" data-act="x-pastego">Ajouter</button><button class="btn s" data-act="close">Annuler</button>`)}
function xSheetSpend(id){const s=X.spends.list.find(x=>x.id===id);
  layer(`<div class="grab"></div><h3>${s?'Modifier la dépense':'Nouvelle dépense'}</h3>
  <input class="amt" id="x-amt" inputmode="decimal" placeholder="0 AED" value="${s?s.amt:''}" autocomplete="off" aria-label="Montant en AED">
  <div class="grp"><div class="fld"><label>Quoi</label><input id="x-name" list="x-dl" placeholder="Ex. Taxi" value="${esc(s?s.name:'')}" autocomplete="off"></div><div class="fld"><label>Date</label><input id="x-date" type="date" value="${s?s.date:todayStr()}"></div></div>
  <datalist id="x-dl">${[...new Set([...X.items.list.filter(i=>X_VAR[i.cat]),...X.spends.list].map(i=>i.name))].map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
  <button class="btn p" data-act="x-spendsave" data-id="${s?s.id:''}">Enregistrer</button>
  ${s?`<button class="btn d" data-act="x-delete" data-k="spends" data-id="${s.id}">Supprimer</button>`:'<button class="btn s" data-act="x-paste">Coller une liste</button>'}<button class="btn s" data-act="close">Annuler</button>`)}
function xSheetItem(id){const i=X.items.list.find(x=>x.id===id);
  layer(`<div class="grab"></div><h3>${i?'Modifier la charge':'Nouvelle charge'}</h3>
  <input class="amt" id="x-amt" inputmode="decimal" placeholder="0 AED" value="${i?i.amt:''}" autocomplete="off" aria-label="Montant en AED">
  <div class="grp"><div class="fld"><label>Nom</label><input id="x-name" value="${esc(i?i.name:'')}" autocomplete="off"></div>
  <div class="fld"><label>Rythme</label><select id="x-per" style="flex:1;border:0;background:transparent;text-align:right"><option value="m">Par mois</option><option value="y" ${i&&i.per==='y'?'selected':''}>Par an</option></select></div>
  <div class="fld"><label>Type</label><select id="x-cat" style="flex:1;border:0;background:transparent;text-align:right">${Object.entries(X_CATS).map(([k,n])=>`<option value="${k}" ${(i?i.cat:'other')===k?'selected':''}>${n}</option>`).join('')}</select></div></div>
  <button class="btn p" data-act="x-itemsave" data-id="${i?i.id:''}">Enregistrer</button>${i?`<button class="btn d" data-act="x-delete" data-k="items" data-id="${i.id}">Supprimer</button>`:''}<button class="btn s" data-act="close">Annuler</button>`)}

document.addEventListener('input',e=>{if(e.target.id!=='x-text'&&e.target.id!=='x-date')return;const t=document.getElementById('x-text');if(!t)return;
  const l=xParse(t.value,document.getElementById('x-date').value||todayStr());document.getElementById('x-prev').textContent=l.length?`${l.length} dépense${l.length>1?'s':''} reconnue${l.length>1?'s':''} · ${Math.round(l.reduce((a,s)=>a+s.amt,0)*100)/100} AED`:'Aucune ligne reconnue pour le moment.'});
document.addEventListener('click',e=>{const el=e.target.closest('[data-act]');if(!el)return;const a=el.dataset.act;
  if(a==='mode'&&el.dataset.m==='exp'){xSync();return}
  if(!a.startsWith('x-'))return;
  const val=id=>document.getElementById(id).value,done=()=>{closeLayer();render();xSync()};
  if(a==='x-view'){V.xv=el.dataset.v;render()}
  else if(a==='x-prev'||a==='x-next'){const d=a==='x-next'?1:-1;if(V.xv==='year')V.y+=d;else{const t=new Date(V.y,V.m+d,1);V.y=t.getFullYear();V.m=t.getMonth()}render()}
  else if(a==='x-month'){V.xv='month';V.y=+el.dataset.id.slice(0,4);V.m=+el.dataset.id.slice(5)-1;render();window.scrollTo(0,0)}
  else if(a==='x-paste')xSheetPaste();
  else if(a==='x-spend')xSheetSpend(el.dataset.id);
  else if(a==='x-item')xSheetItem(el.dataset.id);
  else if(a==='x-pastego'){const l=xParse(val('x-text'),val('x-date')||todayStr());if(!l.length){document.getElementById('x-prev').textContent='Aucune ligne reconnue : écris par exemple « taxi 45 ».';return}
    l.forEach(s=>xPut('spends',{id:uid(),...s}));V.xv='month';V.y=+l[0].date.slice(0,4);V.m=+l[0].date.slice(5,7)-1;done()}
  else if(a==='x-spendsave'||a==='x-itemsave'){const amt=parseAmt(val('x-amt')),name=val('x-name').trim();
    if(!(amt>0))return document.getElementById('x-amt').focus();if(!name)return document.getElementById('x-name').focus();
    if(a==='x-spendsave'){const date=val('x-date')||todayStr();xPut('spends',{id:el.dataset.id||uid(),name,amt,date});V.y=+date.slice(0,4);V.m=+date.slice(5,7)-1}
    else xPut('items',{id:el.dataset.id||uid(),name,amt,per:val('x-per'),cat:val('x-cat')});done()}
  else if(a==='x-delete'){if(!el.dataset.sure){el.dataset.sure=1;el.textContent='Confirmer la suppression';return}xDel(el.dataset.k,el.dataset.id);done()}
});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)xSync()});
setInterval(()=>{if(V.mode==='exp'&&!document.hidden)xSync()},30000);
xSync();
