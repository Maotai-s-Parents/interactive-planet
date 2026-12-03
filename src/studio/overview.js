// The overview mounts the same front application and published profile as each
// shortcut. srcdoc inherits the local HTML file's origin, including offline.
(() => {
  const template = document.getElementById('planetApplication');
  const application = template.innerHTML;
  template.remove();
  const query = new URLSearchParams(location.search);
  const initial = query.get('view') || 'particles';
  if (location.hash || [...query.keys()].some(key => key !== 'view')) {
    // Keep parser ordering: classic scripts initialise their controls in order.
    document.write(application);
    return;
  }
  document.title = '可交互星球';
  const head = document.head.innerHTML;
  const names = {particles:'粒子星球', flat:'纯色星球', crystal:'水晶星球'};
  const frames = new Map();
  let locale='zh-CN';
  function localizeShell(value){
    locale=value==='en'?'en':'zh-CN';document.documentElement.lang=locale;
    document.title=locale==='en'?'Interactive Planet':'可交互星球';
    for(const [style,frame] of frames)frame.title=frameTitle(style);
  }
  function frameTitle(style){return locale==='en'?({flat:'Flat globe',crystal:'Crystal globe',particles:'Particle globe'})[style]:names[style]+'前台';}
  try{localizeShell(localStorage.getItem('xilanPlanets.language.v1'));}catch{}
  window.addEventListener('planet-language',e=>localizeShell(e.detail));
  window.addEventListener('storage',e=>{if(e.key==='xilanPlanets.language.v1')localizeShell(e.newValue);});
  let active, shown, camera, drawing, fade;
  let selection=0;
  function present(frame, ticket) {
    if(ticket!==selection || active!==frame || shown===frame)return;
    const old=shown;
    shown=frame;
    frame.style.opacity='1';frame.style.zIndex='1';frame.inert=false;
    if(!old)return;
    old.style.zIndex='0';old.inert=true;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches){old.hidden=true;return;}
    fade=frame.animate([{opacity:0},{opacity:1}],{duration:380,easing:'ease-out'});
    fade.onfinish=()=>{if(ticket===selection){old.hidden=true;fade=null;}};
  }
  function scene(frame) {
    const view = frame?.contentWindow;
    if (!view) return null;
    if (frame.dataset.style === 'crystal') return view.document.getElementById('crystalView')?.contentWindow;
    return view;
  }
  function select(style) {
    if (!Object.hasOwn(names,style) || active?.dataset.style === style) return;
    const previous = active;
    previous?.contentWindow.planetOpening?.dismiss();
    const ticket=++selection;
    fade?.cancel();fade=null;
    for(const item of frames.values())if(item!==shown)item.hidden=true;
    const oldView = scene(previous);
    const state = oldView?.GP?.S;
    if (state) {
      camera = {lon:state.lon,lat:state.lat,zoom:state.zoom,spin:state.spin};
      if (previous.dataset.style !== 'crystal') drawing = oldView.GP.drawing;
    }
    if (oldView?.document.getElementById('musicToggle')?.getAttribute('aria-pressed') === 'true') {
      oldView.document.getElementById('musicToggle').click();
    }
    let frame = frames.get(style);
    const first = !frame;
    if (first) {
      frame = document.createElement('iframe');
      frame.dataset.style = style;
      frame.title = frameTitle(style);
      frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;background:#000';
      frames.set(style,frame);
    }
    active = frame;
    frame.hidden=false;frame.inert=!!shown;
    frame.style.opacity=shown && frame!==shown?'0':'1';
    if(frame===shown){frame.inert=false;frame.style.zIndex='1';}
    function resume() {
      if (active !== frame) return;
      const view = scene(frame);
      if (!view?.GP) return;
      if (drawing && style !== 'crystal') view.GP.drawing = drawing;
      if (camera) {
        view.GP.setView(camera.lon,camera.lat,camera.zoom);
        if (view.GP.S.spin !== camera.spin) view.document.getElementById('btnSpin').click();
      }
      view.requestAnimationFrame(()=>view.requestAnimationFrame(()=>{
        present(frame,ticket);
        if(previous && ticket===selection)view.document.getElementById('planetStyle')?.focus({preventScroll:true});
      }));
    }
    if (first) {
      frame.addEventListener('load', () => {
        if (style === 'crystal' && !frame.contentDocument.body.classList.contains('show-crystal')) {
          frame.contentDocument.addEventListener('moon-frame-ready',()=>queueMicrotask(resume),{once:true});
        } else resume();
      },{once:true});
      frame.srcdoc = '<!doctype html><html lang="zh-CN" data-edition="standalone" data-overview-style="' +
        style + '"><head>' + head + '</head><body>' + application + '</body></html>';
      document.body.append(frame);
    } else if(scene(frame)?.GP)resume();
    else {
      const wait=()=>{if(ticket!==selection)return;if(scene(frame)?.GP)resume();else requestAnimationFrame(wait);};
      requestAnimationFrame(wait);
    }
    if(!previous)present(frame,ticket);
  }
  window.addEventListener('storage',event=>{
    const match=/^localPlanets\.studio\.v1\.(flat|particles|crystal)\.published$/.exec(event.key||'');
    const frame=match && frames.get(match[1]);
    if(!frame)return;
    const wasActive=frame===active;
    const state=scene(frame)?.GP?.S;
    if(wasActive && state)camera={lon:state.lon,lat:state.lat,zoom:state.zoom,spin:state.spin};
    if(shown===frame)shown=null;
    frames.delete(match[1]);frame.remove();
    if(wasActive){active=null;select(match[1]);}
  });
  window.planetOverview = {select};
  select(Object.hasOwn(names,initial) ? initial : 'particles');
})();
