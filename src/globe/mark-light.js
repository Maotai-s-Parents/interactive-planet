(() => {
  'use strict';
  const last=20;
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  function defaults() { return {first:100,second:130}; }
  function readCurve(values) {
    // Older saved looks stored a zero followed by twenty independent samples.
    const first=Array.isArray(values)?values[1]:values?.first;
    const second=Array.isArray(values)?values[2]:values?.second;
    if(!Number.isFinite(first)||!Number.isFinite(second))return defaults();
    return {first:clamp(Math.round(first),0,400),second:clamp(Math.round(second),0,400)};
  }
  function brightness({first,second},n) {
    if(!Number.isFinite(n)||n<1)return 0;
    return Math.max(0,first+(second-first)*Math.log(n)/Math.LN2);
  }
  function editor({material,countries,allowed,defaultCountry,changed,save,focusCountry}) {
    const el=id=>document.getElementById(id),panel=el('markTest'),graph=el('markGraph');
    const country=el('testCountry'),count=el('testCount');
    const anchors={first:el('curveFirst'),second:el('curveSecond')};
    const left=39,right=300,top=18,bottom=136;
    let target=-1,testCount=1;
    countries.map((c,i)=>({c,i})).filter(({c})=>!c.unclaimed)
      .sort((a,b)=>(a.c.cn||a.c.name).localeCompare(b.c.cn||b.c.name,'zh-CN'))
      .forEach(({c,i})=>country.add(new Option(c.cn||c.name,i)));
    function render() {
      const curve=material.markCurve;
      const extent=Math.max(last,testCount),peak=Math.max(curve.first,brightness(curve,extent));
      const tick=Math.max(25,Math.ceil(peak/100)*25);
      const x=n=>left+(right-left)*n/extent,y=v=>bottom-(bottom-top)*v/(4*tick);
      let svg='<g fill="currentColor" font-size="10"><text x="3" y="11">亮度 %</text>';
      for(let i=0;i<=4;i++){
        const v=i*tick,n=Math.round(extent*i/4);
        svg+='<path stroke="#465360" d="M'+left+' '+y(v)+'H'+right+'"/><text x="32" y="'+(y(v)+3)+'" text-anchor="end">'+v+'</text>';
        svg+='<text x="'+x(n)+'" y="151" text-anchor="middle">'+(n>=10000?n/10000+'万':n)+'</text>';
      }
      svg+='<text x="310" y="164" text-anchor="end">标记次数</text></g>';
      let path='M'+x(0)+' '+y(0);
      for(let i=0;i<=100;i++){
        const n=Math.pow(extent,i/100);
        path+=' L'+x(n)+' '+y(brightness(curve,n));
      }
      const px=x(testCount),py=y(brightness(curve,testCount));
      svg+='<path fill="none" stroke="#a8e1f9" stroke-width="2" d="'+path+'"/>';
      for(const n of [1,2])svg+='<circle cx="'+x(n)+'" cy="'+y(brightness(curve,n))+'" r="2.8" fill="#c9e9f6"/>';
      svg+='<path stroke="#ffcc83" stroke-dasharray="3 3" d="M'+px+' '+bottom+'V'+py+'"/><circle cx="'+px+'" cy="'+py+'" r="4.4" fill="#ffcc83"/>';
      graph.innerHTML=svg;
      el('testReading').textContent='模拟 '+testCount+' 次 · 曲线亮度 '+Number(brightness(curve,testCount).toFixed(1))+'%'+(testCount>last?'（外推）':'');
    }
    function preview(ci,n) {
      if(!allowed()||!countries[ci]||countries[ci].unclaimed)return;
      target=ci;country.value=String(ci);
      testCount=clamp(Math.round(n),0,1000000);count.value=testCount;
      el('testScrub').value=Math.min(last,testCount);
      render();changed();
    }
    function close() {
      panel.open=false;target=-1;changed();
    }
    function open(ci,n=testCount) {
      if(!allowed())return;
      panel.open=true;preview(ci,n);
      panel.scrollIntoView({block:'nearest'});
    }
    function permissions(){
      panel.hidden=!allowed();
      if(panel.hidden && (panel.open||target>=0))close();
    }
    panel.ontoggle=()=>{
      if(panel.open && allowed()){
        if(target<0)preview(defaultCountry(),testCount);
      }else if(target>=0)close();
    };
    country.onchange=()=>{preview(+country.value,testCount);focusCountry(target);};
    el('testScrub').oninput=e=>preview(target,e.target.valueAsNumber);
    count.oninput=()=>{if(count.value!==''&&count.validity.valid)preview(target,count.valueAsNumber);};
    count.onblur=()=>{count.value=testCount;};
    function syncAnchors(){
      for(const [key,input] of Object.entries(anchors))input.value=material.markCurve[key];
    }
    for(const [key,input] of Object.entries(anchors)){
      input.oninput=()=>{
        if(!allowed()||input.value===''||!input.validity.valid)return;
        material.markCurve[key]=input.valueAsNumber;
        render();changed();save();
      };
      input.onblur=()=>{input.value=material.markCurve[key];};
    }
    for(const input of [...Object.values(anchors),count])input.onkeydown=e=>{if(e.key==='Enter')input.blur();};
    syncAnchors();
    el('endMarkTest').onclick=close;
    permissions();
    return {open,close,permissions,refresh(){syncAnchors();if(panel.open)render();},
      get active(){return panel.open && target>=0 && allowed();},
      select(ci){preview(ci,testCount);},
      countFor(ci,actual){return ci===target && panel.open && allowed()?testCount:actual;}
    };
  }
  window.MarkLight={defaults,readCurve,brightness,editor};
})();
