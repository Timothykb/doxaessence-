(()=>{
try{history.scrollRestoration='manual'}catch(e){}
if(!location.hash){window.scrollTo(0,0);addEventListener('load',()=>window.scrollTo(0,0));addEventListener('pageshow',()=>window.scrollTo(0,0));}
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;

/* bezorgdatum: 2 werkdagen na vandaag (bestellen voor 22:00) */
(()=>{const d=new Date();if(d.getHours()>=22)d.setDate(d.getDate()+1);let n=0;while(n<2){d.setDate(d.getDate()+1);if(d.getDay()%6!==0)n++;}
  const day=d.toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long'});
  $$('[data-eta]').forEach(e=>e.textContent=(window.DOXA&&DOXA.eta)||`Order today, get it on ${day}.`);})();

function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove('on'),2400);}

/* mobiel menu */
const mnav=$('#mnav'),menuBtn=$('#menuBtn');
menuBtn.addEventListener('click',()=>{const o=mnav.classList.toggle('on');menuBtn.setAttribute('aria-expanded',o);menuBtn.setAttribute('aria-label',o?'Close menu':'Open menu');});


/* zoeken + alle geurnoten */
const dialogs=$$('dialog.modal');
function openDialog(d){dialogs.forEach(x=>x.open&&x.close());d.showModal();}
dialogs.forEach(d=>{d.querySelector('.close').addEventListener('click',()=>d.close());d.addEventListener('click',e=>{if(e.target===d)d.close();});});
const search=$('#search'),results=$('#search-results');
const X0=window.DOXA||{u:{}};const entries=[
  {title:'The Genesis',desc:'The beginning of everything.',href:X0.u.genesis,kw:'genesis chapter beginning perfume scent shop buy bottle eau de parfum gift'},
  {title:'The Scent',desc:'Light. Earth. Life.',href:X0.u.scent,kw:'scent notes light earth life bergamot pink pepper cardamom iris incense cashmere sandalwood amber vanilla iso e super'},
  {title:'Our Story',desc:'The story behind Doxa Essence.',href:X0.u.story,kw:'about doxa essence story greek glory god bible faith meaning'},
  {title:'Community',desc:'One scent. Many stories.',href:X0.u.community,kw:'community stories review testimony share'},
  {title:'Contact',desc:'We’d love to hear from you.',href:X0.u.contact,kw:'contact email question order press info'}];
function renderSearch(){const q=search.value.toLowerCase().trim();const r=entries.filter(e=>`${e.title} ${e.kw}`.toLowerCase().includes(q));
  results.replaceChildren();if(!r.length){const p=document.createElement('a');p.className='search-result';p.href=X0.u.search+'?q='+encodeURIComponent(search.value);p.innerHTML='<strong>Search the shop</strong><span>See all results ↗︎</span>';results.append(p);return;}
  r.forEach(e=>{const a=document.createElement('a');a.className='search-result';a.href=e.href;const s=document.createElement('strong');s.textContent=e.title;const d=document.createElement('span');d.textContent=e.desc+' ↗︎';a.append(s,d);results.append(a);});}
$('.search-open').addEventListener('click',()=>{openDialog($('#search-dialog'));renderSearch();search.focus();});
search.addEventListener('input',renderSearch);
const allNotes=$('#allNotes');if(allNotes)allNotes.addEventListener('click',()=>openDialog($('#notes-dialog')));

