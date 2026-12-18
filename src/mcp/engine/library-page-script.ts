// Library page client script — split out of library-gallery.ts.
//
// Plain ES5-ish browser JS in a string (the page is served straight from the
// server, no bundle). Owns: search + type / folder / collection filters, sort
// and view (remembered), theme, the popover menus (folder ⋯, card ⋯), card
// management (collection, rename, move, delete), folder management, thumbnail
// retry, and the live SSE feed.

/** Inline in <head>: thumbnails can fail before the body script has run. */
export const LIBRARY_HEAD_SCRIPT = `// ── thumbnails: a busy server answers 503; retry with backoff before giving up ──
window.__thumbRetry=function(img){var n=+(img.dataset.retry||0);var c=img.closest('.card');if(n>=2){if(c)c.classList.add('noimg');img.parentNode.classList.remove('loading');return;}
img.dataset.retry=n+1;setTimeout(function(){var b=img.getAttribute('src').split('&r=')[0];img.setAttribute('src',b+'&r='+(n+1));},600*Math.pow(2,n));};`;

export const LIBRARY_SCRIPT = `var q=document.getElementById('q'),cards=[].slice.call(document.querySelectorAll('.card')),grid=document.querySelector('.grid');
var chips=[].slice.call(document.querySelectorAll('.chip')),colf=document.getElementById('colf'),sortf=document.getElementById('sortf'),folderf=document.getElementById('folderf');
var type='',fdir='';
function J(u,b){return fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json().catch(function(){return{};}).then(function(j){if(!r.ok||j.ok===false)throw new Error(j.error||('HTTP '+r.status));return j;});});}
// ── filter ──
function apply(){var t=q.value.toLowerCase().trim(),fl=fdir.toLowerCase(),col=colf?colf.value:'',any=false;
cards.forEach(function(c){var m=(!t||c.dataset.name.indexOf(t)>=0)&&(!type||c.dataset.type===type)&&(!col||c.dataset.col===col)&&(!fl||c.dataset.proj===fl);var d=m?'':'none';if(c.style.display!==d)c.style.display=d;if(m)any=true;});
var e=document.getElementById('empty');if(e)e.style.display=any?'none':'block';}
q.addEventListener('input',apply);
chips.forEach(function(ch){ch.addEventListener('click',function(){type=ch.dataset.t||'';chips.forEach(function(x){x.classList.toggle('on',(x.dataset.t||'')===type);});apply();});});
if(colf)colf.addEventListener('change',apply);
function counts(){if(!colf)return;[].forEach.call(colf.options,function(o){if(!o.value)return;var n=cards.filter(function(c){return c.dataset.col===o.value;}).length;o.textContent=o.value+' ('+n+')';});}
// ── sort + view (remembered) ──
var sortKey='newest',view='grid';try{sortKey=localStorage.getItem('folio-lib-sort')||'newest';view=localStorage.getItem('folio-lib-view')||'grid';}catch(e){}
function cmp(a,b){if(sortKey==='name')return a.dataset.nm.localeCompare(b.dataset.nm);
if(sortKey==='type')return a.dataset.type.localeCompare(b.dataset.type)||a.dataset.nm.localeCompare(b.dataset.nm);
if(sortKey==='project')return a.dataset.proj.localeCompare(b.dataset.proj)||a.dataset.nm.localeCompare(b.dataset.nm);
return (b.dataset.mod||'').localeCompare(a.dataset.mod||'');}
function sortNow(){var s=cards.slice().sort(cmp),k=grid.firstElementChild,same=true;for(var i=0;i<s.length;i++){while(k&&!k.classList.contains('card'))k=k.nextElementSibling;if(k!==s[i]){same=false;break;}k=k.nextElementSibling;}if(same)return;s.forEach(function(el){grid.appendChild(el);});}
function setSort(k){sortKey=k;try{localStorage.setItem('folio-lib-sort',k);}catch(e){}if(sortf)sortf.value=k;sortNow();apply();}
if(sortf)sortf.addEventListener('change',function(){setSort(sortf.value);});
var viewbs=[].slice.call(document.querySelectorAll('.viewb'));
function setView(v){view=v;try{localStorage.setItem('folio-lib-view',v);}catch(e){}document.body.dataset.view=v;viewbs.forEach(function(b){b.classList.toggle('on',b.dataset.v===v);});}
viewbs.forEach(function(b){b.addEventListener('click',function(){setView(b.dataset.v);});});
var T=document.getElementById('theme');
function setT(m){document.documentElement.dataset.theme=m;try{localStorage.setItem('folio-lib-theme',m);}catch(e){}}
if(T)T.addEventListener('click',function(){setT(document.documentElement.dataset.theme==='light'?'dark':'light');});
// ── popovers: fixed-position so no scroller clips them; one open at a time ──
var openPop=null;
function closePop(){if(!openPop)return;openPop.pop.hidden=true;var c=openPop.btn.closest('.card');if(c)c.classList.remove('menu-open');openPop.btn.setAttribute('aria-expanded','false');openPop=null;}
function togglePop(btn,pop){if(openPop&&openPop.pop===pop){closePop();return;}closePop();pop.hidden=false;
var r=btn.getBoundingClientRect(),w=pop.offsetWidth,h=pop.offsetHeight;var x=Math.min(Math.max(8,r.right-w),innerWidth-w-8);var y=r.bottom+4;if(y+h>innerHeight-8)y=Math.max(8,r.top-h-4);
pop.style.left=x+'px';pop.style.top=y+'px';openPop={btn:btn,pop:pop};btn.setAttribute('aria-expanded','true');var c=btn.closest('.card');if(c)c.classList.add('menu-open');}
document.addEventListener('click',function(e){if(openPop&&!openPop.pop.contains(e.target)&&!openPop.btn.contains(e.target))closePop();});
document.addEventListener('keydown',function(e){if(e.key==='Escape')closePop();});
addEventListener('scroll',closePop,true);addEventListener('resize',closePop);
// ── cards ──
function addColOption(name){if(colf&&![].some.call(colf.options,function(o){return o.value===name;})){var o=document.createElement('option');o.value=name;o.textContent=name;colf.appendChild(o);}
var s=document.getElementById('cardcol');if(s&&![].some.call(s.options,function(o){return o.value===name;})){var o2=document.createElement('option');o2.value=name;o2.textContent=name;s.insertBefore(o2,s.querySelector('option[value="__new__"]'));}}
function busy(c,p){c.classList.add('saving');return p.then(function(j){c.classList.remove('saving');return j;},function(e){c.classList.remove('saving');alert('Could not save: '+(e.message||'error'));return null;});}
// One ⋯ menu for every card (library-gallery cardMenu), filled for the card that opened it.
var ops=document.getElementById('cardops'),opsOpen=document.getElementById('cardopen'),sel=document.getElementById('cardcol'),mc=null;
function bindCard(c){var tg=c.querySelector('.ops-t');if(!tg||!ops)return;
tg.addEventListener('click',function(e){e.preventDefault();mc=c;var a=c.querySelector('a.open');if(opsOpen&&a)opsOpen.href=a.href;if(sel)sel.value=c.dataset.col;togglePop(tg,ops);});}
if(sel)sel.addEventListener('change',function(){var c=mc;if(!c)return;var to=sel.value,prev=c.dataset.col;
if(to==='__new__'){to=(prompt('New collection name:')||'').trim();if(!to){sel.value=prev;return;}addColOption(to);sel.value=to;}
busy(c,J('/__library/assign',{design:c.dataset.key,collection:to})).then(function(j){if(j){c.dataset.col=j.collection;}counts();apply();});closePop();});
if(ops)ops.addEventListener('click',function(e){var btn=e.target.closest('button[data-op]');if(!btn||!mc)return;var c=mc;closePop();var op=btn.dataset.op,nm=c.querySelector('.nm'),cur=nm?nm.textContent:'',pj=c.querySelector('.proj');
if(op==='rename'){var name=(prompt('Rename design:',cur)||'').trim();if(name&&name!==cur)busy(c,J('/__library/manage',{action:'rename',design:c.dataset.key,name:name})).then(function(j){if(!j)return;nm.textContent=name;c.dataset.name=(name+' '+c.dataset.type+' '+(pj?pj.textContent:'')).toLowerCase();c.dataset.nm=name.toLowerCase();});}
else if(op==='move'){var project=(prompt('Move to which folder?',fdir||'')||'').trim();if(project)busy(c,J('/__library/manage',{action:'move',design:c.dataset.key,project:project})).then(function(j){if(!j||!j.design_path)return;c.dataset.key=String(j.design_path).split('/').slice(-3).join('/');c.dataset.proj=project.toLowerCase();if(pj)pj.textContent=project;apply();});}
else if(op==='delete'){if(confirm('Delete "'+cur+'"? It moves to .trash (recoverable).'))busy(c,J('/__library/manage',{action:'delete',design:c.dataset.key})).then(function(j){if(j)dropCard(c);});}});
function dropCard(el){el.remove();var i=cards.indexOf(el);if(i>=0)cards.splice(i,1);counts();apply();}
cards.forEach(bindCard);
// ── folders ──
var fmenu=document.getElementById('foldermenu'),fpop=document.getElementById('folderpop'),newf=document.getElementById('newfolder'),renf=document.getElementById('renfolder'),delf=document.getElementById('delfolder');
function syncFolderBtns(){if(renf)renf.hidden=!fdir;if(delf)delf.hidden=!fdir;}
if(fmenu&&fpop)fmenu.addEventListener('click',function(){togglePop(fmenu,fpop);});
if(folderf)folderf.addEventListener('change',function(){fdir=folderf.value;syncFolderBtns();apply();});
function folderOp(p){return J('/__library/folder',p).catch(function(e){alert('Could not '+p.action+' folder: '+(e.message||'error'));return null;});}
function optFor(name){return [].filter.call(folderf.options,function(o){return o.value===name;})[0];}
if(newf)newf.addEventListener('click',function(){closePop();var name=(prompt('New folder name:')||'').trim();if(!name)return;folderOp({action:'create',name:name}).then(function(j){if(!j||!j.project)return;if(!optFor(j.project)){var o=document.createElement('option');o.value=j.project;o.textContent=j.project+' (0)';folderf.appendChild(o);}folderf.value=fdir=j.project;syncFolderBtns();apply();});});
if(renf)renf.addEventListener('click',function(){closePop();if(!fdir)return;var old=fdir,name=(prompt('Rename folder "'+old+'" to:',old)||'').trim();if(!name||name===old)return;folderOp({action:'rename',name:old,new_name:name}).then(function(j){if(!j||!j.project)return;var o=optFor(old);if(o){var cm=(o.textContent.match(/\\(\\d+\\)\\s*$/)||[''])[0];o.value=j.project;o.textContent=j.project+(cm?' '+cm:'');}
cards.forEach(function(c){if(c.dataset.proj===old.toLowerCase()){c.dataset.proj=j.project.toLowerCase();var p=c.querySelector('.proj');if(p)p.textContent=j.project;}});folderf.value=fdir=j.project;syncFolderBtns();apply();});});
if(delf)delf.addEventListener('click',function(){closePop();if(!fdir)return;var old=fdir;if(!confirm('Delete folder "'+old+'"? It moves to .trash (recoverable).'))return;folderOp({action:'delete',name:old}).then(function(j){if(!j)return;var o=optFor(old);if(o)o.remove();folderf.value=fdir='';syncFolderBtns();apply();});});
syncFolderBtns();
// ── live updates over SSE (no reload, no blink) ──
function cardByKey(k){for(var i=0;i<cards.length;i++)if(cards[i].dataset.key===k)return cards[i];return null;}
function onAdd(m){if(!m||!m.key||cardByKey(m.key))return;grid.insertAdjacentHTML('afterbegin',m.html);var el=grid.firstElementChild;if(!el)return;el.classList.add('justadded');cards.push(el);bindCard(el);counts();sortNow();apply();}
function onUpdate(m){if(!m||!m.key)return;var el=cardByKey(m.key);if(!el)return;var img=el.querySelector('.thumb img');if(img){var base=img.getAttribute('src').split('&t=')[0].split('&r=')[0];img.removeAttribute('data-retry');img.setAttribute('src',base+'&t='+(m.t||''));el.classList.remove('noimg');}}
function onRemove(m){if(!m||!m.key)return;var el=cardByKey(m.key);if(el)dropCard(el);}
function reconcile(){fetch('/__library/stat',{headers:{Accept:'application/json'}}).then(function(r){return r.ok?r.json():null;}).then(function(s){if(!s||s.count===cards.length)return;
return fetch(location.pathname+'?partial=grid',{headers:{Accept:'text/html'}}).then(function(g){return g.ok?g.text():null;}).then(function(h){if(h==null)return;grid.innerHTML=h;cards.length=0;[].forEach.call(grid.querySelectorAll('.card'),function(el){cards.push(el);bindCard(el);});counts();setSort(sortKey);});}).catch(function(){});}
var dot=document.getElementById('livedot');
if(window.__libLive&&window.EventSource){var opened=false,es=new EventSource('/__library/events');
es.onopen=function(){if(dot)dot.classList.add('on');if(opened)reconcile();else{opened=true;setTimeout(reconcile,800);}};
es.onerror=function(){if(dot)dot.classList.remove('on');};
['add','update','remove'].forEach(function(ev){es.addEventListener(ev,function(e){try{({add:onAdd,update:onUpdate,remove:onRemove})[ev](JSON.parse(e.data));}catch(x){}});});}
setSort(sortKey);setView(view);counts();apply();`;
