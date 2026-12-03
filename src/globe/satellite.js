(function () {
  'use strict';

  if (location.hash === '#music') return;
  var artworks = window.PlanetAssets.artworks;

  var TAU = Math.PI * 2;
  var GOLDEN = Math.PI * (3 - Math.sqrt(5));
  var ORBIT_TILT = .30;
  var SPHERE_TILT = -.18;
  var RING_TILT = .56;
  var CARD_LEAN = .54;
  var pointLabels = window.PlanetAssets.names;
  var ctx = null, hitLayer, planetHit, gallery, track, counter, prevBtn, nextBtn;
  var cardHits = [], images = [], positions = [], slides = [];
  var scene = null, earthMetrics = null;
  var planet = { x: 0, y: 0, r: 20, baseR: 20, z: 1 };
  var W = 0, H = 0;
  var currentStyle = 'particles', surface, surfaceCtx;
  const definitions = {
    flat: {title:'纯色星球', choices:{wire:'经纬点阵',dots:'疏星点球',equator:'单环点球',meridian:'双弧点球',network:'全点互连'}, controls:{
      count:['点的数量',12,420,150,' 个'], diameter:['点的大小',30,160,80,'%'], line:['线条亮度',0,100,32,'%'], names:['姓名亮度',0,100,22,'%']
    }},
    crystal: {title:'水晶星球', choices:{brilliant:'伦敦蓝 · 明亮面', emerald:'金茶晶 · 阶梯面', rose:'紫水晶 · 玫瑰面', drop:'蔷薇石英 · 弧面'}, controls:{
      transmission:['透光率',0,100,84,'%'], bend:['折射偏移',0,100,54,'%'], polish:['镜面高光',0,100,65,'%'], fire:['色散',0,100,26,'%'], chroma:['颜色浓度',60,180,110,'%'], contrast:['切面明暗',0,100,90,'%'], shadow:['星球投影强度',0,100,80,'%']
    }},
    particles: {title:'粒子星球', choices:{dust:'径向扬尘', spiral:'旋臂星尘', pulse:'脉冲星壳', clusters:'碎簇解离'}, controls:{
      amount:['粒子密度',20,100,74,'%'], scatter:['飘散距离',0,180,100,'%'], speed:['流动速度',0,200,100,'%'], size:['颗粒大小',45,180,100,'%']
    }}
  };
  function controlsFor(style,choice){
    const controls=definitions[style].controls;
    return choice==='network'?{...controls,count:['点的数量',4,64,22,' 个']}:controls;
  }
  const key='xilanPlanets.satellite.studio.v1';
  const studio=window.PlanetStudio;
  const backstage=studio?.mode==='admin' || ['#satellite-admin','#crystal-admin'].includes(location.hash);
  const integratedEditor=studio?.style==='crystal' && studio.mode==='admin';
  const crystalEditor=location.hash==='#crystal-admin';
  const formsKey='xilanPlanets.satellite.front.forms.v1';
  let forms={flat:'single',particles:'ring',crystal:'ring'};
  try{const saved=JSON.parse(window.planetPreferences.getItem(formsKey));for(const s of Object.keys(forms))if(['ring','single'].includes(saved?.[s]))forms[s]=saved[s];}catch{}
  function usesRing(){
    if(studio)return currentStyle==='particles' ? window.particleOrbit.active : forms[currentStyle]==='ring';
    if(!backstage)return forms[currentStyle]==='ring';
    if(currentStyle==='crystal')return crystalEditor||ringMode;
    return currentStyle==='particles' && window.particleOrbit.active;
  }
  let stored;
  try { stored=JSON.parse(window.planetPreferences.getItem(key)); } catch {}
  const tuning={ hidden:stored?.hidden===true, pin:stored?.pin!==false, spin:stored?.spin!==false, matchGrain:stored?.matchGrain!==false, follow:stored?.follow!==false, styles:{} };
  for(const [style,def] of Object.entries(definitions)){
    const saved=stored?.styles?.[style], choices=Object.keys(def.choices);
    const cfg={choice:choices.includes(saved?.choice)?saved.choice:style==='flat' && saved?.choice==='matte'?'network':choices[0], profiles:{}};
    for(const choice of choices){
      const profile={};
      for(const [id,[,min,max,initial]] of Object.entries(controlsFor(style,choice))){
        const value=saved?.profiles?.[choice]?.[id];
        profile[id]=Number.isFinite(value)?Math.round(clamp(value,min,max)):initial;
      }
      if(style==='crystal' && /^#[0-9a-f]{6}$/i.test(saved?.profiles?.[choice]?.tint))profile.tint=saved.profiles[choice].tint;
      cfg.profiles[choice]=profile;
    }
    tuning.styles[style]=cfg;
  }
  const dotStyles=['particles','flat'];
  const spinRate=Object.fromEntries(dotStyles.map(s=>[s,Number.isFinite(stored?.spinRate?.[s])?clamp(stored.spinRate[s],0,60):s==='particles'?12:8]));
  const axis=Object.fromEntries(dotStyles.map(s=>[s,stored?.axis?.[s]??(s==='particles')]));
  Object.assign(tuning,{spinRate,axis});
  tuning.spinExplicit=stored?.spinExplicit===true;
  let panel, panelOpen=false, panelStyle, panelDoc,embeddedHost=null;
  function persistTuning(){if(!backstage)return;try{window.planetPreferences.setItem(key,JSON.stringify(tuning));}catch{}}
  function syncTuningTools(doc) {
    const trigger=doc.getElementById('moonTune');
    if(!backstage){trigger.title='卫星或星环';trigger.setAttribute('aria-label','卫星或星环');}
    trigger.hidden=backstage && tuning.hidden;
    trigger.setAttribute('aria-expanded',String(panelOpen && !tuning.hidden));
    trigger.classList.toggle('on',panelOpen && !tuning.hidden);
    const settingsEntry=doc.getElementById('restoreMoonTune');
    const particleSettings=doc===document && (doc.body.dataset.baseStyle || 'particles')==='particles';
    settingsEntry.hidden=backstage && !tuning.hidden && !particleSettings;
    settingsEntry.textContent=backstage?(tuning.hidden?'显示卫星调校入口':'卫星调校'):'卫星或星环';
  }
  function closeTuning(hide=false) {
    panelOpen=false;
    if(ringGesture)ringGesture.hidden=true;
    if(panel)panel.hidden=true;
    if(hide)tuning.hidden=true;
    const doc=activeDocument();
    syncTuningTools(doc);
    const focus=doc.getElementById(hide?'btnMaterial':'moonTune');
    focus.focus({preventScroll:true});
    persistTuning();
  }
  function renderTuning(doc,style) {
    panelDoc=doc;panelStyle=style;
    if(ringGesture)ringGesture.hidden=!(panelOpen && style==='crystal' && forms.crystal==='ring');
    if(!panel){
      panel=doc.createElement('section');panel.id='moonTunePanel';
      panel.setAttribute('role','region');panel.setAttribute('aria-labelledby','moonTuneTitle');
      panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();closeTuning();}});
    }
    if(panel.ownerDocument!==doc || !panel.isConnected)doc.body.append(panel);
    panel.hidden=!panelOpen;
    if(!backstage){
      panel.innerHTML='<label class="moon-choice">展示形式<select data-form aria-label="展示形式"><option value="single">卫星</option><option value="ring">星环</option></select></label>';
      const choice=panel.querySelector('select');choice.value=style==='particles' && studio ? (window.particleOrbit.active?'ring':'single') : forms[style];
      choice.onchange=()=>{if(expanded)closeGallery();if(style==='particles' && studio){window.particleOrbit.setForm(choice.value);return;}forms[style]=choice.value;try{window.planetPreferences.setItem(formsKey,JSON.stringify(forms));}catch{}};
      return;
    }
    const orbit=style==='particles' && window.particleOrbit;
    const refreshForm=()=>{renderTuning(doc,style);panel.querySelector('[data-form]').focus({preventScroll:true});};
    if(orbit?.active){
      panel.innerHTML='<header><h2 id="moonTuneTitle">粒子星球 · 卫星调校</h2><button type="button" data-close aria-label="收起卫星调校">×</button></header><footer><button type="button" data-reset>重置此款</button><button type="button" data-hide>隐藏调校入口</button></footer>';
      orbit.mount(panel,refreshForm);
      panel.querySelector('[data-close]').onclick=()=>closeTuning();
      panel.querySelector('[data-hide]').onclick=()=>closeTuning(true);
      return;
    }
    const cfg=tuning.styles[style], def=definitions[style], profile=cfg.profiles[cfg.choice];
    const dotMoon=dotStyles.includes(style),controls=controlsFor(style,cfg.choice);
    panel.innerHTML=`<header><h2 id="moonTuneTitle">${def.title} · 卫星调校</h2><button type="button" data-close aria-label="收起卫星调校">×</button></header>
      <label class="moon-choice">${style==='crystal'?'切工':'造型'}<select data-choice>${Object.entries(def.choices).map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')}</select></label>
      ${style==='crystal'?'<label class="moon-pin"><input type="checkbox" data-follow> 跟随水晶星球材质</label>':''}
      ${style==='particles'?'<label class="moon-pin"><input type="checkbox" data-grain-size> 跟随星球粒径</label>':''}
      <div class="moon-sliders"></div>
      <label class="moon-pin"><input type="checkbox" data-spin> 卫星自转</label>
      ${dotMoon?`<label class="moon-slider"><span>自转速度</span><input type="range" min="0" max="60" aria-label="自转速度" data-rpm><output></output></label>
      <label class="moon-pin"><input type="checkbox" data-axis> 显示自转轴</label>`:''}
      <label class="moon-pin"><input type="checkbox" data-pin> 调校时固定卫星位置</label>
      <footer><button type="button" data-reset>重置此款</button><button type="button" data-hide title="可在齿轮设置内重新显示">隐藏调校入口</button></footer>`;
    const match=panel.querySelector('[data-grain-size]');
    if(match){match.checked=tuning.matchGrain;match.onchange=()=>{tuning.matchGrain=match.checked;persistTuning();renderTuning(doc,style);panel.querySelector('[data-grain-size]').focus();};}
    const follow=panel.querySelector('[data-follow]');
    if(follow){follow.checked=tuning.follow;follow.onchange=()=>{tuning.follow=follow.checked;persistTuning();renderTuning(doc,style);panel.querySelector('[data-follow]').focus();};}
    const choice=panel.querySelector('[data-choice]');choice.value=cfg.choice;
    choice.onchange=()=>{cfg.choice=choice.value;persistTuning();renderTuning(doc,style);panel.querySelector('[data-choice]').focus({preventScroll:true});};
    for(const [id,[label,min,max,,unit]] of Object.entries(controls)){
      if(id==='names' && !pointLabels.length)continue;
      if(style==='crystal' && tuning.follow && id!=='chroma' || style==='flat' && (cfg.choice==='dots' && id==='line') || style==='particles' && tuning.matchGrain && id==='size')continue;
      const row=doc.createElement('label');row.className='moon-slider';
      row.innerHTML=`<span>${label}</span><input type="range" aria-label="${label}" min="${min}" max="${max}"><output></output>`;
      const input=row.querySelector('input'),output=row.querySelector('output');
      input.value=profile[id];output.value=input.value+unit;
      input.oninput=()=>{profile[id]=Number(input.value);output.value=input.value+unit;};
      input.onchange=persistTuning;
      panel.querySelector('.moon-sliders').append(row);
    }
    const spin=panel.querySelector('[data-spin]');spin.checked=tuning.spin&&(!reduceMotion||tuning.spinExplicit);
    spin.onchange=()=>{tuning.spin=spin.checked;tuning.spinExplicit=spin.checked;moonPose.vx=moonPose.vy=0;persistTuning();};
    if(dotMoon){
      const rate=panel.querySelector('[data-rpm]'),out=rate.nextElementSibling,show=panel.querySelector('[data-axis]');
      rate.value=spinRate[style];out.value=rate.value+'°/秒';show.checked=axis[style];
      rate.oninput=()=>{spinRate[style]=Number(rate.value);out.value=rate.value+'°/秒';if(spinRate[style]>0){spin.checked=tuning.spin=true;tuning.spinExplicit=true;}};
      rate.onchange=persistTuning;show.onchange=()=>{axis[style]=show.checked;persistTuning();};
    }
    const pin=panel.querySelector('[data-pin]');pin.checked=tuning.pin;
    pin.onchange=()=>{tuning.pin=pin.checked;persistTuning();};
    panel.querySelector('[data-close]').onclick=()=>closeTuning();
    panel.querySelector('[data-hide]').onclick=()=>closeTuning(true);
    const reset=panel.querySelector('[data-reset]');reset.hidden=!panel.querySelector('.moon-slider');
    reset.onclick=()=>{for(const [id,control] of Object.entries(controls))profile[id]=control[3];persistTuning();renderTuning(doc,style);panel.querySelector('[data-reset]').focus();};
    if(orbit)orbit.mount(panel,refreshForm);
    if(studio && style!=='particles'){
      const form=doc.createElement('label');
      form.className='moon-choice';
      form.innerHTML='展示形式<select data-form><option value="single">单颗卫星</option><option value="ring">星环</option></select>';
      const select=form.querySelector('select');
      select.value=forms[style];
      select.onchange=()=>{
        forms[style]=select.value;
        window.planetPreferences.setItem(formsKey,JSON.stringify(forms));
        refreshForm();
      };
      panel.querySelector('header').after(form);
      if(forms[style]==='ring'){
        for(const row of panel.children) if(row!==form && row.tagName!=='HEADER')row.hidden=true;
        if(style==='crystal'){
          if(docPanel)panel.append(docPanel);
          const group=doc.createElement('details');
          group.innerHTML='<summary>整环参数</summary>';
          mountShardControls(doc,group);
          panel.append(group);
        }
        else window.particleOrbit.mount(panel,refreshForm,true);
      }
    }
  }
  function bindTuning(doc) {
    const trigger=doc.getElementById('moonTune'),restore=doc.getElementById('restoreMoonTune');
    function open(){
      if(integratedEditor && !doc.getElementById('materialPanel').hidden)doc.getElementById('closeMaterial').click();
      panelOpen=true;tuning.hidden=false;persistTuning();syncTuningTools(doc);
      renderTuning(doc,doc!==document?'crystal':document.body.dataset.baseStyle||'particles');
      panel.querySelector('[data-form],[data-choice]').focus({preventScroll:true});
    }
    trigger.onclick=()=>panelOpen?closeTuning():open();
    if(integratedEditor)doc.getElementById('btnMaterial').addEventListener('click',()=>{if(panelOpen)closeTuning();});
    restore.onclick=()=>{doc.getElementById('closeMaterial').click();open();};
    syncTuningTools(doc);
  }
  function activeDocument() {
    return document.body.classList.contains('show-crystal') ? document.getElementById('crystalView').contentDocument : document;
  }
  function activeGlobe() { return activeDocument().defaultView.GP; }
  var expanded = false, spread = 0, selected = 0;
  var startedAt = 0, lastFrame = 0;
  var dragStart = null, dragMoved = false;
  const moonPose={yaw:.21,pitch:SPHERE_TILT,vx:0,vy:0};
  let orbitElapsed=0, particleTick=null;
  var archiveDrag = null, archiveSwiped = false, wheelLock = false;
  var panelDrag = null, galleryManual = null, detailDrag = null;
  var reduceMotion = false;
  var wireSeeds = [], nameSeeds = [];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { return t * t * (3 - 2 * t); }
  function vec(x, y, z) { return { x: x, y: y, z: z || 0 }; }
  function mixVec(a, b, t) { return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) }; }
  function rotateX(v, angle) {
    var c = Math.cos(angle), s = Math.sin(angle);
    return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c };
  }
  function sphereProject(lat, lon, spin, r) {
    var a = lon + spin;
    var n = rotateX(vec(Math.cos(lat) * Math.sin(a), Math.sin(lat), Math.cos(lat) * Math.cos(a)), moonPose.pitch);
    var perspective = 4.8 / (4.8 - n.z);
    return {
      x: planet.x + n.x * r * perspective,
      y: planet.y - n.y * r * perspective,
      z: n.z
    };
  }

  function buildParticleModel() {
    var lat, lon, j, path;
    for (var row = 1; row < 8; row++) {
      lat = -Math.PI / 2 + row * Math.PI / 8;
      path = [];
      for (j = 0; j <= 72; j++) path.push({ lat: lat, lon: j / 72 * TAU });
      wireSeeds.push(path);
    }
    for (var col = 0; col < 12; col++) {
      lon = col / 12 * TAU;
      path = [];
      for (j = 0; j <= 48; j++) path.push({ lat: -Math.PI / 2 + j / 48 * Math.PI, lon: lon });
      wireSeeds.push(path);
    }
  }
  buildParticleModel();

  function buildNameModel() {
    // Optional labels follow a Fibonacci distribution.
    var count = pointLabels.length;
    for (var i = 0; i < count; i++) {
      nameSeeds.push({
        name: pointLabels[i % pointLabels.length],
        teacher: i % pointLabels.length >= pointLabels.length - 4,
        lat: Math.asin(1 - 2 * (i + .5) / count),
        lon: i * GOLDEN
      });
    }
  }
  buildNameModel();

  function make(tag, className, parent) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (parent) parent.appendChild(el);
    return el;
  }
  function text(el, value) { el.textContent = value == null ? '' : String(value); }

  function rectPath(x, y, w, h) {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.closePath();
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    positionGallery();
    applyStack();
  }

  function drawImageCover(img, w, h) {
    if (!img || !img.complete || !img.naturalWidth || img.failed) return false;
    var scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    var sw = w / scale, sh = h / scale;
    var sx = (img.naturalWidth - sw) / 2, sy = (img.naturalHeight - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
    return true;
  }

  /* 展开后的作品使用空间切向量，保留环绕时的透视倾斜。 */
  function drawOrientedCard(p) {
    if (p.alpha <= .012 || p.w < 2 || p.h < 2) return;
    var det = (p.u.x / p.w) * (-p.v.y / p.h) - (-p.v.x / p.h) * (p.u.y / p.w);
    if (Math.abs(det) < .008) return;
    var img = images[p.i];
    ctx.save();
    ctx.transform(p.u.x / p.w, p.u.y / p.w, -p.v.x / p.h, -p.v.y / p.h, p.x, p.y);
    if (det < 0) ctx.scale(-1, 1);
    ctx.globalAlpha = clamp(p.alpha, 0, 1);
    ctx.shadowColor = 'rgba(0,0,0,.62)';
    ctx.shadowBlur = 3 + p.depth * 7;
    ctx.shadowOffsetY = 1.5;
    rectPath(-p.w / 2, -p.h / 2, p.w, p.h);
    ctx.fillStyle = '#eeeae1';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.save();
    rectPath(-p.w / 2, -p.h / 2, p.w, p.h);
    ctx.clip();
    if (!drawImageCover(img, p.w, p.h)) {
      ctx.fillStyle = '#dce4e8';
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.fillStyle = '#6a7484';
      ctx.font = Math.max(7, p.w * .15) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('轨道示意图', 0, 0);
    }
    /* 每张作品接受同一方向光，球体明暗不再只依赖外圈。 */
    ctx.fillStyle = 'rgba(3,7,17,' + ((1 - p.light) * .54).toFixed(3) + ')';
    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    ctx.restore();
    ctx.strokeStyle = 'rgba(240,248,255,' + (.20 + p.depth * .48) + ')';
    ctx.lineWidth = .6;
    rectPath(-p.w / 2, -p.h / 2, p.w, p.h);
    ctx.stroke();
    ctx.restore();
  }

  function orbitPoint(angle, m, radius, inclination=ORBIT_TILT) {
    var x = Math.cos(angle) * radius;
    var z = Math.sin(angle) * radius;
    var y = -z * Math.sin(inclination);
    var frontZ = z * Math.cos(inclination);
    var camera = m.R * 5.4;
    var perspective = camera / (camera - frontZ);
    const tilt = m.W < m.H ? -.92 : -.12;
    return {
      x: m.cx + (x*Math.cos(tilt)+y*Math.sin(tilt))*perspective,
      y: m.cy + (x*Math.sin(tilt)-y*Math.cos(tilt))*perspective,
      z: frontZ,
      scale: perspective
    };
  }

  function drawOrbit(front,paint=ctx,intensity=1) {
    if(currentStyle==='crystal' && usesRing())return;
    if (!scene || !scene.orbit.length) return;
    paint.save();
    paint.beginPath();
    var drawing = false;
    for (var i = 0; i <= scene.orbit.length; i++) {
      var p = scene.orbit[i % scene.orbit.length];
      var visible = front ? p.z >= 0 : p.z < 0;
      if (visible) {
        if (!drawing) { paint.moveTo(p.x, p.y); drawing = true; }
        else paint.lineTo(p.x, p.y);
      } else drawing = false;
    }
    paint.globalAlpha = (front ? .31 : .17)*intensity;
    paint.strokeStyle = currentStyle==='particles' ? '#c5c8ca' : front ? '#bbd8ef' : '#6f8aaa';
    paint.lineWidth = front ? .85 : .55;
    paint.shadowColor = front ? 'rgba(116,184,255,.58)' : 'transparent';
    paint.shadowBlur = 0;
    paint.stroke();
    paint.restore();
  }

  function drawWirePass(front) {
    ctx.strokeStyle = front ? 'rgba(171,216,240,.30)' : 'rgba(111,150,178,.075)';
    ctx.globalAlpha=Math.min(1,planet.alpha*tuning.styles.flat.profiles[tuning.styles.flat.choice].line/65);
    ctx.lineWidth = front ? .56 : .38;
    for (var i = 0; i < scene.wires.length; i++) {
      var path = scene.wires[i];
      ctx.beginPath();
      var drawing = false;
      for (var j = 0; j < path.length; j++) {
        var p = path[j];
        var visible = front ? p.z >= 0 : p.z < 0;
        if (visible) {
          if (!drawing) { ctx.moveTo(p.x, p.y); drawing = true; }
          else ctx.lineTo(p.x, p.y);
        } else drawing = false;
      }
      ctx.stroke();
    }
  }

  function drawParticlePass(front) {
    for (var i = 0; i < scene.particles.length; i++) {
      var p = scene.particles[i];
      if ((p.z >= 0) !== front) continue;
      var depth = (p.z + 1) * .5;
      var radius = front ? .48 + depth * .78 : .30 + depth * .34;
      if (p.accent && front) radius += .34;
      radius*=tuning.styles.flat.profiles[tuning.styles.flat.choice].diameter/100;
      ctx.globalAlpha = planet.alpha * (front ? .22 + depth * .70 : .045 + depth * .10);
      ctx.fillStyle = p.accent ? '#fff' : '#d2d2d1';
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, TAU);
      ctx.fill();
    }
  }

  function drawNamePass(front) {
    if (!scene.names) return;
    var appear = .78 + smooth(spread) * .22;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (var i = 0; i < scene.names.length; i++) {
      var p = scene.names[i];
      if ((p.z >= 0) !== front) continue;
      var depth = (p.z + 1) * .5;
      var size = clamp(planet.r * .135, 4.4, 10) * p.perspective;
      size *= front ? .72 + depth * .38 : .66 + depth * .18;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.scale(p.stretch, 1);
      var alpha = front
        ? (p.teacher ? .50 + depth * .48 : .18 + depth * .60)
        : (p.teacher ? .08 + depth * .16 : .025 + depth * .10);
      const flat=tuning.styles.flat;
      const ink=currentStyle==='flat' ? flat.profiles[flat.choice].names/100 : expanded || planetHit.matches(':hover,:focus-visible') ? 1 : currentStyle==='particles' ? .23 : .37;
      ctx.globalAlpha = planet.alpha * appear * alpha * ink;
      ctx.fillStyle = p.teacher ? '#ffffff' : (front ? '#e5f2fa' : '#7495ad');
      ctx.font = (p.teacher ? '600 ' : '500 ') + size.toFixed(2) + 'px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.fillText(p.name, 0, 0);
      ctx.restore();
    }
  }

  function drawParticleSphere() {
    if (!scene || !scene.particles) return;
    ctx.save();
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
    if(tuning.styles.flat.choice==='network'){
      const points=scene.particles,line=tuning.styles.flat.profiles.network.line/100;
      ctx.strokeStyle='#bad2df';ctx.lineWidth=.65;
      // Draw every unordered pair exactly once, with less ink as the mesh grows denser.
      for(let depth=0;depth<3;depth++){
        ctx.globalAlpha=planet.alpha*line*(.22+depth*.24)*Math.min(1,26/points.length);
        ctx.beginPath();
        for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++){
          const a=points[i],b=points[j];if((a.z>0)+(b.z>0)!==depth)continue;
          ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
        }
        ctx.stroke();
      }
    }else drawWirePass(false);
    drawParticlePass(false);
    drawNamePass(false);
    drawWirePass(true);
    drawParticlePass(true);
    drawNamePass(true);
    ctx.globalAlpha = tuning.styles.flat.choice==='wire'?planet.alpha*tuning.styles.flat.profiles.wire.line*.004:0;
    ctx.strokeStyle = '#cad0d5';
    ctx.lineWidth = .55;
    ctx.beginPath();
    ctx.arc(planet.x, planet.y, planet.r - .45, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  function drawLabel() {
    var x = planet.x, y = planet.y, r = planet.r;
    ctx.save();
    ctx.globalAlpha = planet.alpha;
    ctx.font = '500 10px ui-monospace,SFMono-Regular,monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var label = '轨道示意图';
    var w = ctx.measureText(label).width + 20;
    var ly = y - r - 18;
    ctx.fillStyle = 'rgba(2,5,11,.86)';
    ctx.fillRect(x - w / 2, ly - 10, w, 20);
    ctx.strokeStyle = 'rgba(185,215,245,.30)';
    ctx.lineWidth = .6;
    ctx.strokeRect(x - w / 2, ly - 10, w, 20);
    ctx.fillStyle = '#d5e8fa';
    ctx.fillText(label, x, ly + .5);
    ctx.restore();
  }

  function ringPoint(angle, ring) {
    var p = rotateX(vec(Math.cos(angle) * ring.radius, 0, Math.sin(angle) * ring.radius), RING_TILT);
    var perspective = ring.camera / (ring.camera - p.z);
    return {
      p: p,
      x: planet.x + p.x * perspective,
      y: planet.y + ring.down - p.y * perspective,
      perspective: perspective
    };
  }

  function drawCarouselGuide(front) {
    if (spread < .025 || !scene || !scene.ring) return;
    ctx.save();
    ctx.globalAlpha = spread * (front ? .28 : .12) * planet.alpha;
    ctx.strokeStyle = '#a8b9dc';
    ctx.lineWidth = .5;
    ctx.beginPath();
    var drawing = false;
    for (var i = 0; i <= 96; i++) {
      var p = ringPoint(i / 96 * TAU, scene.ring);
      var visible = front ? p.p.z >= 0 : p.p.z < 0;
      if (visible) {
        if (!drawing) { ctx.moveTo(p.x, p.y); drawing = true; }
        else ctx.lineTo(p.x, p.y);
      } else drawing = false;
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawCards(front) {
    for (var j = 0; j < scene.cards.length; j++) {
      var p = scene.cards[j];
      if ((p.sort >= 0) === front) drawOrientedCard(p);
    }
  }

  function drawSphereOccluder() {
    if (spread <= .005) return;
    var value = window.GP && window.GP.getMaterialValue ? window.GP.getMaterialValue('xilanDemoOpacity') : 45;
    var opacity = clamp(Number(value) || 0, 0, 100) / 100;
    if (opacity <= 0) return;
    /* 半透明黑底保留球体透明质感，同时按深度遮住部分后侧作品。 */
    ctx.save();
    ctx.globalAlpha = smooth(spread) * opacity;
    ctx.fillStyle = '#02050b';
    ctx.beginPath();
    ctx.arc(planet.x, planet.y, planet.r, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // Ordered convex rings define the actual front and back of a single stone.
  const cuts=new Map();
  function gemCut(choice){
    if(cuts.has(choice))return cuts.get(choice);
    // Mirror the upper rings across the equator. Even sector counts also pair every vertex with its antipode.
    const patterns={
      brilliant:[12,[0,23,46,69,90],true],
      emerald:[14,[0,15,30,45,60,75,90],false],
      rose:[16,[0,30,60,90],true],
      drop:[20,[0,15,30,45,60,75,90],false]
    };
    const [sides,angles,stagger]=patterns[choice];
    const upper=angles.map((deg,i)=>{const a=deg*Math.PI/180;return [Math.sin(a),deg===90?0:Math.cos(a),stagger?(i%2)*.5:0];});
    const rows=[...upper.slice(1).reverse().map(([z,r,p])=>[-z,r,p]),...upper],faces=[],planes=[];
    const rings=rows.map(([z,r,phase])=>Array.from({length:r?sides:1},(_,i)=>{
      const a=(i+phase)*TAU/sides;return vec(r*Math.cos(a),r*Math.sin(a),z);
    }));
    function face(vertices){
      const [a,b,c]=vertices, u=vec(b.x-a.x,b.y-a.y,b.z-a.z),v=vec(c.x-a.x,c.y-a.y,c.z-a.z);
      let x=u.y*v.z-u.z*v.y,y=u.z*v.x-u.x*v.z,z=u.x*v.y-u.y*v.x;
      let len=Math.hypot(x,y,z);if(x*a.x+y*a.y+z*a.z<0)len=-len;
      x/=len;y/=len;z/=len;planes.push(x,y,z,x*a.x+y*a.y+z*a.z);faces.push({vertices,n:vec(x,y,z)});
    }
    for(let j=1;j<rings.length;j++)for(let i=0;i<sides;i++){
      const prev=rings[j-1],next=rings[j],k=(i+1)%sides;
      if(prev.length===1){face([prev[0],next[k],next[i]]);continue;}
      if(next.length===1){face([prev[i],prev[k],next[0]]);continue;}
      const a=prev[i],b=prev[k],c=next[k],d=next[i];
      if(rows[j][2]===rows[j-1][2])face([a,b,c,d]);
      else if(rows[j][2]>rows[j-1][2]){face([a,b,d]);face([b,c,d]);}
      else{face([a,b,c]);face([a,c,d]);}
    }
    if(rings[0].length>1)face(rings[0]);if(rings.at(-1).length>1)face(rings.at(-1));
    const result={faces,planes:new Float32Array(planes),smooth:choice==='drop'};
    cuts.set(choice,result);return result;
  }
  const refractionTile=document.createElement('canvas');
  refractionTile.width=refractionTile.height=192;
  const lens=refractionTile.getContext('2d');
  function sampleCrystalScene(doc,r) {
    const side=r*3.4, x=planet.x-side/2, y=planet.y-side/2;
    const sky=doc.getElementById('crystal-sky'),optics=doc.getElementById('crystal-optics'),stage=doc.getElementById('stage');
    const scale=doc.defaultView.GP?.satelliteQuality?.()?.output || (stage?.width/W) || 1;
    const tileSize=Math.min(4096,Math.max(32,16*Math.ceil(side*scale/16)));
    if(refractionTile.width!==tileSize)refractionTile.width=refractionTile.height=tileSize;
    lens.setTransform(1,0,0,1,0,0);lens.clearRect(0,0,tileSize,tileSize);
    lens.setTransform(tileSize/side,0,0,tileSize/side,-x*tileSize/side,-y*tileSize/side);
    if(sky?.width && sky.height)lens.drawImage(sky,0,0,W,H);
    drawOrbit(false,lens,.65);
    if(optics?.width && optics.height){
      const bounds=optics.getBoundingClientRect();
      if(bounds.width && bounds.height && x+side>bounds.left && y+side>bounds.top && x<bounds.right && y<bounds.bottom)
        lens.drawImage(optics,bounds.left,bounds.top,bounds.width,bounds.height);
    }
    if(stage?.width && stage.height)lens.drawImage(stage,0,0,W,H);
    if(planet.z>=0)drawOrbit(true,lens,.65);
  }

  // Each jewel has one body colour; the shared optical renderer supplies the highlights.
  const jewels={
    brilliant:{cut:0,tint:'#4d93ae'},emerald:{cut:1,tint:'#c38d4e'},
    rose:{cut:2,tint:'#9b70b3'},drop:{cut:3,tint:'#c98f9f'}
  };
  let moonOpticalFrame=null, lastMoonKey='';
  function sharedCrystalFrame(cfg,opts){
    const gp=activeGlobe();
    if(!gp.renderSatellite)return null;
    const yaw=moonPose.yaw,pitch=moonPose.pitch,sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
    const quality=gp.satelliteQuality();
    if(!quality)return null;
    const overlaps=planet.z>0 && Math.hypot(planet.x-earthMetrics.cx,planet.y-earthMetrics.cy)<earthMetrics.R+planet.r*1.7;
    const state=[overlaps,overlaps&&gp.S.lon,overlaps&&gp.S.lat,cfg.choice,opts.tint,opts.chroma,opts.contrast,opts.shadow,opts.transmission,opts.bend,opts.fire,opts.polish,tuning.follow,quality.output,quality.samples,quality.aa,quality.revision,planet.x,planet.y,planet.r,yaw,pitch,planet.tint,planet.basis].join('/');
    if(state!==lastMoonKey || !moonOpticalFrame){
      sampleCrystalScene(activeDocument(),planet.r);
      moonOpticalFrame=gp.renderSatellite({...jewels[cfg.choice],tint:planet.tint||opts.tint||jewels[cfg.choice].tint,...(planet.mesh||gemCut(cfg.choice))},
        {basis:planet.basis||[cy,0,sy,sp*sy,cp,-sp*cy,-cp*sy,sp,cp*cy],r:planet.r,backdrop:refractionTile,
         placement:[(planet.x-earthMetrics.cx)/(earthMetrics.R*planet.scale),(earthMetrics.cy-planet.y)/(earthMetrics.R*planet.scale),planet.z/earthMetrics.R,planet.baseR/earthMetrics.R]},
        {...opts,follow:tuning.follow});
      lastMoonKey=state;
    }
    return moonOpticalFrame;
  }
  function drawCrystalMoon() {
    const cfg=tuning.styles.crystal, opts=cfg.profiles[cfg.choice];
    const optical=sharedCrystalFrame(cfg,opts);
    if(optical){
      planet.glint=optical.glint;
      ctx.save();ctx.translate(planet.x,planet.y);ctx.scale(1,-1);ctx.globalAlpha=planet.alpha;
      const r=planet.r*optical.width/(optical.width-2);
      ctx.drawImage(optical,-r,-r,r*2,r*2);ctx.restore();return;
    }
    const mat=activeGlobe().satelliteMaterial().material,gem=planet.mesh||gemCut(cfg.choice),r=planet.r;
    const trans=(tuning.follow?mat.transmission:opts.transmission)/100, polish=(tuning.follow?mat.reflection:opts.polish)/100;
    const bend=tuning.follow?(mat.ior-1)/.82:opts.bend/100, fire=(tuning.follow?mat.dispersion:opts.fire)/100;
    const sy=Math.sin(moonPose.yaw),cy=Math.cos(moonPose.yaw);
    function orient(v){const b=planet.basis;if(b)return vec(b[0]*v.x+b[1]*v.y+b[2]*v.z,b[3]*v.x+b[4]*v.y+b[5]*v.z,b[6]*v.x+b[7]*v.y+b[8]*v.z);return rotateX(vec(cy*v.x+sy*v.z,v.y,cy*v.z-sy*v.x),moonPose.pitch);}
    const tint=planet.tint||opts.tint||jewels[cfg.choice].tint;
    sampleCrystalScene(activeDocument(),r);
    ctx.save();ctx.translate(planet.x,planet.y);
    for(const face of gem.faces){
      const n=orient(face.n);if(n.z<=0)continue;
      ctx.save();ctx.beginPath();
      face.vertices.forEach((v,i)=>{const p=orient(v);if(i===0)ctx.moveTo(p.x*r,-p.y*r);else ctx.lineTo(p.x*r,-p.y*r);});
      ctx.closePath();ctx.clip();
      ctx.globalAlpha=planet.alpha;ctx.fillStyle='#070b12';ctx.fillRect(-r,-r,2*r,2*r);
      ctx.globalAlpha=planet.alpha*trans;
      const size=3.4*r*(1+.12*bend);
      ctx.drawImage(refractionTile,-size/2+n.x*r*.43*bend,-size/2-n.y*r*.43*bend,size,size);
      ctx.globalAlpha=planet.alpha*clamp((.12+.34*(1-trans)+.12*(1-n.z))*opts.chroma/100,0,.85);
      ctx.fillStyle=tint;ctx.fillRect(-r,-r,2*r,2*r);
      const gloss=activeGlobe().satelliteGloss(n.x,n.y);
      ctx.globalAlpha=planet.alpha*polish*gloss[3]/255;
      ctx.fillStyle='rgb('+gloss[0]+','+gloss[1]+','+gloss[2]+')';ctx.fillRect(-r,-r,2*r,2*r);ctx.restore();
    }
    ctx.restore();
  }
  // Stable seeds let the same grains travel outward and gradually fade between cycles.
  const grains=[];
  let randomState=1248731, dustClock=1.8;
  function grainRandom(){randomState=(Math.imul(randomState,1664525)+1013904223)>>>0;return randomState/4294967296;}
  for(let i=0;i<17000;i++){
    const y=grainRandom()*2-1;
    grains.push({y,eq:Math.sqrt(1-y*y),a:grainRandom()*TAU,phase:grainRandom(),rate:.12+grainRandom()*.17,
      brightness:.4+grainRandom()*.6,size:.44+grainRandom()*.72,group:i%11});
  }
  // The original four emissions surround a persistent spherical core. Both renderers use the same seeds and positions.
  const grainPositions=new Float32Array(grains.length*10);
  const releaseOrigins=new Float32Array(grains.length*3);
  const releaseCycle=new Int32Array(grains.length);
  let emissionMode='';
  function shapeGrains(mode,t,reach,count){
    if(mode!==emissionMode){releaseCycle.fill(-1);emissionMode=mode;}
    const cp=Math.cos(moonPose.pitch),sp=Math.sin(moonPose.pitch);
    for(let i=0;i<count;i++){
      const g=grains[i],k=i*10,emitted=i%10>=6 && reach>0;
      let y=g.y,x=g.eq*Math.sin(g.a),z=g.eq*Math.cos(g.a),dx=0,dy=0,fade=-1;
      const radius=emitted?1:.92+.08*g.phase;
      if(emitted){
        let clock=t*g.rate+g.phase;
        if(mode==='pulse')clock=t*.31+g.group%3/3+g.phase*.055;
        if(mode==='clusters')clock=t*(.16+g.group%3*.025)+g.group/11+g.phase*.14;
        const cycle=Math.floor(clock),phase=clock-cycle,j=i*3;
        if(releaseCycle[i]!==cycle){
          let angle=g.a;
          if(mode==='spiral'){angle=g.group%3*TAU/3+g.y*3.6+(g.phase-.5)*.48;}
          if(mode==='clusters'){angle=g.group*GOLDEN+Math.sin(g.a)*.17;y=clamp(Math.sin(g.group*2.69)*.72+g.y*.16,-.98,.98);}
          const eq=Math.sqrt(1-y*y),a=angle+moonPose.yaw,nz=eq*Math.cos(a);
          releaseOrigins[j]=eq*Math.sin(a);releaseOrigins[j+1]=cp*y-sp*nz;releaseOrigins[j+2]=sp*y+cp*nz;releaseCycle[i]=cycle;
        }
        x=releaseOrigins[j];y=releaseOrigins[j+1];z=releaseOrigins[j+2];
        // Freeze the release point in view space. Rotation can move the emitter, never the released dust.
        dx=reach*(mode==='clusters'?.86:.72)*phase*(.42+.58*phase);
        dy=-dx*grainField.slope(-y,mode==='clusters'?g.group/11:g.phase,phase);
        fade=smooth(clamp(phase/.10,0,1))*smooth(clamp((1-phase)/.35,0,1))*.74;
      }
      grainPositions[k]=x*radius+dx;grainPositions[k+1]=y*radius+dy;grainPositions[k+2]=z*radius;
      grainPositions[k+3]=x;grainPositions[k+4]=y;grainPositions[k+5]=z;
      grainPositions[k+6]=g.phase;grainPositions[k+7]=(g.rate-.12)/.17;grainPositions[k+8]=(g.brightness-.4)/.6;grainPositions[k+9]=fade;
    }
    return grainPositions.subarray(0,count*10);
  }
  let drawGpuGrains;
  function initMoonGrains(){
  const surface=document.createElement('canvas'),gl=surface.getContext('webgl',{alpha:true,antialias:false,depth:false});
  if(!gl)return null;
  const vertex=`
    precision highp float;
    attribute vec3 home,normal;attribute vec4 seed;
    uniform vec2 viewport,centre;uniform vec4 sizes;uniform vec4 pose;uniform vec4 flow;
    varying vec2 ink; varying highp vec2 pixelCentre; varying highp float diameter;
    ${grainField.grainGL}
    void main(){
      float cs=cos(pose.x),sn=sin(pose.x);
      vec3 pos=vec3(cs*home.x+sn*home.z,home.y,-sn*home.x+cs*home.z);
      vec3 n=vec3(cs*normal.x+sn*normal.z,normal.y,-sn*normal.x+cs*normal.z);
      pos.yz=mat2(pose.z,pose.y,-pose.y,pose.z)*pos.yz;
      n.yz=mat2(pose.z,pose.y,-pose.y,pose.z)*n.yz;
      vec2 xy=vec2(pos.x,-pos.y);
      if(seed.w>=0.){xy=vec2(home.x,-home.y);n=normal;}
      vec3 d=seed.w>=0.?vec3(0.,0.,1.):localDrift(xy,seed.xyz,flow.x,flow.y);
      vec2 p=centre+sizes.x*xy+sizes.y*d.xy;
      gl_Position=vec4(p.x*2./viewport.x-1.,1.-p.y*2./viewport.y,0.,1.);
      diameter=clamp((.96+.75*seed.y)*sizes.z*clamp(sqrt(sizes.y/320.),.80,2.6),1.,6.)*flow.z;
      gl_PointSize=ceil(2.*max(.83,diameter*.61)+2.);
      pixelCentre=vec2(p.x,viewport.y-p.y)*sizes.zw;
      float front=seed.w<0.?smoothstep(-.025,.08,n.z):seed.w*(.40+.60*smoothstep(-.8,.8,n.z));
      ink=vec2(.27+1.26*max(0.,dot(n,normalize(vec3(-.62,.52,.62)))),front*(.64+.36*seed.z)*d.z*pose.w);
    }`;
  const fragment=`precision highp float;varying vec2 ink;varying highp vec2 pixelCentre;varying highp float diameter;
    ${grainField.coverageGL}
    void main(){float coverage=grainCoverage(gl_FragCoord.xy-pixelCentre,diameter);
    gl_FragColor=vec4(vec3(.99,.955,.89)*ink.x*1.30,coverage*ink.y);
  }`;
  const p=gl.createProgram();
  for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(p,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));gl.useProgram(p);
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,grainPositions.byteLength,gl.DYNAMIC_DRAW);
  for(const [key,n,offset] of [['home',3,0],['normal',3,12],['seed',4,24]]){
    const loc=gl.getAttribLocation(p,key);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,n,gl.FLOAT,false,40,offset);
  }
  const u=Object.fromEntries(['viewport','centre','sizes','pose','flow'].map(k=>[k,gl.getUniformLocation(p,k)]));
  gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  return (field,opts,model,count)=>{
    if(gl.isContextLost())return false;
    const r=planet.r,power=field.power*opts.scatter/100*.35;
    gl.bufferSubData(gl.ARRAY_BUFFER,0,model);
    const tail=Math.ceil(field.radius*power*.54), margin=Math.ceil(r*(1+.83*opts.scatter/100))+5, top=margin+Math.ceil(tail*.20);
    const w=margin*2+tail,h=margin+top,scale=Math.min(field.dpr,2,2048/Math.max(w,h));
    const pw=Math.ceil(w*scale),ph=Math.ceil(h*scale);
    if(surface.width!==pw||surface.height!==ph){surface.width=pw;surface.height=ph;}
    gl.viewport(0,0,pw,ph);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(u.viewport,w,h);gl.uniform2f(u.centre,margin,top);gl.uniform4f(u.sizes,r,field.radius,pw/w,ph/h);
    gl.uniform4f(u.pose,moonPose.yaw,Math.sin(moonPose.pitch),Math.cos(moonPose.pitch),planet.alpha);
    gl.uniform4f(u.flow,dustClock,power,opts.size/100,0);
    gl.drawArrays(gl.POINTS,0,count);ctx.drawImage(surface,planet.x-margin,planet.y-top,w,h);return true;
  };
}
  function drawDriftingMoon(){
  const cfg=tuning.styles.particles,mode=cfg.choice;
  const opts=tuning.matchGrain?{...cfg.profiles[mode],size:100}:cfg.profiles[mode];
  const r=planet.r, field=window.GP.grainScene(), scale=grainField.zoomScale(field.radius);
  const count=Math.min(grains.length,Math.round(grains.length*opts.amount/100*field.density)),power=field.power*opts.scatter/100*.35;
  const model=shapeGrains(mode,dustClock,opts.scatter/100*field.power,count);
  if(drawGpuGrains===undefined){try{drawGpuGrains=initMoonGrains();}catch(error){console.warn('卫星粒子使用兼容绘制',error);drawGpuGrains=null;}}
  if(drawGpuGrains && drawGpuGrains(field,opts,model,count))return;
  const output=[0,0,1],cp=Math.cos(moonPose.pitch),sp=Math.sin(moonPose.pitch),cs=Math.cos(scene.spin),sn=Math.sin(scene.spin);
  ctx.save();
  for(let i=0;i<count;i++){
    const k=i*10,a=model[k],b=model[k+1],c=model[k+2],z0=-sn*a+cs*c;
    let x=cs*a+sn*c,y=cp*b-sp*z0;
    let nx=cs*model[k+3]+sn*model[k+5],nz0=-sn*model[k+3]+cs*model[k+5],ny=cp*model[k+4]-sp*nz0,nz=sp*model[k+4]+cp*nz0;
    if(model[k+9]>=0){x=a;y=b;nx=model[k+3];ny=model[k+4];nz=model[k+5];}
    const fade=model[k+9],front=fade<0?clamp((nz+.025)/.105,0,1):fade*(.40+.60*clamp((nz+.8)/1.6,0,1));
    if(front===0)continue;
    if(fade>=0){output[0]=0;output[1]=0;output[2]=1;}else grainField.drift(x,-y,model[k+6],model[k+7],model[k+8],dustClock,power,output);
    ctx.globalAlpha=planet.alpha*front*(.64+.36*model[k+8])*output[2];
    const size=clamp((.96+.75*model[k+7])*scale,1/field.dpr,6/field.dpr)*opts.size/100;
    grainField.dot(ctx,planet.x+r*x+field.radius*output[0],planet.y-r*y+field.radius*output[1],size,.27+1.26*Math.max(0,-.62*nx+.52*ny+.62*nz));
  }
  ctx.restore();
}

  function drawSpinAxis(){
    if(!axis[currentStyle] || expanded)return;
    const r=planet.r,x=planet.x,y=planet.y,p=moonPose.pitch,c=Math.cos(p),s=Math.sin(p);
    ctx.save();ctx.lineWidth=.8;ctx.strokeStyle='rgba(174,204,219,.67)';ctx.fillStyle='#c1dce8';
    // The axis stays fixed as a surface meridian rotates around it.
    ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(x,y+1.24*r*c);ctx.lineTo(x,y-1.24*r*c);ctx.stroke();
    ctx.setLineDash([]);ctx.beginPath();ctx.arc(x,y-1.24*r*c,1.8,0,TAU);ctx.fill();
    const a=moonPose.yaw+.40;let drawing=false;ctx.strokeStyle='rgba(179,211,226,.45)';ctx.beginPath();
    for(let i=0;i<=32;i++){
      const lat=-1.32+2.64*i/32,eq=Math.cos(lat),py=Math.sin(lat)*c-eq*Math.cos(a)*s,z=Math.sin(lat)*s+eq*Math.cos(a)*c;
      if(z<=0){drawing=false;continue;}
      const px=x+eq*Math.sin(a)*r,sy=y-py*r;
      if(drawing)ctx.lineTo(px,sy);else ctx.moveTo(px,sy);drawing=true;
    }
    ctx.stroke();
    if(Math.cos(a)*c>0){ctx.beginPath();ctx.arc(x+r*Math.sin(a),y+r*Math.cos(a)*s,1.65,0,TAU);ctx.fill();}
    ctx.restore();
  }
  function drawPlanet() {
    ctx.save();
    drawCarouselGuide(false);
    drawCards(false);
    drawSphereOccluder();
    if (currentStyle === 'flat') {
      drawParticleSphere();
    } else {
      if (currentStyle === 'crystal') drawCrystalMoon();
      else drawDriftingMoon();
      if(currentStyle!=='crystal' || expanded || planetHit.matches(':hover,:focus-visible')){ctx.save();drawNamePass(true);ctx.restore();}
    }
    drawSpinAxis();
    drawCarouselGuide(true);
    drawCards(true);
    ctx.restore();
    if (artworks.length && planetHit.matches(':hover,:focus-visible')) drawLabel();
  }

  let ringMode=true, ringSeed=73129, ringFrame=0;
  const ringFields={
    count:['碎晶数量',0,80,38,1,'颗'],size:['碎晶大小',40,220,100,1,'%'],
    radius:['轨道半径',110,220,131,1,'%'],width:['轨道宽度',0,65,25,1,'%'],
    height:['上下散布',0,40,9,1,'%'],tilt:['环面倾角',0,75,17.2,.1,'°'],speed:['公转速度',0,250,100,1,'%'],spinScale:['碎晶自转速度',0,250,100,1,'%']
  };
  const ringParams=Object.fromEntries(Object.entries(ringFields).map(([k,v])=>[k,v[3]]));
  try {
    const settings=JSON.parse(window.planetPreferences.getItem('xilanPlanets.crystal.shards'))||{};
    ringMode=settings.ring!==false;
    if(Number.isInteger(settings.seed))ringSeed=settings.seed;
    for(const [k,[,min,max,,step]] of Object.entries(ringFields)){
      const v=settings.params?.[k];
      if(Number.isFinite(v))ringParams[k]=clamp(Math.round(v/step)*step,min,max);
    }
  } catch {}
  function mountShardControls(doc,panel){
    for(const [key,[name,min,max,,step,unit]] of Object.entries(ringFields)){
      const row=doc.createElement('label');
      row.className='moon-slider';
      row.innerHTML='<span></span><input type="range"><output></output>';
      row.firstChild.textContent=name;
      const slider=row.querySelector('input');
      slider.setAttribute('aria-label',name);
      if(key==='count')ringParams.count=shards.length;
      Object.assign(slider,{min,max:key==='count'?Math.max(max,shards.length):max,step,value:ringParams[key]});
      slider.dataset.ringField=key;
      row.lastChild.value=slider.value+unit;
      slider.oninput=()=>{
        const old=ringParams[key];
        ringParams[key]=slider.valueAsNumber;
        row.lastChild.value=slider.value+unit;
        if(key==='count'){
          while(shards.length<ringParams.count){
            const id=nextId++,seed=crypto.getRandomValues(new Uint32Array(1))[0];
            const shard=createShards(seed)[0];
            Object.assign(shard,shardTraits(seed,id),{id,index:id,angle:Math.random()*TAU,tint:pickColour()});
            shards.push(shard);
          }
          shards.length=ringParams.count;
          selectItem(byId()?.id);
        }else{
          for(const shard of shards){
            if(key==='size')shard.size=clamp(shard.size*ringParams.size/old,.005,.2);
            if(key==='radius')shard.radius+=(ringParams.radius-old)/100;
            if(key==='width'){
              shard.widthFactor??=old?(shard.radius*100-ringParams.radius)/old:shard.variation[0];
              shard.radius=(ringParams.radius+shard.widthFactor*ringParams.width)/100;
            }
            if(key==='height'){
              shard.heightFactor??=old?shard.height*100/old:shard.variation[1]-.5;
              shard.height=shard.heightFactor*ringParams.height/100;
            }
          }
          if(key==='size')selectItem(selectedCrystal);
        }
        saveCollection();
        saveRing();
      };
      panel.append(row);
    }
  }
  function studioShards(){
    return createShards(ringSeed).slice(0,ringParams.count).map((shard,i)=>Object.assign(shard,{
      id:i+1,tint:earthColours[(i*17+ringSeed)%earthColours.length]
    }));
  }
  function saveRing(){
    try{window.planetPreferences.setItem('xilanPlanets.crystal.shards',JSON.stringify({ring:ringMode,seed:ringSeed,params:ringParams}));}catch{}
  }
  function createShards(seed){
    let state=seed>>>0;
    const rand=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
    return Array.from({length:Math.max(1,ringParams.count)},(_,i)=>({
      angle:TAU*(i+.85*rand())/ringParams.count, radius:(ringParams.radius+ringParams.width*rand())/100, height:(rand()-.5)*ringParams.height/100,
      size:(.013+.041*rand()**1.8)*ringParams.size/100, yaw:TAU*rand(), pitch:(rand()-.5)*2.4,
      speed:.55+rand(), phaseRate:.94+.12*rand(), image:null, stamp:'', index:i,...shardTraits(seed,i)
    }));
  }
  function shardTraits(seed,index){
    let state=(seed^Math.imul(index+1,0x85ebca6b))>>>0;
    const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};
    const z=2*random()-1,phi=TAU*random(),r=Math.sqrt(1-z*z);
    const axis=[r*Math.cos(phi),r*Math.sin(phi),z];
    const rate=(4+23*random()**1.4)*(random()<.5?-1:1)*Math.PI/180;
    return {axis,rate,phase:TAU*random(),habit:Math.floor(random()*6),variation:Array.from({length:8},random)};
  }
  function shardBasis(shard,time){
    const [x,y,z]=shard.axis,angle=shard.phase+time*shard.rate;
    const c=Math.cos(angle),s=Math.sin(angle),t=1-c;
    return [c+x*x*t,x*y*t-z*s,x*z*t+y*s,
      x*y*t+z*s,c+y*y*t,y*z*t-x*s,
      x*z*t-y*s,y*z*t+x*s,c+z*z*t];
  }
  function shardMesh(shard,choice){
    const shapeKey=choice+'/'+shard.size;
    if(shard.shapeChoice===shapeKey)return shard.mesh;
    const v=shard.variation,points=[];
    const add=(x,y,z)=>points.push([x,y,z]);
    const ring=(sides,y,rx,rz,dx=0)=>{
      for(let i=0;i<sides;i++){const a=TAU*i/sides;add(dx+rx*Math.cos(a),y,rz*Math.sin(a));}
    };
    switch(shard.habit){
      case 0: // Octahedral cleavage with an off-centre termination.
        ring(4,0,.88,.65+.3*v[0]);add(.22*v[1],.67+.42*v[2],0);add(-.14,-.79,.17);break;
      case 1: // Oblique cleavage block.
        for(const y of [-.55,.55])for(const x of [-.68,.68])for(const z of [-.50,.50])add(x+.60*y+.28*z,y+.22*z,z);
        break;
      case 2: // Broad, thick truncated crystal.
        ring(6,-.49,.82,.76);ring(5,.49+.10*v[0],.71,.65,.08);break;
      case 3: // Blocky fracture with offset facets and a broken crown.
        ring(5,-.63,.64,.63,-.08);ring(5,.18,.82,.73,.04);
        add(-.36,.73,.24);add(.39,.60,-.31);break;
      case 4: // Asymmetric wedge with one large fracture plane.
        add(-.93,-.55,-.47);add(.83,-.49,-.45);add(-.54,.72,-.36);
        add(-.70,-.42,.54);add(.76,-.46,.12);add(-.40,.56,.17);break;
      default: // Broken hexagonal quartz tip.
        ring(6,-.57,.60,.47);ring(6,.27,.52,.48,.08);add(.18+.17*v[2],1,.05);break;
    }
    // Affine variation preserves planar cleavage. Truncate one corner per stone.
    const tip=Math.floor(v[3]*points.length),removed=points.splice(tip,1)[0];
    const cut=({emerald:.10,brilliant:.19,rose:.26,drop:.32}[choice]||.18)*(.65+.70*v[4]);
    const corners=points.slice();
    for(const other of corners)points.push(removed.map((x,i)=>x+(other[i]-x)*cut));
    const mean=[];
    // Recenter using the original solid, independent of fracture sampling density.
    for(let k=0;k<3;k++)mean[k]=(removed[k]+corners.reduce((sum,p)=>sum+p[k],0))/(corners.length+1);
    const vertices=points.map(p=>vec((p[0]-mean[0])*(.8+.45*v[5])+.19*(p[1]-mean[1])*(v[1]-.5),
      (p[1]-mean[1])*(.83+.36*v[6]),(p[2]-mean[2])*(.78+.47*v[7])));
    const radius=Math.max(...vertices.map(p=>Math.hypot(p.x,p.y,p.z)));
    for(const p of vertices){p.x/=radius;p.y/=radius;p.z/=radius;}
    // The hull encloses this core, guaranteeing breadth even edge-on.
    for(const x of [-.45,.45])for(const y of [-.45,.45])for(const z of [-.45,.45])vertices.push(vec(x,y,z));
    // A larger body encloses a progressively rounder core, in object space.
    const t=clamp((shard.size-.010)/.19,0,1), regularity=(1-Math.exp(-3.8*t))/(1-Math.exp(-3.8));
    if(regularity>0){
      const core=.44+.56*regularity;
      for(let i=0;i<42;i++){
        const y=1-2*(i+.5)/42, r=Math.sqrt(1-y*y), a=i*GOLDEN;
        const q=vec(core*r*Math.cos(a),core*y,core*r*Math.sin(a));
        if(Math.max(Math.abs(q.x),Math.abs(q.y),Math.abs(q.z))>.45)vertices.push(q);
      }
    }
    const planes=[],faces=[],seen=new Set(),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
    const sub=(a,b)=>vec(a.x-b.x,a.y-b.y,a.z-b.z);
    const cross=(a,b)=>vec(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
    // Every supporting plane is one physical facet for both renderers.
    for(let i=0;i<vertices.length;i++)for(let j=i+1;j<vertices.length;j++)for(let k=j+1;k<vertices.length;k++){
      const a=vertices[i],n=cross(sub(vertices[j],a),sub(vertices[k],a));
      const len=Math.hypot(n.x,n.y,n.z)*Math.sign(dot(n,a));if(Math.abs(len)<1e-7)continue;
      n.x/=len;n.y/=len;n.z/=len;const distance=dot(n,a);
      if(vertices.some(p=>dot(n,p)>distance+1e-6))continue;
      const key=[n.x,n.y,n.z,distance].map(x=>Math.round(x*1e5)).join('/');
      if(seen.has(key))continue;seen.add(key);
      const coplanar=vertices.filter(p=>Math.abs(dot(n,p)-distance)<1e-6);
      const u=sub(vertices[j],a),w=cross(n,u);
      // Monotone hull removes interior points produced by truncation.
      const coords=coplanar.map(p=>({p,x:dot(p,u),y:dot(p,w)})).sort((a,b)=>a.x-b.x||a.y-b.y);
      function chain(list){
        const out=[];
        for(const c of list){
          while(out.length>1){
            const a=out[out.length-2],b=out[out.length-1];
            if((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)>1e-12)break;
            out.pop();
          }
          out.push(c);
        }
        return out.slice(0,-1);
      }
      faces.push({n,vertices:chain(coords).concat(chain(coords.reverse())).map(c=>c.p)});
      planes.push(n.x,n.y,n.z,distance);
    }
    shard.shapeChoice=shapeKey;return shard.mesh={planes:new Float32Array(planes),faces,smooth:false};
  }
  const singleCrystal=shardTraits(73129,0);
  let shards=createShards(ringSeed),ringAngle=0,shardTime=0;
  const habitNames=['八面晶','斜方晶块','厚台晶','崩角晶块','楔形断块','六棱断尖'];
  const crystalHits=[];
  const sceneKey='xilanPlanets.crystal.curated.v1';
  let selectedCrystal=null, nextId=1, azimuth=0,elevation=0, docPanel=null;
  let ringRotation=[0,0,0,1];
  let earthColours=[],saveNote, deleted=null,ringGesture=null;
  let spinPlaying=!matchMedia('(prefers-reduced-motion: reduce)').matches;
  let orbitPlaying=!matchMedia('(prefers-reduced-motion: reduce)').matches,orbitPhase=0,orbitRate=8,holdingRing=false;
  const byId=()=>shards.find(s=>s.id===selectedCrystal);
  function serializeShard(s){
    const {mesh,image,stamp,shapeChoice,glint,...data}=s;return data;
  }
  function saveCollection(){
    try{
      window.planetPreferences.setItem(sceneKey,JSON.stringify({items:shards.map(serializeShard),selectedCrystal,nextId,azimuth,elevation,ringRotation,spinPlaying,orbitPlaying,orbitPhase,orbitRate}));
      saveNote.textContent=integratedEditor?'已记入草稿':'已保存到本机';
    }catch{saveNote.textContent='浏览器未能保存本次修改';}
  }
  function pickColour(previous){
    const pool=earthColours.filter(c=>c!==previous);return pool[Math.floor(Math.random()*pool.length)]||earthColours[0];
  }
  function selectItem(id){
    selectedCrystal=id??null;const item=byId(),select=docPanel.querySelector('#collection');
    if(integratedEditor){
      const count=panel?.querySelector('[data-ring-field=count]');
      if(count){
        count.max=Math.max(Number(count.max),shards.length);
        count.value=shards.length;
        count.nextElementSibling.value=shards.length+'颗';
      }
      ringParams.count=shards.length;
    }
    const label=s=>'#'+String(s.id).padStart(2,'0')+' · '+habitNames[s.habit];
    select.replaceChildren(new Option('选择水晶（'+shards.length+' 颗）',''),...shards.map(s=>new Option(label(s),s.id)));
    select.value=item?String(item.id):'';
    docPanel.querySelector('fieldset').disabled=!item;
    docPanel.querySelector('#recover').hidden=!deleted;
    if(item){
      docPanel.querySelector('#crystalColor').value=item.tint;
      for(const [k,val] of Object.entries({size:item.size*100,rate:item.rate*180/Math.PI,angle:item.angle*180/Math.PI%360,axisTilt:Math.asin(Math.max(-1,Math.min(1,item.axis[2])))*180/Math.PI,axisBearing:(Math.atan2(item.axis[1],item.axis[0])*180/Math.PI+360)%360})){
        for(const input of docPanel.querySelectorAll('[data-field="'+k+'"]'))input.value=val.toFixed(1);
      }
    }
  }
  function positionOnRing(s,m){
    const a=s.angle+azimuth+orbitPhase,r=m.R*s.radius;
    const x=r*Math.cos(a),z=r*Math.sin(a),tilt=ringParams.tilt*Math.PI/180+elevation;
    const h=-s.height*m.R,y=-z*Math.sin(tilt)+h*Math.cos(tilt),depth=z*Math.cos(tilt)+h*Math.sin(tilt);
    const roll=m.W<m.H?-.92:-.12;
    const u=x*Math.cos(roll)+y*Math.sin(roll),v=y*Math.cos(roll)-x*Math.sin(roll);
    const [a1,b,c,w]=ringRotation;
    const tx=2*(b*depth-c*v),ty=2*(c*u-a1*depth),tz=2*(a1*v-b*u);
    const X=u+w*tx+b*tz-c*ty,Y=v+w*ty+c*tx-a1*tz,Z=depth+w*tz+a1*ty-b*tx;
    const k=5.4*m.R/(5.4*m.R-Z);
    return {x:m.cx+k*X,y:m.cy-k*Y,z:Z,scale:k};
  }
  // Intersect the screen ray with the sphere swept out by the grabbed shard.
  // Both intersections are visible outside the Earth. Keep the initial branch.
  function grabVector(x,y,m,radius,near){
    const u=(x-m.cx)/m.R,v=(m.cy-y)/m.R,d=5.4;
    const A=u*u+v*v+d*d;
    const root=Math.sqrt(Math.max(0,d**4-A*(d*d-radius*radius)));
    const t=(d*d+(near?-root:root))/A;
    const X=t*u,Y=t*v,Z=d*(1-t),length=Math.hypot(X,Y,Z);
    return [X/length,Y/length,Z/length];
  }
  function rotateFromGrab(from,to,initial){
    const [x,y,z]=from,[u,v,w]=to;
    let a=y*w-z*v,b=z*u-x*w,c=x*v-y*u,d=1+x*u+y*v+z*w;
    if(Math.hypot(a,b,c,d)<1e-8){
      if(Math.abs(x)<.8){a=0;b=z;c=-y;}else{a=-z;b=0;c=x;}
      d=0;
    }
    const [i,j,k,l]=initial;
    const q=[d*i+a*l+b*k-c*j,d*j+b*l+c*i-a*k,d*k+c*l+a*j-b*i,d*l-a*i-b*j-c*k];
    const length=Math.hypot(...q);
    return q.map(n=>n/length);
  }
  function installEditor(doc){
    ringMode=true;
    const gp=doc.defaultView.GP,base=gp.satelliteMaterial().palette;
    earthColours=[...new Set(gp.C.flatMap((c,i)=>c.unclaimed?[]:[gp.S.fills[i]||base[c.colorIdx%base.length]]))].filter(c=>/^#[0-9a-f]{6}$/i.test(c));
    if(studio){shards=studioShards();nextId=shards.length+1;}
    else shards.forEach(s=>{s.id=nextId++;s.tint=pickColour();});
    function loadScene(){try{
      const saved=JSON.parse(window.planetPreferences.getItem(sceneKey));
      if(saved && Array.isArray(saved.items)){
        shards=saved.items.map(s=>({...s,stamp:'',image:null}));nextId=Math.max(saved.nextId||1,...shards.map(s=>s.id+1));
        if(typeof saved.spinPlaying==='boolean')spinPlaying=saved.spinPlaying;if(typeof saved.orbitPlaying==='boolean')orbitPlaying=saved.orbitPlaying;
        if(Number.isFinite(saved.orbitPhase))orbitPhase=saved.orbitPhase;
        if(Number.isFinite(saved.orbitRate))orbitRate=Math.max(1,Math.min(24,saved.orbitRate));
        selectedCrystal=saved.selectedCrystal;azimuth=saved.azimuth||0;elevation=saved.elevation||0;
        const q=saved.ringRotation;
        if(Array.isArray(q) && q.length===4 && q.every(Number.isFinite) && Math.hypot(...q)>1e-8)
          ringRotation=q.map(n=>n/Math.hypot(...q));
      }
    }catch{}
    }
    loadScene();
    if(!crystalEditor && !integratedEditor){if(!studio)window.addEventListener('storage',e=>{if(e.key===sceneKey)loadScene();});return;}
    if(!integratedEditor){
    const css=document.createElement('style');css.textContent=`
    #crystalView{width:calc(100% - 290px)}
    body.show-crystal > #atelier{visibility:visible!important}
    #atelier{position:fixed;inset:0 0 0 auto;z-index:76;width:290px;box-sizing:border-box;overflow:auto;background:#101922;color:#e6eff7;padding:22px 16px;font:14px/1.5 system-ui;border-left:1px solid #486071}
    #atelier h1{font-size:21px;margin:0 0 5px} #atelier p,#atelier output{color:#aac3d2;font-size:12px}
    #atelier fieldset{border:0;border-top:1px solid #364955;margin:16px 0;padding:12px 0} #atelier fieldset:disabled{opacity:.46}
    #atelier select,#atelier button,#atelier input[type=number]{background:#243642;color:#edf4fa;border:1px solid #526978;border-radius:7px;padding:6px;font:inherit}
    #atelier select{width:100%;margin:10px 0} #atelier button{cursor:pointer;margin:3px 4px 3px 0}
    #atelier .pair{display:grid;grid-template-columns:1fr 72px;gap:8px;margin:4px 0 12px}
    #atelier input{accent-color:#93d2e8;min-width:0} #atelier input[type=color]{vertical-align:middle}
    @media(max-width:700px){#crystalView{width:100%;height:60dvh}#atelier{inset:60dvh 0 0;width:auto;padding:10px 15px;border:0;border-top:1px solid #486071}#atelier h1{font-size:17px}}
    `;document.head.append(css);
    const style=doc.createElement('style');style.textContent='#settingsTools,#viewTools,#dock{visibility:hidden!important;pointer-events:none!important}.edge-handle,#materialPanel,#orbitGalleryHits,#crystalRingTools{display:none!important}';doc.head.append(style);
    }
    docPanel=doc.createElement('section');docPanel.id='atelier';
    if(!integratedEditor)document.body.append(docPanel);
    docPanel.innerHTML='<h1>碎晶环工作台</h1><p>拖动旋转星环，轻点选中水晶。</p><button id="add">＋ 随机加入</button><button id="playOrbit">暂停公转</button><button id="playSpin" aria-pressed="true">播放自转</button><button id="recover" hidden>撤回删除</button><label style="display:block;margin-top:10px">公转速度 <input id="orbitSpeed" type="range" min="1" max="24" aria-label="公转速度"><span id="orbitReading"></span></label><select id="collection" aria-label="环上的水晶"></select><fieldset><label>晶体颜色 <input id="crystalColor" type="color"></label> <button id="recolor">从星球抽色</button><div id="params"></div><button id="remove">删除这颗</button></fieldset><output></output>';
    if(integratedEditor){
      docPanel.querySelector('h1').remove();
      docPanel.querySelector('fieldset').insertAdjacentHTML('afterbegin','<legend>当前碎晶</legend>');
    }
    saveNote=docPanel.querySelector('output');
    for(const [key,name,min,max] of [['size','大小（球半径 %）',.5,20],['rate','自转速度（°/秒）',-90,90],['angle','轨道位置（°）',0,360],['axisTilt','转轴仰角（°）',-90,90],['axisBearing','转轴方位（°）',0,360]]){
      const label=document.createElement('label');label.textContent=name;const pair=document.createElement('span');pair.className='pair';label.append(pair);
      for(const type of ['range','number']){
        const input=document.createElement('input');Object.assign(input,{type,min,max,step:.1});input.dataset.field=key;input.setAttribute('aria-label',name);pair.append(input);
        input.oninput=()=>{const v=input.valueAsNumber,s=byId();if(!s||!Number.isFinite(v)||v<min||v>max)return;
          if(key==='rate'){const rate=v*Math.PI/180;s.phase+=(s.rate-rate)*shardTime;s.rate=rate;}
          if(key==='size')s.size=v/100;if(key==='angle')s.angle=v*Math.PI/180;
          for(const sibling of pair.children)if(sibling!==input)sibling.value=v;
          if(key==='axisTilt'||key==='axisBearing'){
            const tilt=key==='axisTilt'?v*Math.PI/180:Math.asin(s.axis[2]);
            const bearing=key==='axisBearing'?v*Math.PI/180:Math.atan2(s.axis[1],s.axis[0]);
            s.axis=[Math.cos(tilt)*Math.cos(bearing),Math.cos(tilt)*Math.sin(bearing),Math.sin(tilt)];
          }
          s.stamp='';saveCollection();};
        input.onblur=()=>selectItem(selectedCrystal);
      }
      docPanel.querySelector('#params').append(label);
    }
    const button=id=>docPanel.querySelector('#'+id);
    function syncOrbit(){
      button('playOrbit').textContent=orbitPlaying?'暂停公转':'播放公转';
      button('playOrbit').setAttribute('aria-pressed',String(orbitPlaying));
      button('orbitSpeed').value=orbitRate;button('orbitReading').textContent=orbitRate+'°/秒';
    }
    syncOrbit();button('playOrbit').onclick=()=>{orbitPlaying=!orbitPlaying;syncOrbit();saveCollection();};
    button('orbitSpeed').oninput=e=>{orbitRate=e.target.valueAsNumber;syncOrbit();saveCollection();};
    function syncSpin(){button('playSpin').textContent=spinPlaying?'暂停自转':'播放自转';button('playSpin').setAttribute('aria-pressed',String(spinPlaying));}
    syncSpin();button('playSpin').onclick=()=>{spinPlaying=!spinPlaying;syncSpin();saveCollection();};
    button('collection').onchange=e=>{selectItem(Number(e.target.value));saveCollection();};
    button('add').onclick=()=>{
      const seed=crypto.getRandomValues(new Uint32Array(1))[0],id=nextId++,s=createShards(seed)[0];
      Object.assign(s,{...shardTraits(seed,id),id,index:id,angle:((Math.PI/2-azimuth+(Math.random()-.5)*.75)%TAU+TAU)%TAU,size:.035+.027*Math.random(),tint:pickColour()});
      // Start each addition in the clearest visible gap, including in a tilted view.
      const m=earthMetrics;
      if(m){
        const others=shards.map(other=>({p:positionOnRing(other,m),size:other.size}));
        const start=s.angle;let best=-Infinity,bestAngle=start;
        for(let i=0;i<144;i++){
          s.angle=(start+i*TAU/144)%TAU;
          const p=positionOnRing(s,m),r=s.size*m.R*p.scale;
          if(p.z<0 && Math.hypot(p.x-m.cx,p.y-m.cy)<m.R+r)continue;
          let clearance=Math.min(p.x,m.W-p.x,p.y,m.H-p.y)-r;
          for(const other of others){
            if(other.p.z<0 && Math.hypot(other.p.x-m.cx,other.p.y-m.cy)+other.size*m.R*other.p.scale<m.R)continue;
            clearance=Math.min(clearance,Math.hypot(other.p.x-p.x,other.p.y-p.y)-r-other.size*m.R*other.p.scale);
          }
          if(clearance>best){best=clearance;bestAngle=s.angle;}
        }
        s.angle=bestAngle;
      }
      shards.push(s);selectItem(id);saveCollection();
    };
    button('remove').onclick=()=>{const index=shards.indexOf(byId());if(index<0)return;deleted={index,item:shards.splice(index,1)[0]};selectItem(shards[Math.min(index,shards.length-1)]?.id);saveCollection();};
    button('recover').onclick=()=>{if(!deleted)return;const {item,index}=deleted;shards.splice(index,0,item);deleted=null;selectItem(item.id);saveCollection();};
    function tint(value){const s=byId();if(!s)return;s.tint=value;s.stamp='';button('crystalColor').value=value;saveCollection();}
    button('recolor').onclick=()=>tint(pickColour(byId()?.tint));button('crystalColor').oninput=e=>tint(e.target.value);
    const overlay=doc.createElement('div');overlay.id='ringGesture';overlay.tabIndex=0;overlay.setAttribute('aria-label','星环旋转与选择');
    overlay.style.cssText='position:fixed;inset:0;z-index:95;touch-action:none;cursor:grab;outline:none';doc.body.append(overlay);
    if(integratedEditor){
      ringGesture=overlay;
      overlay.hidden=true;overlay.style.zIndex='3';
      overlay.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();closeTuning();}};
    }
    let drag=null;
    function pickShard(x,y,m){
        const candidates=crystalHits.slice().reverse();
        function test(h,tolerance){
          if(!h.front && Math.hypot(x-m.cx,y-m.cy)<m.R)return false;
          const d=Math.hypot(x-h.x,y-h.y);if(d>h.side*.75+3)return false;
          const img=h.s.image,k=img.width/h.side,px=Math.floor((x-h.x)*k+img.width/2),py=Math.floor((y-h.y)*k+img.height/2);
          if(px<0||py<0||px>=img.width||py>=img.height)return false;
          const pad=Math.round(k*tolerance),l=Math.max(0,px-pad),t=Math.max(0,py-pad);
          const bytes=img.getContext('2d').getImageData(l,t,Math.min(img.width-l,2*pad+1),Math.min(img.height-t,2*pad+1)).data;
          return bytes.some((a,i)=>i%4===3 && a>55);
        }
        return candidates.find(h=>test(h,0))||candidates.find(h=>test(h,2));
    }
    overlay.onpointerdown=e=>{
      if(drag || e.button!==0 || !earthMetrics)return;
      e.preventDefault();overlay.setPointerCapture(e.pointerId);holdingRing=true;
      const m=earthMetrics,x=e.clientX,y=e.clientY,hit=pickShard(x,y,m);
      const cx=hit?.x??x,cy=hit?.y??y;
      const radius=hit?Math.hypot(hit.s.radius,hit.s.height):
        Math.min(5,Math.max(ringParams.radius/100,1.15*Math.hypot(x-m.cx,y-m.cy)/m.R));
      const near=!hit || hit.z/m.R>=radius*radius/5.4;
      drag={id:e.pointerId,x,y,cx,cy,m,hit,radius,near,rotation:ringRotation,
        from:grabVector(cx,cy,m,radius,near),moved:false};
    };
    function moveGrab(e){
      if(!drag || e.pointerId!==drag.id)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(!drag.moved && Math.hypot(dx,dy)<=4)return;
      drag.moved=true;
      const to=grabVector(drag.cx+dx,drag.cy+dy,drag.m,drag.radius,drag.near);
      ringRotation=rotateFromGrab(drag.from,to,drag.rotation);
    }
    overlay.onpointermove=moveGrab;
    overlay.onpointerup=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      moveGrab(e);
      if(!drag.moved)selectItem(drag.hit?.s.id);
      drag=null;holdingRing=false;saveCollection();
    };
    overlay.onlostpointercapture=overlay.onpointercancel=()=>{drag=null;holdingRing=false;};
    for(const type of ['click','dblclick','wheel','contextmenu'])overlay.addEventListener(type,e=>{e.preventDefault();e.stopPropagation();},{passive:false});
    selectItem(selectedCrystal);
    if(!integratedEditor)saveCollection();
  }
  document.addEventListener('moon-frame-ready',e=>installEditor(e.detail),{once:true});

  let ringPeaks=[],starImage=null,starKey='';
  function drawLensPeaks(target,m){
    const mat=activeGlobe().satelliteMaterial().material;
    if(!mat.flare || !ringPeaks.length)return;
    const extent=mat.flareSize/100,footprint=clamp(Math.min(m.W,m.H)/680,.45,1);
    const scale=target.getTransform().a, key=[extent,footprint,scale].join('/');
    if(key!==starKey){
      starKey=key;starImage=document.createElement('canvas');
      const half=Math.ceil(30*extent*footprint*scale),width=half*2+1;
      starImage.width=starImage.height=width;
      const c=starImage.getContext('2d'),im=c.createImageData(width,width);
      for(let y=0;y<width;y++)for(let x=0;x<width;x++){
        const dx=(x-half)/(footprint*scale),dy=(half-y)/(footprint*scale),r=Math.hypot(dx,dy);
        let value=Math.exp(-r*r/4.5)+.17*Math.exp(-r/3.5);
        for(let i=0;i<3;i++){
          const a=.25+i*Math.PI/3,u=Math.cos(a),v=Math.sin(a),along=Math.abs(dx*u+dy*v),across=Math.abs(-dx*v+dy*u);
          value+=.54*Math.exp(-along/([7,11,4.5][i]*extent)-across/(.48+.012*along/extent));
        }
        const k=(y*width+x)*4;
        im.data[k]=255;im.data[k+1]=249;im.data[k+2]=243;
        im.data[k+3]=255*clamp(value,0,1)*(1-smooth(clamp((r/extent-16)/14,0,1)));
      }
      c.putImageData(im,0,0);
    }
    target.save();target.globalCompositeOperation='lighter';
    const size=starImage.width/scale;
    for(const peak of ringPeaks.sort((a,b)=>b.strength-a.strength).slice(0,3)){
      target.globalAlpha=clamp(peak.strength*mat.flare/100,0,1);
      target.drawImage(starImage,peak.x-size/2,peak.y-size/2,size,size);
    }
    target.restore();
  }
  function drawShardArc(target,front){
    const m=earthMetrics,cfg=tuning.styles.crystal,opts=cfg.profiles[cfg.choice];
    const q=activeGlobe().satelliteQuality();
    const stamp=[cfg.choice,tuning.follow,JSON.stringify(opts),q?.revision,q?.aa,q?.output].join('/');
    const clock=ringAngle;
    const layer=shards.map(s=>({s,p:positionOnRing(s,m)}))
      .filter(({p})=>(p.z>=0)===front).sort((a,b)=>a.p.z-b.p.z);
    const originalPlanet=planet,originalCtx=ctx,yaw=moonPose.yaw,pitch=moonPose.pitch;
    try{
      for(const {s,p} of layer){
        const r=m.R*s.size*p.scale,x=p.x,y=p.y;
        if(x+r<0 || y+r<0 || x-r>m.W || y-r>m.H || (!front && Math.hypot(x-m.cx,y-m.cy)+r<m.R))continue;
        const pixels=Math.max(12,Math.ceil(2*r*(q?.output||1))+4);
        // Reproject every stone on every frame. While dragging, reuse its lit
        // facets between refreshes so texture work does not delay the next pointer sample.
        const resizeTolerance=holdingRing?Math.max(4,pixels*.22):2;
        const refreshPeriod=holdingRing?24:8;
        if(!s.image || s.stamp!==stamp || Math.abs(s.image.width-pixels)>resizeTolerance || (ringFrame+s.index)%refreshPeriod===0){
          s.image ||= document.createElement('canvas');
          s.image.width=s.image.height=pixels;
          ctx=s.image.getContext('2d');const scale=(pixels-2)/(2*r);
          ctx.setTransform(scale,0,0,scale,pixels/2-x*scale,pixels/2-y*scale);
          planet={x,y,z:p.z,r,baseR:m.R*s.size,scale:p.scale,alpha:1,mesh:shardMesh(s,cfg.choice)};
          planet.basis=shardBasis(s,shardTime);planet.tint=s.tint;
          drawCrystalMoon();s.stamp=stamp;s.glint=planet.glint;
        }
        const side=2*r*s.image.width/(s.image.width-2);
        target.drawImage(s.image,x-side/2,y-side/2,side,side);
        crystalHits.push({s,x,y,z:p.z,side,front});
        if((crystalEditor || (integratedEditor && panelOpen)) && s.id===selectedCrystal){target.save();target.strokeStyle='#a8e6ff';target.lineWidth=1.3;target.setLineDash([4,3]);target.beginPath();target.arc(x,y,r+4,0,TAU);target.stroke();target.restore();}
        if(s.glint){
          const gx=x+s.glint.x*r,gy=y+s.glint.y*r;
          if(front || Math.hypot(gx-m.cx,gy-m.cy)>m.R)ringPeaks.push({x:gx,y:gy,strength:s.glint.strength});
        }
      }
    }finally{ctx=originalCtx;planet=originalPlanet;moonPose.yaw=yaw;moonPose.pitch=pitch;}
    if(front)ringFrame++;
  }
  function drawWithContext(target, front) {
    if(usesRing() && currentStyle==='crystal'){drawShardArc(target,front);return;}
    if (!scene) return;
    var previous = ctx;
    ctx = target;
    ctx.save();
    if(usesRing()){
      window.particleOrbit.draw(ctx,front,earthMetrics,planet.orbitRadius,orbitElapsed,orbitPoint,activeGlobe().grainScene().power,pointLabels);
      ctx.globalAlpha=1;
      if(expanded && (planet.z>=0)===front)drawPlanet();
    }else{
      drawOrbit(front);
      if((planet.z>=0)===front)drawPlanet();
    }
    ctx.restore();
    ctx = previous;
  }

  function computeScene(m, elapsed) {
    var baseR = m.R / 6;
    var sideSpace = Math.max(baseR * 2, Math.min(m.cx - baseR - 22, m.W - m.cx - baseR - 22));
    var orbitRadius = Math.max(m.R * 1.18, Math.min(m.R * 1.44, sideSpace * .94));
    var angle = backstage && panelOpen && tuning.pin ? (m.W<m.H?.48:2.58) : .42 + orbitElapsed * .000048;
    var po = orbitPoint(angle, m, orbitRadius);
    planet = {
      x: po.x, y: po.y, z: po.z,
      baseR: baseR,
      r: baseR * po.scale,
      scale: po.scale,
      alpha: .72+.26*smooth(clamp(.5+po.z/(m.R*.55),0,1)),
      orbitRadius: orbitRadius
    };
    if(currentStyle==='crystal' && !usesRing()){
      singleCrystal.size=baseR/m.R;
      planet.mesh=shardMesh(singleCrystal,tuning.styles.crystal.choice);
    }

    var r = planet.r;
    var ringRadius = Math.min(r * 2.35, m.W * .32);
    var ringW = clamp(r * .88, 34, 64);
    var ringH = ringW * 1.34;
    /* 轨道始终跟随球心，只向下偏移少量距离，不再挂在星球外下方。 */
    var down = r * .52;
    var ring = { radius: ringRadius, camera: r * 7, down: down };
    var e = smooth(spread);
    var spin = moonPose.yaw;
    var carousel = elapsed * .00014;
    var out = [];
    var particles = [];
    const flat=tuning.styles.flat, profile=flat.profiles[flat.choice];
    const count=profile.count;
    for (var pi = 0; currentStyle === "flat" && pi < count; pi++) {
      var pp = sphereProject(Math.asin(1-2*(pi+.5)/count), pi*GOLDEN, spin, r);
      pp.accent = pi%19===0;
      particles.push(pp);
    }
    var wires = [];
    for (var wi = 0; currentStyle === "flat" && wi < wireSeeds.length; wi++) {
      if(flat.choice==='dots'||flat.choice==='network')break;
      if(flat.choice==='equator' && wi!==3 || flat.choice==='meridian' && ![7,13,10,16].includes(wi))continue;
      var sourcePath = wireSeeds[wi], wirePath = [];
      for (var wj = 0; wj < sourcePath.length; wj++) {
        var wp = sourcePath[wj];
        wirePath.push(sphereProject(wp.lat, wp.lon, spin, r));
      }
      wires.push(wirePath);
    }

    var names = [];
    for (var ni = 0; ni < nameSeeds.length; ni++) {
      var nameSeed = nameSeeds[ni];
      var nameAngle = nameSeed.lon + spin;
      var nameNormal = rotateX(vec(
        Math.cos(nameSeed.lat) * Math.sin(nameAngle),
        Math.sin(nameSeed.lat),
        Math.cos(nameSeed.lat) * Math.cos(nameAngle)
      ), moonPose.pitch);
      var nameEast = rotateX(vec(Math.cos(nameAngle), 0, -Math.sin(nameAngle)), moonPose.pitch);
      var namePerspective = 4.8 / (4.8 - nameNormal.z);
      var textAngle = Math.atan2(-nameEast.y, nameEast.x);
      /* 名字沿球面切线排布，转到背面时仍保持可读，不倒置。 */
      if (textAngle > Math.PI / 2) textAngle -= Math.PI;
      else if (textAngle < -Math.PI / 2) textAngle += Math.PI;
      names.push({
        name: nameSeed.name,
        teacher: nameSeed.teacher,
        x: planet.x + nameNormal.x * r * namePerspective,
        y: planet.y - nameNormal.y * r * namePerspective,
        z: nameNormal.z,
        angle: textAngle,
        perspective: namePerspective,
        stretch: .35 + Math.min(1, Math.sqrt(nameEast.x * nameEast.x + nameEast.y * nameEast.y)) * .65
      });
    }

    for (var i = 0; i < artworks.length; i++) {
      var lat = Math.asin(1 - 2 * (i + .5) / artworks.length);
      var lon = i * GOLDEN + spin;
      var n = rotateX(vec(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon)), moonPose.pitch);
      var east = rotateX(vec(Math.cos(lon), 0, -Math.sin(lon)), moonPose.pitch);
      var north = rotateX(vec(-Math.sin(lat) * Math.sin(lon), Math.cos(lat), -Math.sin(lat) * Math.cos(lon)), moonPose.pitch);
      var spherePerspective = 4.4 / (4.4 - n.z);
      var atW = r * .62, atH = atW * 1.34;
      var at = {
        x: planet.x + n.x * r * spherePerspective,
        y: planet.y - n.y * r * spherePerspective,
        w: atW,
        h: atH,
        u: vec(east.x * atW * spherePerspective, -east.y * atW * spherePerspective),
        v: vec(north.x * atH * spherePerspective, -north.y * atH * spherePerspective)
      };
      var normalLight = clamp(n.x * -.32 + n.y * .52 + n.z * .79, 0, 1);
      var atAlpha = 0; // 闭合时是纯粒子球，17 张作品只在展开后出现。

      var a = i / artworks.length * TAU + carousel;
      var rp = ringPoint(a, ring);
      var tangent = rotateX(vec(-Math.sin(a), 0, Math.cos(a)), RING_TILT);
      var upright = rotateX(vec(0, 1, 0), RING_TILT);
      var radial = rotateX(vec(Math.cos(a), 0, Math.sin(a)), RING_TILT);
      /* 顶部沿径向往外倾，底部反向内收，让图片包住球体下侧。 */
      var top = vec(
        upright.x * Math.cos(CARD_LEAN) + radial.x * Math.sin(CARD_LEAN),
        upright.y * Math.cos(CARD_LEAN) + radial.y * Math.sin(CARD_LEAN),
        upright.z * Math.cos(CARD_LEAN) + radial.z * Math.sin(CARD_LEAN)
      );
      var ringDepth = clamp(rp.p.z / ringRadius * .5 + .5, 0, 1);
      var to = {
        x: rp.x, y: rp.y, w: ringW, h: ringH,
        u: vec(tangent.x * ringW * rp.perspective, -tangent.y * ringW * rp.perspective),
        v: vec(top.x * ringH * rp.perspective, -top.y * ringH * rp.perspective)
      };
      var ringAlpha = .48 + ringDepth * .52;
      out.push({
        i: i,
        x: lerp(at.x, to.x, e), y: lerp(at.y, to.y, e),
        w: lerp(at.w, to.w, e), h: lerp(at.h, to.h, e),
        u: mixVec(at.u, to.u, e), v: mixVec(at.v, to.v, e),
        alpha: lerp(atAlpha, ringAlpha, e) * planet.alpha,
        light: lerp(.30 + normalLight * .70, .56 + ringDepth * .44, e),
        depth: lerp(clamp(n.z, 0, 1), ringDepth, e),
        sort: lerp(n.z, rp.p.z / ringRadius, e)
      });
    }
    out.sort(function (a, b) { return a.sort - b.sort; });

    var orbit = [];
    for (var j = 0; j < 144; j++) orbit.push(orbitPoint(j / 144 * TAU, m, orbitRadius));
    return { spin: spin, cards: out, particles: particles, wires: wires, names: names, orbit: orbit, ring: ring };
  }

  function positionHit(el, x, y, w, h) {
    el.style.left = (x - w / 2) + 'px';
    el.style.top = (y - h / 2) + 'px';
    el.style.width = w + 'px';
    el.style.height = h + 'px';
  }

  function positionGallery(){
    if(!gallery)return;
    const w=Math.min(640,innerWidth-20),h=Math.min(630,innerHeight-36);
    const x=clamp(galleryManual?.x ?? (innerWidth-w)/2,0,innerWidth-w);
    const y=clamp(galleryManual?.y ?? (innerHeight-h)/2,0,innerHeight-h);
    Object.assign(gallery.style,{width:w+'px',height:h+'px',left:x+'px',top:y+'px'});
  }
  function updateHits() {
    var r = planet.r;
    positionHit(planetHit, planet.x, planet.y, Math.max(r * 2, 44), Math.max(r * 2, 44));
    planetHit.style.display = usesRing() && !expanded?'none':'block';
    planetHit.style.zIndex = '15';
    planetHit.setAttribute('aria-expanded', String(expanded));
    planetHit.title = !artworks.length ? '拖动旋转卫星' : expanded ? '收起茅台星作品' : '茅台星：展开示例作品';
    if (gallery && !gallery.hidden) {
      gallery.classList.toggle('left', planet.x > W / 2);
      positionGallery();
    }

    for (var i = 0; i < cardHits.length; i++) cardHits[i].style.display = 'none';
    if (spread < .82) return;
    for (var j = 0; j < scene.cards.length; j++) {
      var p = scene.cards[j];
      var hit = cardHits[p.i];
      var bw = Math.abs(p.u.x) + Math.abs(p.v.x) + 5;
      var bh = Math.abs(p.u.y) + Math.abs(p.v.y) + 5;
      hit.style.display = 'block';
      hit.style.zIndex = String(10 + Math.round(p.depth * 10));
      positionHit(hit, p.x, p.y, bw, bh);
    }
  }

  function frame(now) {
    if (!startedAt) startedAt = now;
    const rotationDt=lastFrame?Math.min(250,now-lastFrame):0;
    var dt = lastFrame ? Math.min(64, now - lastFrame) : 33;
    if(document.hidden || window.frameElement?.hidden){lastFrame=now;window.requestAnimationFrame(frame);return;}
    lastFrame = now;
    var target = expanded ? 1 : 0;
    spread += (target - spread) * Math.min(1, dt * .0065);
    if (Math.abs(target - spread) < .002) spread = target;
    if (reduceMotion) spread = target;

    const owner = activeDocument(), gp = activeGlobe();
    if(!gp){requestAnimationFrame(frame);return;}
    currentStyle = owner !== document ? 'crystal' : document.body.dataset.baseStyle || 'particles';
    if(panelDoc!==owner || panelStyle!==currentStyle){
      syncTuningTools(owner);
      if(panelOpen)renderTuning(owner,currentStyle);
      else {panelDoc=owner;panelStyle=currentStyle;}
    }
    const dots=dotStyles.includes(currentStyle);
    if(currentStyle==='crystal' && orbitPlaying && !holdingRing)orbitPhase=(orbitPhase+rotationDt*.001*orbitRate*Math.PI/180*(studio?ringParams.speed/100:1))%TAU;
    if(currentStyle==='crystal' && spinPlaying)shardTime+=rotationDt*.001*(studio?ringParams.spinScale/100:1);
    if(!dragStart && tuning.spin && (!reduceMotion || tuning.spinExplicit)){
      const radians=dots?spinRate[currentStyle]*Math.PI/180/1000:.00003316;
      moonPose.yaw+=radians*rotationDt;
      
    }
    if(!dragStart && !reduceMotion){
      orbitElapsed+=dt;ringAngle+=dt*.00005*ringParams.speed/100;
      moonPose.yaw+=moonPose.vx*dt;
      moonPose.pitch=clamp(moonPose.pitch+moonPose.vy*dt,-1.48,1.48);
      const decay=Math.exp(-dt/210);moonPose.vx*=decay;moonPose.vy*=decay;
    }
    const cfg=tuning.styles.particles;
    if(!reduceMotion){
      dustClock=particleTick===null?now*.001:dustClock+(now-particleTick)*.001*cfg.profiles[cfg.choice].speed/100;
    }else dustClock=0;
    particleTick=now;
    if(surface.ownerDocument !== owner) {
      owner.body.append(surface,hitLayer);
      dragStart = null;
    }
    const {cx,cy,radius:R,width,height} = gp.musicScene();
    var m = {cx,cy,R,W:width,H:height};
    if (!m || !(m.R > 0)) { window.requestAnimationFrame(frame); return; }
    earthMetrics = m;
    if (m.W !== W || m.H !== H) resize();
    /* 减少动态效果只跳过展开过渡，不应冻结星球自转和公转。 */
    scene = computeScene(m, reduceMotion ? 0 : now - startedAt);
    positions = scene.cards;
    updateHits();
    if(usesRing() && currentStyle==='crystal')hitLayer.style.display='none';else hitLayer.style.display='';
    const displayScale=currentStyle==='crystal'?gp.satelliteQuality()?.output:0;
    const dpr=Math.min(Math.max(Math.min(devicePixelRatio||1,2),displayScale||0),Math.sqrt(16777216/(m.W*m.H))), pw=Math.round(m.W*dpr),ph=Math.round(m.H*dpr);
    if(surface.width!==pw || surface.height!==ph){
      surface.width=pw;surface.height=ph;surface.style.width=m.W+'px';surface.style.height=m.H+'px';
    }
    surfaceCtx.setTransform(dpr,0,0,dpr,0,0);
    surfaceCtx.clearRect(0,0,m.W,m.H);
    surfaceCtx.save();
    surfaceCtx.beginPath();surfaceCtx.rect(0,0,m.W,m.H);
    surfaceCtx.moveTo(m.cx+m.R,m.cy);surfaceCtx.arc(m.cx,m.cy,m.R,0,TAU);
    surfaceCtx.clip('evenodd');
    crystalHits.length=0;ringPeaks.length=0;
    drawWithContext(surfaceCtx,false);
    surfaceCtx.restore();
    drawWithContext(surfaceCtx,true);
    if(currentStyle==='crystal'){
      if(!usesRing() && planet.glint){
        const x=planet.x+planet.r*planet.glint.x,y=planet.y+planet.r*planet.glint.y;
        if(planet.z>=0 || Math.hypot(x-m.cx,y-m.cy)>m.R)ringPeaks.push({...planet.glint,x,y});
      }
      drawLensPeaks(surfaceCtx,m);
    }
    if(planet.z<0) {
      const left=m.cx-m.R, diameter=2*m.R;
      hitLayer.style.clipPath='path(evenodd, "M0 0H'+m.W+'V'+m.H+'H0Z M'+left+' '+m.cy+'a'+m.R+' '+m.R+' 0 1 0 '+diameter+' 0a'+m.R+' '+m.R+' 0 1 0 '+(-diameter)+' 0Z")';
    } else hitLayer.style.clipPath='none';
    window.requestAnimationFrame(frame);
  }

  /* 横版宽图档案在当前项两侧展开；面板始终位于主星球之外。 */
  function applyStack() {
    if (!track || !slides.length) return;
    var width = track.clientWidth || W;
    var stepX = clamp(width * .22, 58, 112), depth = clamp(width * .20, 70, 110);
    var visible = width < 360 ? 2 : 3;
    for (var i = 0; i < slides.length; i++) {
      var d = i - selected, ad = Math.abs(d), side = d < 0 ? -1 : 1;
      var x = d * stepX, z = d === 0 ? 100 : 20 - ad * depth;
      var angle = d === 0 ? 0 : side * -Math.min(42, 20 + ad * 5);
      var slide = slides[i];
      slide.style.transform = 'translate3d(calc(-50% + ' + x.toFixed(1) + 'px),-50%,' + z.toFixed(1) + 'px) rotateY(' + angle.toFixed(1) + 'deg)';
      slide.style.zIndex = String(1000 - Math.round(ad * 10));
      slide.style.opacity = ad > visible ? '0' : String(clamp(1 - Math.max(0, ad - 1) * .18, .42, 1));
      slide.style.visibility = ad > visible ? 'hidden' : 'visible';
      slide.style.pointerEvents = ad > visible ? 'none' : 'auto';
      slide.tabIndex = ad > visible ? -1 : 0;
      slide.classList.toggle('is-active', d === 0);
      if (d === 0) slide.setAttribute('aria-current', 'true');
      else slide.removeAttribute('aria-current');
    }
  }

  function updateSelected() {
    if (!track) return;
    text(counter, (selected + 1) + ' / ' + artworks.length);
    prevBtn.disabled = selected <= 0;
    nextBtn.disabled = selected >= artworks.length - 1;
    applyStack();
  }

  function go(index) {
    clearDetailDrag();
    selected = clamp(index | 0, 0, artworks.length - 1);
    updateSelected();
  }

  function openGallery(index) {
    if (!artworks.length) return;
    if(!gallery){
      artworks.forEach((work,i)=>{images[i]=new Image();images[i].decoding='async';images[i].src=work.src;});
      buildGallery();
    }
    expanded = true;
    gallery.hidden = false;
    gallery.querySelector('button').focus({preventScroll:true});
    document.body.classList.add('orbitGallery-gallery-open');
    gallery.classList.toggle('left', planet.x > W / 2);
    positionGallery();
    go(index == null ? selected : index, false);
  }

  function closeGallery() {
    expanded = false;
    gallery.hidden = true;
    archiveDrag = null;
    clearDetailDrag();
    panelDrag = null; galleryManual = null;
    gallery.classList.remove('is-dragging');
    document.body.classList.remove('orbitGallery-gallery-open');
    for (var i = 0; i < cardHits.length; i++) cardHits[i].style.display = 'none';
    (usesRing()?activeDocument().getElementById('moonTune'):planetHit).focus({preventScroll:true});
  }

  function toggleGallery() { if (expanded) closeGallery(); else openGallery(selected); }

  function clearDetailDrag() {
    if (!detailDrag) return;
    var current = detailDrag; detailDrag = null;
    current.img.style.transform = ''; current.img.style.transition = '';
    slides[current.index].classList.remove('is-detail-dragging');
  }

  function bindDetailDrag(wrap, img, index) {
    wrap.addEventListener('pointerdown', function (e) {
      if (index !== selected || e.button !== 0) return;
      detailDrag = { id: e.pointerId, x: e.clientX, y: e.clientY, img: img, index: index, moved: false, scale: 1 };
      img.style.transition = 'none'; slides[index].classList.add('is-detail-dragging');
      try { wrap.setPointerCapture(e.pointerId); } catch (ignore) {}
      e.preventDefault(); e.stopPropagation();
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!detailDrag || detailDrag.id !== e.pointerId || detailDrag.img !== img) return;
      var dx = e.clientX - detailDrag.x, dy = e.clientY - detailDrag.y;
      var distance = Math.hypot(dx, dy);
      if (distance < 4) return;
      detailDrag.moved = true;
      detailDrag.scale = 1 + clamp((distance - 4) / 150, 0, 1.5);
      var panX = clamp(dx * .35, -180, 180), panY = clamp(dy * .35, -150, 150);
      img.style.transform = 'translate(' + panX.toFixed(1) + 'px,' + panY.toFixed(1) + 'px) scale(' + detailDrag.scale.toFixed(3) + ')';
      e.preventDefault(); e.stopPropagation();
    });
    function finish(e, cancelled) {
      if (!detailDrag || detailDrag.id !== e.pointerId || detailDrag.img !== img) return;
      var moved = detailDrag.moved;
      clearDetailDrag();
      if (moved && !cancelled) {
        archiveSwiped = true;
        setTimeout(function () { archiveSwiped = false; }, 120);
      }
      e.preventDefault(); e.stopPropagation();
    }
    wrap.addEventListener('pointerup', function (e) { finish(e, false); });
    wrap.addEventListener('pointercancel', function (e) { finish(e, true); });
  }

  function buildGallery() {
    gallery = make('section', 'orbitGallery-gallery', document.body);
    gallery.hidden = true;
    gallery.setAttribute('role', 'dialog');
    gallery.setAttribute('aria-modal', 'false');
    gallery.setAttribute('aria-label', '茅台星示例作品');

    var head = make('header', 'orbitGallery-gallery-head', gallery);
    var heading = make('div', '', head);
    var kicker = make('div', 'orbitGallery-gallery-kicker', heading);
    text(kicker, 'ORBIT STUDIES');
    var title = make('h2', 'orbitGallery-gallery-title', heading);
    text(title, '茅台星 · 示例作品');
    var close = make('button', 'orbitGallery-gallery-close', head);
    close.type = 'button';
    text(close, '×');
    close.setAttribute('aria-label', '收起茅台星作品');
    close.addEventListener('click', closeGallery);
    close.addEventListener('pointerdown', function (e) { e.stopPropagation(); });

    var hint = make('p', 'orbitGallery-gallery-hint', gallery);
    text(hint, '拖标题移动 · 拖当前图看细节 · 拖两侧翻阅');
    track = make('div', 'orbitGallery-track', gallery);
    track.setAttribute('aria-label', '横版示例作品档案');
    track.setAttribute('tabindex', '0');

    head.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      galleryManual = { x: parseFloat(gallery?.style.left) || 0, y: parseFloat(gallery?.style.top) || 0 };
      panelDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      gallery.classList.add('is-dragging');
      try { head.setPointerCapture(e.pointerId); } catch (ignore) {}
      e.preventDefault(); e.stopPropagation();
    });
    head.addEventListener('pointermove', function (e) {
      if (!panelDrag || e.pointerId !== panelDrag.id) return;
      galleryManual.x += e.clientX - panelDrag.x; galleryManual.y += e.clientY - panelDrag.y;
      panelDrag.x = e.clientX; panelDrag.y = e.clientY;
      positionGallery(); e.preventDefault();
    });
    function endPanelDrag(e) {
      if (!panelDrag || (e && e.pointerId !== panelDrag.id)) return;
      panelDrag = null; gallery.classList.remove('is-dragging');
    }
    head.addEventListener('pointerup', endPanelDrag);
    head.addEventListener('pointercancel', endPanelDrag);

    for (var i = 0; i < artworks.length; i++) {
      (function (art, index) {
        var slide = make('article', 'orbitGallery-slide', track);
        slide.translate=false;
        slide.setAttribute('aria-label', (art.name || '示例作品') + '，' + (art.project || '轨道示意图'));
        slide.dataset.index = String(index);
        slide.addEventListener('click', function () {
          if (archiveSwiped) { archiveSwiped = false; return; }
          go(index);
        });
        slide.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(index); }
        });
        slides.push(slide);
        var meta = make('div', 'orbitGallery-slide-meta', slide);
        var name = make('h3', 'orbitGallery-slide-name', meta);
        text(name, art.name || '示例作品');
        var project = make('p', 'orbitGallery-slide-project', meta);
        text(project, art.project || '轨道示意图');
        var wrap = make('div', 'orbitGallery-art-wrap', slide);
        var img = make('img', 'orbitGallery-art', wrap);
        img.src = art.src;
        img.alt = art.name ? art.name + '的' + (art.project || '轨道示意图') : '轨道示意图 ' + (index + 1);
        img.draggable = false;
        bindDetailDrag(wrap, img, index);
        img.addEventListener('error', function () {
          img.style.display = 'none';
          var missing = make('div', 'orbitGallery-art-missing', wrap);
          text(missing, '作品图片待补充');
        });
      })(artworks[i], i);
    }

    track.addEventListener('wheel', function (e) {
      e.preventDefault();
      if (wheelLock) return;
      var delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (Math.abs(delta) < 8) return;
      go(selected + (delta > 0 ? 1 : -1));
      wheelLock = true;
      setTimeout(function () { wheelLock = false; }, 260);
    }, { passive: false });
    track.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      archiveDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      archiveSwiped = false;
      try { track.setPointerCapture(e.pointerId); } catch (ignore) {}
    });
    track.addEventListener('pointermove', function (e) {
      if (!archiveDrag || e.pointerId !== archiveDrag.id) return;
      if (Math.abs(e.clientX - archiveDrag.x) > 8) e.preventDefault();
    });
    track.addEventListener('pointerup', function (e) {
      if (!archiveDrag || e.pointerId !== archiveDrag.id) return;
      var dx = e.clientX - archiveDrag.x;
      if (Math.abs(dx) > 42) {
        go(selected + (dx < 0 ? 1 : -1));
        archiveSwiped = true;
        setTimeout(function () { archiveSwiped = false; }, 90);
      }
      archiveDrag = null;
    });
    track.addEventListener('pointercancel', function () { archiveDrag = null; archiveSwiped = false; });

    var foot = make('footer', 'orbitGallery-gallery-foot', gallery);
    prevBtn = make('button', 'orbitGallery-gallery-nav', foot);
    prevBtn.type = 'button';
    text(prevBtn, '← PREV');
    prevBtn.addEventListener('click', function () { go(selected - 1, true); });
    counter = make('span', 'orbitGallery-counter', foot);
    nextBtn = make('button', 'orbitGallery-gallery-nav', foot);
    nextBtn.type = 'button';
    text(nextBtn, 'NEXT →');
    nextBtn.addEventListener('click', function () { go(selected + 1, true); });
    updateSelected(false);

    document.addEventListener('keydown', function (e) {
      if (gallery.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeGallery(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); go(selected - 1, true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); go(selected + 1, true); }
    }, true);
  }

  function bindPlanetDrag() {
    planetHit.addEventListener('pointerdown',e=>{
      if(dragStart || e.button!==0)return;
      dragMoved=false;moonPose.vx=moonPose.vy=0;
      dragStart={id:e.pointerId,x:e.clientX,y:e.clientY,lastX:e.clientX,lastY:e.clientY,t:e.timeStamp};
      planetHit.setPointerCapture(e.pointerId);e.stopPropagation();
    });
    planetHit.addEventListener('pointermove',e=>{
      const d=dragStart;if(!d||e.pointerId!==d.id)return;
      if(!dragMoved && Math.hypot(e.clientX-d.x,e.clientY-d.y)<5)return;
      dragMoved=true;
      const k=1/Math.max(22,planet.r),dx=(e.clientX-d.lastX)*k,dy=(e.clientY-d.lastY)*k;
      moonPose.yaw+=dx;moonPose.pitch=clamp(moonPose.pitch+dy,-1.48,1.48);
      const ms=Math.max(8,e.timeStamp-d.t);
      moonPose.vx=clamp(dx/ms,-.004,.004);moonPose.vy=clamp(dy/ms,-.004,.004);
      Object.assign(d,{lastX:e.clientX,lastY:e.clientY,t:e.timeStamp});e.preventDefault();e.stopPropagation();
    });
    function release(e){
      if(!dragStart || e.pointerId!==dragStart.id)return;
      if(e.type!=='pointerup' || e.timeStamp-dragStart.t>100 || reduceMotion)moonPose.vx=moonPose.vy=0;
      if(e.type!=='pointerup')dragMoved=true;
      dragStart=null;
    }
    for(const name of ['pointerup','pointercancel','lostpointercapture'])planetHit.addEventListener(name,release);
    planetHit.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (dragMoved) { dragMoved = false; return; }
      toggleGallery();
    });
  }

  function init() {
    if (!window.GP || !document.body) return;
    surface = make('canvas','',document.body);
    surface.id='satellitePaint';surface.setAttribute('aria-hidden','true');
    surfaceCtx=surface.getContext('2d');
    reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    hitLayer = make('div', '', document.body);
    hitLayer.id = 'orbitGalleryHits';
    planetHit = make('button', 'orbitGallery-hit', hitLayer);
    planetHit.id = 'orbitGalleryPlanetHit';
    planetHit.type = 'button';
    planetHit.style.display = 'none';
    planetHit.setAttribute('aria-label', artworks.length ? '茅台星，展开示例作品' : '拖动旋转卫星');

    for (var i = 0; i < artworks.length; i++) {
      var hit = make('button', 'orbitGallery-hit orbitGallery-card-hit', hitLayer);
      hit.type = 'button';
      hit.style.display = 'none';
      hit.setAttribute('aria-label', '查看' + (artworks[i].name ? artworks[i].name + '的作品' : '第 ' + (i + 1) + ' 张作品'));
      hit.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      hit.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        openGallery(Number(this.dataset.index));
      });
      hit.dataset.index = String(i);
      cardHits.push(hit);
    }

    bindTuning(document);
    if(!studio && !backstage)window.addEventListener('storage',e=>{
      if(e.key!==key || !e.newValue)return;
      try{const cfg=JSON.parse(e.newValue);Object.assign(tuning.styles,cfg.styles);Object.assign(spinRate,cfg.spinRate);Object.assign(axis,cfg.axis);
        for(const k of ['spin','spinExplicit','follow','matchGrain'])if(typeof cfg[k]==='boolean')tuning[k]=cfg[k];}catch{}
    });
    if(location.hash==='#satellite-admin'){
      const crystal=document.createElement('a');crystal.href='#crystal-admin';crystal.textContent='碎晶环工作台';
      const nav=document.createElement('nav');nav.style.cssText='position:fixed;bottom:12px;left:14px;z-index:50;color:white';crystal.style.color='inherit';nav.append(crystal);document.body.append(nav);
      document.getElementById('restoreMoonTune').click();
    }
    document.addEventListener('moon-frame-ready',e=>bindTuning(e.detail));
    const archiveButton = document.getElementById('openArchive');
    archiveButton.hidden = !artworks.length;
    archiveButton.disabled = !artworks.length;
    archiveButton.onclick = () => openGallery(selected);
    bindPlanetDrag();
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });
    window.ORBITGALLERY = {
      open: openGallery,
      close: closeGallery,
      go: go,
      getState: function () {
        return {
          count: artworks.length,
          expanded: expanded,
          spread: spread,
          selected: selected,
          galleryOpen: !!gallery && !gallery.hidden,
          galleryLayout: gallery?.dataset.layout || '',
          galleryPosition: galleryManual ? 'manual' : 'auto',
          galleryDragging: !!panelDrag,
          detailDragging: !!detailDrag,
          detailScale: detailDrag ? detailDrag.scale : 1,
          galleryRect: { left: parseFloat(gallery?.style.left) || 0, top: parseFloat(gallery?.style.top) || 0, width: parseFloat(gallery?.style.width) || 0, height: parseFloat(gallery?.style.height) || 0 },
          planet: { x: planet.x, y: planet.y, r: planet.r, z: planet.z },
          orientation:{yaw:moonPose.yaw,pitch:moonPose.pitch},
          radiusRatio: earthMetrics ? planet.baseR / earthMetrics.R : 0,
          orbitRatio: earthMetrics ? planet.orbitRadius / earthMetrics.R : 0,
          cards: positions.length,
          particles: scene && scene.particles ? scene.particles.length : 0,
          wirePaths: scene && scene.wires ? scene.wires.length : 0,
          nameLabels: scene && scene.names ? scene.names.length : 0,
          uniqueNames: pointLabels.length,
          xilanDemoOpacity: window.GP && window.GP.getMaterialValue ? window.GP.getMaterialValue('xilanDemoOpacity') : 45
        };
      }
    };
    window.requestAnimationFrame(frame);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