/* bag: the real Shopify cart (AJAX API) */
const X=window.DOXA||{};
const money=c=>{try{return new Intl.NumberFormat(X.locale||'en',{style:'currency',currency:X.currency||'EUR'}).format(c/100);}catch(e){return '€ '+(c/100).toFixed(2).replace('.',',');}};
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let cart=null;
const api=(url,body)=>fetch(url,body?{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(body)}:{headers:{'Accept':'application/json'}}).then(r=>r.ok?r.json():r.json().then(j=>Promise.reject(j)));
const loadCart=()=>api('/cart.js').then(c=>{cart=c;render();return c;});
function render(){if(!cart)return;
  $('#bagCount').textContent=cart.item_count;
  const hasSample=X.sample&&cart.items.some(i=>i.variant_id===X.sample.id);
  $('#items').innerHTML=cart.items.length?cart.items.map((it,i)=>`<div class="item"><div class="th${X.sample&&it.variant_id===X.sample.id?' small':''}"><img src="${esc(it.image||X.bottle)}" alt=""></div><div><b>${esc(it.product_title)}</b><small>${esc(it.variant_title||'')}</small>${Object.entries(it.properties||{}).filter(p=>p[1]&&p[0][0]!=='_').map(p=>`<small class="props">${esc(p[0])}: “${esc(p[1])}”</small>`).join('')}<span class="q"><button data-line="${i+1}" data-qty="${it.quantity-1}" aria-label="Less">−</button><output>${it.quantity}</output><button data-line="${i+1}" data-qty="${it.quantity+1}" aria-label="More">+</button></span></div><span class="lp">${money(it.final_line_price)}</span></div>`).join('')
      +(X.sample&&!hasSample?`<div class="upsell"><div><b>Add a 2 ml sample</b><span>Take The Genesis with you · ${money(X.sample.price)}</span></div><button data-add="sample">ADD</button></div>`:'')
    :`<div class="empty"><em>Your bag is empty.</em>Every story starts somewhere.<br><br><a class="text-link" href="${X.u.genesis}">SHOP THE GENESIS ↗︎</a></div>`;
  $('#tot').textContent=money(cart.total_price);$('#checkout').style.opacity=cart.item_count?1:.4;$('#checkout').setAttribute('aria-disabled',!cart.item_count);$('.d-foot .eta').hidden=!cart.item_count;}
const drawer=$('#drawer'),scrim=$('#scrim');
const openBag=()=>{drawer.classList.add('on');scrim.classList.add('on');drawer.setAttribute('aria-hidden','false');setTimeout(()=>$('#dClose').focus(),60);};
const closeBag=()=>{drawer.classList.remove('on');scrim.classList.remove('on');drawer.setAttribute('aria-hidden','true');};
function addItems(items,label){return api('/cart/add.js',{items}).then(()=>loadCart()).then(()=>{const b=$('#bagCount');b.classList.add('bump');setTimeout(()=>b.classList.remove('bump'),300);toast(`${label} added to your bag`);openBag();})
  .catch(err=>toast((err&&err.description)||'This could not be added. Please try again.'));}
const variantFor=k=>k==='sample'?X.sample:k==='full'||!k?X.full:{id:+k,title:''};
document.addEventListener('click',e=>{
  const a=e.target.closest('[data-add]');if(a){e.preventDefault();const v=variantFor(a.dataset.add);if(!v){toast('Set the Genesis product in the theme settings first.');return;}addItems([{id:v.id,quantity:1,properties:X.preorder?{'Pre-order':X.preorder}:{}}],a.dataset.add==='sample'?'The sample':'The Genesis');return;}
  const q=e.target.closest('[data-line]');if(q){api('/cart/change.js',{line:+q.dataset.line,quantity:Math.max(0,+q.dataset.qty)}).then(c=>{cart=c;render();});}
});
$('#bagBtn').addEventListener('click',e=>{e.preventDefault();openBag();});$('#dClose').addEventListener('click',closeBag);scrim.addEventListener('click',closeBag);
$('#checkout').addEventListener('click',e=>{if(!cart||!cart.item_count)e.preventDefault();});
loadCart();

