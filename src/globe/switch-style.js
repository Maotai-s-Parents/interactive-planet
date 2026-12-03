(() => {
  if (location.hash === '#music') return;
  const styleNames = {flat:'纯色', crystal:'水晶', particles:'粒子'};
  const overview = document.documentElement.dataset.overviewStyle && parent.planetOverview;
  function chooseStyle(value, doc) {
    if (overview) {
      showStyle(doc,document.documentElement.dataset.overviewStyle);
      return overview.select(value);
    }
    changeStyle(value);
  }

  function showStyle(doc, value) {
    const button = doc.getElementById('planetStyle');
    button.firstElementChild.textContent = styleNames[value];
    const select=button.querySelector('select');if(select)select.value=value;
    button.setAttribute('aria-label', '星球样式，' + styleNames[value] + '星球');
    doc.querySelector('#planetMenu input[value="' + value + '"]').checked = true;
  }

  function bindStyleMenu(doc) {
    const button = doc.getElementById('planetStyle'), menu = doc.getElementById('planetMenu');
    if(typeof menu.showPopover!=='function'){
      const select=doc.createElement('select');select.setAttribute('aria-label','星球样式');
      for(const input of menu.querySelectorAll('input')){
        const option=doc.createElement('option');option.value=input.value;option.textContent=input.parentElement.textContent.trim();select.append(option);
      }
      select.value=menu.querySelector('input:checked').value;
      button.style.position='relative';select.style.cssText='position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer';
      button.removeAttribute('popovertarget');
      const wrap=doc.createElement('span');wrap.className=button.className;wrap.id=button.id;wrap.style.position='relative';
      while(button.firstChild)wrap.append(button.firstChild);
      wrap.append(select);button.replaceWith(wrap);menu.hidden=true;menu.style.display='none';
      select.addEventListener('change',()=>chooseStyle(select.value,doc));return;
    }
    menu.addEventListener('toggle',e=>menu.toggleAttribute('data-open',e.newState==='open'));
    menu.addEventListener('beforetoggle', e => {
      if (e.newState !== 'open') return;
      const group = button.parentElement.getBoundingClientRect();
      menu.style.left = (group.left + button.offsetLeft) + 'px';
      menu.style.top = (group.bottom + 7) + 'px';
    });
    menu.addEventListener('change', e => {
      menu.hidePopover();
      chooseStyle(e.target.value,doc);
      if (overview) return;
      const target = document.body.classList.contains('show-crystal') ? crystalFrame.contentDocument : document;
      target.getElementById('planetStyle').focus({preventScroll:true});
    });
  }
  bindStyleMenu(document);
  document.addEventListener('planet-base-style', e => {
    active = e.detail;
    document.body.dataset.baseStyle = active;
    showStyle(document, active);
  });
  let crystalFrame;
  let crystalReady = false;
  let active = 'particles';

  function copyView(from, to) {
    const {lon, lat, zoom, spin} = from.GP.S;
    to.GP.setView(lon, lat, zoom);
    if (to.GP.S.spin !== spin) to.document.getElementById('btnSpin').click();
  }

  function quiet(view) {
    const music = view.document.getElementById('musicToggle');
    if (music?.getAttribute('aria-pressed') === 'true') music.click();
  }

  const status=document.createElement('div');
  status.setAttribute('role','status');status.hidden=true;
  status.style.cssText='position:fixed;bottom:12%;left:50%;transform:translateX(-50%);z-index:73;color:#edf3ff;background:#111e2dea;border-radius:12px;padding:9px 14px;font:13px system-ui;white-space:nowrap';
  const message=document.createElement('span'),retry=document.createElement('button');
  retry.type='button';retry.textContent='重试';retry.style.marginLeft='8px';
  status.append(message,retry);document.body.append(status);
  function loading(text,failed=false){
    message.textContent=text;retry.hidden=!failed;status.hidden=active!=='crystal'||!text;
    if(failed)window.planetOpening?.dismiss();
  }
  function createCrystal(){
    const frame=document.createElement('iframe');frame.id='crystalView';frame.title='水晶星球';frame.hidden=true;
    let attempts=0;
    const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
    async function load(){
      attempts++;loading(attempts===1?'正在打开水晶星球…':'正在重新连接水晶星球…');
      try{
        frame.srcdoc=window.crystalDocument;
      }catch(error){failed();}
    }
    function failed(){
      if(frame!==document.getElementById('crystalView'))return;
      if(attempts<2){wait(800).then(load);return;}
      retry.onclick=()=>{attempts=0;load();};
      loading('水晶星球加载失败。',true);
    }
    frame.onload=async ()=>{
      if(!frame.hasAttribute('srcdoc'))return;
      const doc=frame.contentDocument;
      try{await frame.contentWindow.crystalSceneReady;}catch{if(frame.contentDocument===doc)failed();return;}
      if(frame.contentDocument!==doc)return;
      if(!frame.contentWindow.GP){failed();return;}
      crystalReady=true;loading('');
      bindStyleMenu(frame.contentDocument);
      document.dispatchEvent(new CustomEvent('moon-frame-ready',{detail:frame.contentDocument}));
      showStyle(frame.contentDocument,'crystal');
      if(active==='crystal'){
        copyView(window,frame.contentWindow);frame.hidden=false;document.body.classList.add('show-crystal');
      }
    };
    document.body.append(frame);
    load();
    return frame;
  }

  function changeStyle(next) {
    if(next==='crystal' && !crystalReady)window.planetOpening?.start(next);
    else if(window.planetOpening?.style!==next)window.planetOpening?.dismiss();
    showStyle(document, next);
    const previous = active;
    active = next;
    if (next === 'crystal') {
      quiet(window);
      if(!crystalFrame)crystalFrame=createCrystal();
      else if(!crystalReady)status.hidden=false;
      if (crystalReady) {
        copyView(window, crystalFrame.contentWindow);
        crystalFrame.hidden = false;
        document.body.classList.add('show-crystal');
      }
    } else {
      status.hidden=true;
      if (previous === 'crystal') {
        if (crystalReady) {
          copyView(crystalFrame.contentWindow, window);
          quiet(crystalFrame.contentWindow);
        }
        crystalFrame.hidden = true;
        document.body.classList.remove('show-crystal');
      }
      window.GP.setParticleMode(next === 'particles');
    }
  }
  if(window.PlanetStudio) {
    const open=()=>changeStyle(window.PlanetStudio.style);
    if(window.GP)open();else window.addEventListener('DOMContentLoaded',open,{once:true});
  } else if(location.hash==='#crystal-admin' || new URLSearchParams(location.search).get('view')==='crystal'){
    const open=()=>changeStyle('crystal');
    if(window.GP)open();else window.addEventListener('load',open,{once:true});
  }
})();
