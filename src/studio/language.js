(() => {
  const key='xilanPlanets.language.v1';
  const terms=new Map(Object.entries(window.planetEnglish));
  for(const country of window.WORLD_DATA?.countries || [])if(country.cn)terms.set(country.cn,country.n);
  const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const phrases=new RegExp([...terms.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|'),'g');
  const cache=new Map(), attributes=['title','aria-label','aria-valuetext','placeholder','alt','label'];
  const excluded='script,style,template,textarea,[contenteditable=true],[translate=no],.lp-text,.mp-name,.orbitGallery-caption,#savedLooks option:not(:first-child)';
  const originals=new WeakMap();
  let english=false;
  function translate(source){
    if(!english || !/[\u3400-\u9fff]/.test(source))return source;
    if(terms.has(source))return terms.get(source);
    if(cache.has(source))return cache.get(source);
    const artwork=/^查看(.+)的作品$/.exec(source);
    if(artwork)return 'View artwork by '+artwork[1];
    const namedLook=/^已载入「(.+)」$/.exec(source);
    if(namedLook)return 'Loaded “'+namedLook[1]+'”';
    let result=source.replace(/^可见 (\d+) 国$/,'$1 visible countries').replace(/^选择水晶（(\d+) 颗）$/,'Choose a crystal ($1)')
      .replace(/^每小节采用 (\d+) 个节奏位置$/,'$1 rhythmic slots per bar').replace(/(\d+)\s*颗/g,'$1 crystals')
      .replace(/(\d+)\s*国(?=\s|$|，)/g,'$1 countries').replace(/(\d+)\s*次(?=$|[。·])/g,'$1 marks')
      .replace(phrases,word=>terms.get(word)).replaceAll('（',' (').replaceAll('）',')').replaceAll('，',', ').replaceAll('。','. ');
    if(cache.size>1600)cache.clear();
    cache.set(source,result);return result;
  }
  function update(node,attr){
    const value=attr ? node.getAttribute(attr) : node.data;
    if(!value)return;
    let state=originals.get(node);
    const last=state?.get(attr);
    const source=last?.output===value?last.source:value;
    const output=translate(source);
    if(value===output)return;
    if(!state){state=new Map();originals.set(node,state);}
    state.set(attr,{source,output});
    if(attr)node.setAttribute(attr,output);else node.data=output;
  }
  function visit(node){
    const el=node.nodeType===1?node:node.parentElement;
    if(!el || el.closest(excluded))return;
    if(node.nodeType===3){
      update(node,'');return;
    }
    if(node.nodeType!==1)return;
    for(const a of attributes)update(el,a);
    for(const child of el.childNodes)visit(child);
  }
  const observer=new MutationObserver(changes=>{
    for(const m of changes){
      if(m.type==='childList'){for(const n of m.addedNodes)visit(n);}
      else if(m.type==='attributes'){if(!m.target.closest(excluded))update(m.target,m.attributeName);}
      else visit(m.target);
    }
  });
  function apply(lang){
    english=lang==='en';document.documentElement.lang=english?'en':'zh-CN';
    observer.disconnect();
    visit(document.body);visit(document.querySelector('title'));window.GP?.render();
    const select=document.getElementById('planetLanguage');if(select)select.value=english?'en':'zh-CN';
    if(english)observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attributes});
    document.dispatchEvent(new Event('planet-language-change'));
  }
  function choose(lang){
    try{localStorage.setItem(key,lang);}catch{}
    top.dispatchEvent(new CustomEvent('planet-language',{detail:lang}));
  }
  function mount(){
    const panel=document.getElementById('materialPanel');
    const header=location.hash==='#music'?document.querySelector('main header'):null;
    if(!panel && !header)return;
    const label=document.createElement('label');label.className='planet-language';
    label.innerHTML='<span>语言 / Language</span><select id="planetLanguage" aria-label="语言 / Language" translate="no"><option value="zh-CN">简体中文</option><option value="en" lang="en">English</option></select>';
    label.querySelector('select').onchange=e=>choose(e.target.value);
    if(header)header.append(label);else panel.querySelector('header').after(label);
    let initial;try{initial=localStorage.getItem(key);}catch{}
    apply(initial);
  }
  window.planetLanguage={text:translate};
  const receive=e=>apply(e.detail);
  top.addEventListener('planet-language',receive);
  window.addEventListener('pagehide',()=>top.removeEventListener('planet-language',receive),{once:true});
  window.addEventListener('storage',e=>{if(e.key===key)apply(e.newValue);});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