/* The Genesis: size + gift card + buy bar */
const addSel=$('#addSelected');
if(addSel){let opt=$('.opt[aria-checked="true"]');
  const sync=()=>{$$('.opt').forEach(o=>o.setAttribute('aria-checked',o===opt));const sp=$('#selPrice');if(sp&&opt)sp.textContent=money(+opt.dataset.priceCents);};
  $$('.opt').forEach(o=>o.addEventListener('click',()=>{if(o.disabled)return;opt=o;sync();}));
  const gOn=$('#giftOn'),gBox=$('#giftBox'),gMsg=$('#giftMsg');
  gOn.addEventListener('change',()=>{gBox.hidden=!gOn.checked;if(gOn.checked)gMsg.focus();});
  gMsg.addEventListener('input',()=>{$('#giftCount').textContent=`${gMsg.value.length} / 200`;});
  addSel.addEventListener('click',()=>{if(!opt)return;const items=[];const msg=gMsg.value.trim()||'(card without a message)';
    if(gOn.checked&&X.wrap){items.push({id:+opt.dataset.opt,quantity:1,properties:X.preorder?{'Pre-order':X.preorder}:{}});items.push({id:X.wrap.id,quantity:1,properties:{'Card message':msg}});}
    else items.push({id:+opt.dataset.opt,quantity:1,properties:Object.assign(X.preorder?{'Pre-order':X.preorder}:{},gOn.checked?{'Gift card message':msg}:{})});
    addItems(items,'The Genesis');});
  sync();}
const bb=$('#buybar');
if(bb){let past=false,buyOn=false;
  const sync=()=>{const on=past&&!buyOn;bb.classList.toggle('show',on);bb.setAttribute('aria-hidden',!on);};
  const box=$('.buy-box');
  new IntersectionObserver(e=>{buyOn=e[0].isIntersecting;past=e[0].boundingClientRect.top<0||past&&!e[0].isIntersecting&&e[0].boundingClientRect.top<0;sync();},{threshold:.1}).observe(box);
  addEventListener('scroll',()=>{const r=box.getBoundingClientRect();past=r.bottom<0;sync();},{passive:true});}

/* HOME: galerijnis */
const hero=$('#beginning');
let closeDetail=()=>{};
if(hero&&window.gsap){
  let tx=0,ty=0,cx=0,cy=0;const root=document.documentElement;
  addEventListener('pointermove',e=>{tx=(e.clientX/innerWidth-.5)*2;ty=(e.clientY/innerHeight-.5)*2;});
  if(!reduce)gsap.ticker.add(()=>{cx+=(tx-cx)*.06;cy+=(ty-cy)*.06;root.style.setProperty('--mx',cx.toFixed(4));root.style.setProperty('--my',cy.toFixed(4));});
  if(!reduce){
    gsap.from('#slot',{opacity:0,y:20,duration:1.6,ease:'expo.out',delay:.2});
    gsap.from('.product',{opacity:0,y:12,duration:1.6,ease:'expo.out',delay:.7});
    gsap.from(['#heroCopy > *','#heroBottom'],{opacity:0,y:16,duration:1.1,stagger:.08,ease:'power3.out',delay:.3});
    setTimeout(()=>$('#slot').classList.add('lit'),900);setTimeout(()=>$('#slot').classList.remove('lit'),2600);
  }
  const wall=$('#wall');let open=false,busy=false;
  const target=()=>{const m=innerWidth<=900,H=hero.clientHeight,W=hero.clientWidth;return m?{h:H*.4,cx:W/2,cy:H*.27}:{h:H*.8,cx:W*.68,cy:H*.5};};
  function openDetail(){
    if(open||busy)return;open=busy=true;
    const hr=hero.getBoundingClientRect();
    if(hr.top<-40)window.scrollTo({top:scrollY+hr.top-110,behavior:reduce?'auto':'smooth'});
    const r=$('#niche').getBoundingClientRect(),t=target(),s=t.h/r.height;
    const x=t.cx-(r.left-hr.left+r.width/2)*s,y=t.cy-(r.top-hr.top+r.height/2)*s,d=reduce?.01:1;
    hero.classList.add('open');
    gsap.timeline({onComplete:()=>busy=false})
      .to(['#heroCopy','#heroBottom'],{opacity:0,y:10,duration:.5*d},0)
      .to(wall,{x,y,scale:s,duration:1.6*d,ease:'expo.inOut'},.05)
      .set(['#heroCopy','#heroBottom'],{visibility:'hidden'},.6*d)
      .set(['#detail','#back','#layersTag'],{visibility:'visible'},.9*d)
      .fromTo('#detail .split>span',{yPercent:110},{yPercent:0,duration:1.2*d,ease:'expo.out'},1.05*d)
      .fromTo('#detail .d-in',{opacity:0,y:18},{opacity:1,y:0,duration:1*d,stagger:.07*d,ease:'power3.out'},1.1*d)
      .fromTo(['#back','#layersTag'],{opacity:0},{opacity:1,duration:.8*d},1.4*d);
  }
  closeDetail=function(){
    if(!open||busy)return;busy=true;const d=reduce?.01:1;
    gsap.timeline({onComplete:()=>{open=busy=false;hero.classList.remove('open');}})
      .to(['#detail .d-in','#back','#layersTag'],{opacity:0,y:8,duration:.4*d,stagger:.02*d},0)
      .to('#detail .split>span',{yPercent:-110,duration:.6*d,ease:'expo.in'},0)
      .set(['#detail','#back','#layersTag'],{visibility:'hidden'},.6*d)
      .to(wall,{x:0,y:0,scale:1,duration:1.4*d,ease:'expo.inOut'},.3*d)
      .set(['#heroCopy','#heroBottom'],{visibility:'visible'},1*d)
      .to(['#heroCopy','#heroBottom'],{opacity:1,y:0,duration:.8*d},1.1*d);
  };
  $('#slot').addEventListener('click',openDetail);
  $('#slot').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDetail();}});
  $$('[data-open]').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();openDetail();}));
  $('#back').addEventListener('click',()=>closeDetail());
  addEventListener('resize',()=>{if(open&&!busy){gsap.set(wall,{x:0,y:0,scale:1});open=false;openDetail();gsap.globalTimeline.getChildren().forEach(c=>c.progress(1));}});
}

