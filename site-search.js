// Public, local-only search. Fixed informational destinations; no storage, analytics, requests or medical recommendations.
(() => {
 'use strict';
 const root=document.querySelector('.oa-site-search');
 if(!root)return;
 const input=root.querySelector('input[type="search"]'), panel=root.querySelector('.oa-search-results'), status=root.querySelector('.oa-search-status'), list=root.querySelector('.oa-search-links');
 if(!input||!panel||!status||!list)return;
 const services=[
  ['Botox, Dysport & Xeomin','/botox.html','wrinkle relaxers neuromodulators injectables forehead frown lines crow feet'],
  ['Dermal fillers','/fillers.html','filler facial volume lips restylane contours'],
  ['Microneedling & RF microneedling','/microneedling.html','traditional pen radiofrequency skin texture collagen'],
  ['Laser hair removal','/laser-hair-removal.html','laser hair reduction diode areslite'],
  ['PRP treatments','/prp.html','platelet rich plasma hair restoration'],
  ['Skin tightening & rejuvenation','/skin-tightening.html','radiofrequency rf skin quality non ablative laser education'],
  ['Aesthetic pricing','/aesthetic-pricing.html','cost price prices aesthetics consultation'],
  ['Medical aesthetics','/aesthetics.html','all cosmetic aesthetic treatments'],
  ['IV therapy','/iv-therapy.html','infusion hydration intravenous vitamins drip'],
  ['IV menu & pricing','/pricing.html','nad+ nad glutathione hydration myers plenishiv vitamin c zinc energy recovery athlete glow drip luxe plaquex infusion cost prices'],
  ['IV memberships','/memberships.html','plans membership wellness performance elite monthly'],
  ['Wellness overview','/wellness.html','complementary care nutrition lifestyle flourish longer pacific urgent care'],
  ['Medical weight management','/weight-loss.html','weight loss weightloss medical consultation medication assisted pacific'],
  ['NEOCUTIS skincare shop','/shop.html','store products skin care bio serum firm bio cream riche lumiere neo firm hyalis neo cleanse exfoliating gentle bio gel neo restore masks aftercare'],
  ['Contact & location','/contact.html','hours address phone directions parking visit clinic'],
  ['Request a service','/appointment-request.html','appointment scheduling consultation book contact callback request'],
  ['About Orange Aesthetics','/about.html','about clinic medical aesthetics']
 ];
 const normalize=value=>value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const rows=services.map(([title,url,keywords])=>({title,url,label:normalize(title),haystack:normalize(title+' '+keywords)}));
 let matches=[];
 function close(){panel.hidden=true;list.replaceChildren();status.textContent='';matches=[];}
 function render(){
  const query=normalize(input.value),tokens=query.split(' ').filter(Boolean);
  if(!tokens.length){close();return;}
  matches=rows.filter(row=>tokens.every(token=>row.haystack.includes(token))).sort((a,b)=>Number(b.label.includes(query))-Number(a.label.includes(query))).slice(0,8);
  list.replaceChildren();
  for(const row of matches){const li=document.createElement('li'),a=document.createElement('a');a.href=row.url;a.textContent=row.title;li.append(a);list.append(li);}
  status.textContent=matches.length?(matches.length===1?'1 matching page':matches.length+' matching pages'):'No matching services. Try Botox, IV therapy or skincare.';
  panel.hidden=false;
 }
 input.addEventListener('input',render);
 input.addEventListener('focus',()=>{if(input.value.trim())render();});
 root.addEventListener('keydown',event=>{
  if(event.key==='Escape'){event.preventDefault();input.focus();close();}
  if(event.target===input&&event.key==='Enter'&&matches.length&&!panel.hidden){event.preventDefault();list.querySelector('a')?.focus();}
 });
 document.addEventListener('pointerdown',event=>{if(!root.contains(event.target))close();});
 document.addEventListener('focusin',event=>{if(!root.contains(event.target))close();});
 root.hidden=false;
})();