/* DE GEUR: tabs */
const tabs=$$('[data-note]');
if(tabs.length){
  const layers={
    light:{n:'01',stage:'TOP NOTES · LIGHT',verse:'“And God said, Let there be light: and there was light.”',ref:'GENESIS 1:3',notes:['Bergamot','Pink pepper'],copy:'Bright and fresh, like the first morning.',glow:'rgba(255,205,130,.38)'},
    earth:{n:'02',stage:'HEART NOTES · EARTH',verse:'“And God called the dry land Earth … and God saw that it was good.”',ref:'GENESIS 1:10',notes:['Green cardamom','Cashmere woods','Iris','Incense'],copy:'Soft and grounded, like earth after rain.',glow:'rgba(255,205,130,.38)'},
    life:{n:'03',stage:'BASE NOTES · LIFE',verse:'“And the LORD God … breathed into his nostrils the breath of life.”',ref:'GENESIS 2:7',notes:['Sandalwood','Amber','Iso E Super','Vanilla'],copy:'Warm and lasting, it stays close to your skin.',glow:'rgba(255,205,130,.38)'}};
  const select=(tab,focus)=>{const L=layers[tab.dataset.note];
    tabs.forEach(b=>{const s=b===tab;b.setAttribute('aria-selected',s);b.tabIndex=s?0:-1;});
    $('#scent-panel').setAttribute('aria-labelledby',tab.id);
    $('#nNum').textContent=L.n;$('#nStage').textContent=L.stage;$('#nTitle').textContent=L.verse;$('#nRef').textContent=L.ref;$('#note-copy').textContent=L.copy;
    $('#chips').replaceChildren(...L.notes.map((t,i)=>{const s=document.createElement('span');s.textContent=t;s.style.setProperty('--i',i);return s;}));
    ['#nTitle','#nRef','#note-copy','#nStage'].forEach(q=>{const e=$(q);e.classList.remove('fade');void e.offsetWidth;e.classList.add('fade');});
    $('#stage').style.setProperty('--glow',L.glow);if(focus)tab.focus();};
  let paused=true,visible=false;const mb=$('#motion');
  const sync=()=>{mb.setAttribute('aria-pressed',paused);mb.textContent=paused?'Play':'Pause';$('#stage').classList.toggle('motion-paused',paused||!visible);};
  const pause=()=>{paused=true;sync();};
  tabs.forEach((t,i)=>{t.addEventListener('click',()=>{pause();select(t);});
    t.addEventListener('keydown',e=>{let n;if(['ArrowRight','ArrowDown'].includes(e.key))n=(i+1)%3;if(['ArrowLeft','ArrowUp'].includes(e.key))n=(i+2)%3;if(e.key==='Home')n=0;if(e.key==='End')n=2;if(n!==undefined){e.preventDefault();pause();select(tabs[n],true);}});});
  mb.addEventListener('click',()=>{paused=!paused;sync();});
  new IntersectionObserver(e=>{visible=e[0].isIntersecting;sync();},{threshold:.3}).observe($('#stage'));
  setInterval(()=>{if(paused||!visible||document.hidden)return;const c=tabs.findIndex(t=>t.getAttribute('aria-selected')==='true');select(tabs[(c+1)%3]);},6500);
  select(tabs[0]);sync();
}

/* COMMUNITY — approved stories come from Shopify (metaobject "community_story"); new ones arrive in your inbox */
const form=$('#story-form');
if(form){
  const left=$('#stories-left'),right=$('#stories-right'),body=$('#story-body');
  const prompts=[['A scent. A memory.','What memory comes back when you wear The Genesis?'],['Your first impression.','From the first spray to the scent on your skin. How does The Genesis feel to you?'],['What moves you?','A moment of hope, faith or change. Share the story you want to tell.'],['A story that stays.','Sometimes it starts with one question: what are you wearing? What is your answer?']];
  let filter='all',stories=[];
  try{stories=JSON.parse($('#stories-data').textContent||'[]').filter(s=>s&&s.body&&s.name);}catch(e){}
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  function promptCard(t,d){const c=el('article',undefined,'story-card-community prompt-card');c.append(el('span','WRITING IDEA','story-category'),el('h3',t),el('p',d));const a=el('a','SHARE YOUR STORY ↗︎');a.href='#share';c.append(a);return c;}
  function storyCard(s){const c=el('article',undefined,'story-card-community');
    c.append(el('span',s.kind==='review'?'REVIEW / THE GENESIS':'TESTIMONY / OUR STORIES','story-category'));
    if(s.kind==='review'&&s.rating){const st=el('p','★︎'.repeat(s.rating)+'☆︎'.repeat(5-s.rating),'story-stars');st.setAttribute('aria-label',s.rating+' out of 5 stars');c.append(st);}
    c.append(el('blockquote',s.body));
    const au=el('div',undefined,'story-author');const av=el('span',[...s.name][0].toUpperCase(),'story-avatar');av.setAttribute('aria-hidden','true');au.append(av,el('span',s.name));
    c.append(au);return c;}
  function renderStories(){
    left.replaceChildren();right.replaceChildren();
    const list=stories.filter(s=>filter==='all'||s.kind===filter);
    const n=stories.length;$('#community-count').textContent=n+(n===1?' story':' stories');
    if(!list.length){prompts.forEach(([t,d],i)=>(i%2?right:left).append(promptCard(t,d)));
      $('#feed-status').textContent=n?'No stories of this kind yet.':'Approved stories will show here soon. Will you be the first?';return;}
    list.forEach((s,i)=>(i%2?right:left).append(storyCard(s)));
    $('#feed-status').textContent='Stories from our community, read and approved by us.';}
  $$('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;$$('[data-filter]').forEach(n=>n.setAttribute('aria-pressed',n===b));renderStories();}));
  const kinds=form.querySelectorAll('[name="contact[kind]"]');
  const syncKind=()=>{const review=[...kinds].some(i=>i.checked&&i.value==='review');$('#rating-field').hidden=!review;
    form.querySelectorAll('[name="contact[rating]"]').forEach(i=>{i.required=review;i.disabled=!review;});
    body.placeholder=review?'How does The Genesis feel to you? Tell us about the scent…':'There is a story I want to share…';};
  kinds.forEach(i=>i.addEventListener('change',syncKind));
  body.addEventListener('input',()=>{$('#character-count').textContent=`${body.value.length} / 1,500`;});
  syncKind();renderStories();
  if($('#form-status').textContent.trim())$('#share').scrollIntoView({block:'center'});
}

/* ONS VERHAAL: woorden lichten op tijdens het scrollen */
const hlRoot=$('[data-highlight]');
if(hlRoot){
  const split=n=>[...n.childNodes].forEach(c=>{if(c.nodeType===3){const f=document.createDocumentFragment();c.textContent.split(/(\s+)/).forEach(t=>{if(!t)return;if(/^\s+$/.test(t)){f.append(t);return;}const s=document.createElement('span');s.className='w';s.textContent=t;f.append(s);});c.replaceWith(f);}else if(c.nodeType===1)split(c);});
  split(hlRoot);
  const words=[...hlRoot.querySelectorAll('.w')];
  if(reduce)words.forEach(w=>w.classList.add('lit'));
  else{let ticking=false;
    const update=()=>{ticking=false;const line=innerHeight*.62;for(const w of words){const r=w.getBoundingClientRect();w.classList.toggle('lit',r.top+r.height/2<line);}};
    addEventListener('scroll',()=>{if(!ticking){ticking=true;requestAnimationFrame(update);}},{passive:true});
    addEventListener('resize',update);update();}
}

/* community: the story cards drift with the mouse */
const board=$('.story-board');
if(board&&!reduce&&matchMedia('(pointer:fine)').matches){
  let tx=0,ty=0,cx=0,cy=0;
  addEventListener('pointermove',e=>{tx=(e.clientX/innerWidth-.5)*2;ty=(e.clientY/innerHeight-.5)*2;});
  const tick=()=>{cx+=(tx-cx)*.07;cy+=(ty-cy)*.07;
    $$('.story-column').forEach((col,ci)=>{const dir=ci===0?1:-1;
      [...col.children].forEach((card,i)=>{const depth=10+((i*7+ci*5)%3)*8;card.style.translate=`${(cx*depth*dir).toFixed(1)}px ${(cy*depth).toFixed(1)}px`;});});
    requestAnimationFrame(tick);};
  tick();
}

addEventListener('keydown',e=>{if(e.key==='Escape'){closeBag();closeDetail();mnav.classList.remove('on');}});
})();


/* Terms & Conditions: customer must tick the box before checkout */
(function(){var p=null;
document.addEventListener('change',function(e){var c=e.target.closest('.terms-ok input');if(!c)return;var box=c.closest('.d-foot,.cart-page');var er=box&&box.querySelector('.terms-err');if(er&&c.checked)er.hidden=true;
p=fetch('/cart/update.js',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({attributes:{'Terms accepted':c.checked?new Date().toISOString():''}})}).catch(function(){});});
document.addEventListener('click',function(e){var b=e.target.closest('#checkout,button[name="checkout"]');if(!b)return;var box=b.closest('.d-foot,.cart-page');var c=box&&box.querySelector('.terms-ok input');if(!c)return;
if(!c.checked){e.preventDefault();e.stopImmediatePropagation();var er=box.querySelector('.terms-err');if(er)er.hidden=false;c.focus();return;}
if(p){e.preventDefault();e.stopImmediatePropagation();var q=p;p=null;q.then(function(){b.click();});}},true);
window.addEventListener('pageshow',function(){document.querySelectorAll('.terms-ok input').forEach(function(c){c.checked=false;});});})();
