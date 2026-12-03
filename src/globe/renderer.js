/* =========================================================
   星球画板 · Earth Painter
   WebGL 折射球壳 + 纯色政区拼片 + Canvas 2D 涂鸦与兼容渲染
   无任何外部依赖
   ========================================================= */
(function () {
  'use strict';
  const workspace=window.EarthWorkspace;
  if(workspace?.role==='music')return;

  var D2R = Math.PI / 180, R2D = 180 / Math.PI, TAU = Math.PI * 2;
  var flatEdition = document.documentElement.dataset.edition === 'flat';

  /* ---------------- DOM ---------------- */
  var canvas = document.getElementById('stage');
  var ctx = canvas.getContext('2d');
  var base = document.createElement('canvas');
  var bctx = base.getContext('2d');
  var inlays = document.createElement('canvas');
  var inlayCtx = inlays.getContext('2d');
  var starCv = document.createElement('canvas');
  var tipEl = document.getElementById('tip');

  /* ---------------- 视图状态 ---------------- */
  var S = {
    lon: 100, lat: 22,
    zoom: 1,
    spin: false,
    grid: false,
    showNames: false,
    tool: 'hand',
    color: '#ff5470',
    brush: 7,
    brushKind: 'ink',
    hover: -1,
    fills: Object.create(null),
    strokes: [],
    draft: null,
    labels: [],                      // {id,owner,lon,lat,c,text,t}
    marks: Object.create(null),      // countryIndex -> 标记人数
    marksBy: Object.create(null),    // countryIndex -> [用户名...]
    marksMine: Object.create(null),  // countryIndex -> true（我标记过）
    taper: true                      // 笔锋（真实压力优先，没有压力用速度）
  };

  /* 多指 / 手势 */
  var pointers = Object.create(null);   // pointerId -> {x, y}
  var pinch = null;                      // {d0, z0}

  function pinchCount() {
    var n = 0;
    for (var k in pointers) n++;
    return n;
  }
  function pinchDist() {
    var ids = Object.keys(pointers);
    if (ids.length < 2) return 0;
    var a = pointers[ids[0]], b = pointers[ids[1]];
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  var W = 0, H = 0, DPR = 1, cx = 0, cy = 0, R = 400, baseR = 400;
  var MAX_ZOOM = 14;              // 最大放大倍率
  var baseDirty = true;
  var needRender = true;
  var mouse = { x: -999, y: -999, over: false };
  var spaceDown = false;

  /* 协作层（collab.js）挂载点 */
  var HOOKS = null;
  var EXT_HIST = false;
  var STR_BY_ID = Object.create(null);
  var strokeSeq = 0;
  function newStrokeId() {
    strokeSeq++;
    return 'k' + Date.now().toString(36) + '-' + strokeSeq.toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }
  function mySid() {
    return (window.GP && window.GP.owner) || 'me';
  }

  /* 能不能在星球上留下痕迹：单机模式永远可以；
     协作模式下要登录且在白名单里（否则弹登录框） */
  function writable() {
    if (!HOOKS) return true;
    if (!HOOKS.canWrite) return true;
    if (HOOKS.canWrite()) return true;
    if (HOOKS.requestIdentity) HOOKS.requestIdentity();
    return false;
  }

  /* 相机基向量: C=朝向观察者, RV=屏幕右, UV=屏幕上 */
  var C = [1, 0, 0], RV = [0, 0, 1], UV = [0, 1, 0];

  /* ---------------- 世界数据 ---------------- */
  var THEME = [
    '#a9d6f5', '#bfe3f7',  // 0 婴儿蓝
    '#f2b8c6', '#f6cbd5',  // 1 樱花粉（少量）
    '#a8dfc8', '#c2e9d5',  // 2 薄荷
    '#f5c1a8', '#f8d2bc',  // 3 蜜桃
    '#c9b8e8', '#dacdef',  // 4 薰衣草紫
    '#f2dea0', '#f7e8b8',  // 5 奶油黄
    '#a5dde5', '#bee8ec',  // 6 浅青
    '#c9dfa0', '#dcebb8',  // 7 开心果绿
    '#b8c4ec', '#ccd5f2',  // 8 蓝紫
    '#f2c69b', '#f7d8b7',  // 9 杏仁
    '#edbba4', '#f4cfba',  // 10 蜜桃橙
    '#e7d6a0', '#f1e4b9',  // 11 柠檬奶油
    '#c5afe0', '#d8c6eb',  // 12 香芋紫
    '#b0dccf', '#c9e8dd',  // 13 海盐薄荷
    '#b5d69c', '#cce4b5',  // 14 抹茶绿
    '#efb7a8', '#f5ccbd',  // 15 柔珊瑚
    '#e4b7c4', '#efccd5',  // 16 淡玫瑰
    '#edc99f', '#f5dbb8'   // 17 杏茶
  ];
  function themeIndexFor(d) {
    var s = String(d.n || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return ((d.c | 0) % 18) * 2 + (Math.abs(h) % 2);
  }
  function hexRgb(h) {
    h = String(h).replace('#', '');
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    var v = parseInt(h, 16);
    return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
  }
  function rgbaOf(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function matteFill(hex, a) {
    var c = hexRgb(hex);
    var y = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    var out = [];
    // 常规态直接提亮到马卡龙明度，保留色相；点亮层仍在此基础上叠加增亮。
    for (var i = 0; i < 3; i++) out[i] = Math.round((y + (c[i] - y) * 0.96) * 0.90 + 16);
    return rgbaOf(out, a);
  }
  var PALETTE = ['#469fdb','#e88eaf','#e6b454','#ba69a5','#9c86d6','#63c7c2',
    '#e99075','#a2cda4','#637bc5','#7bd4c2','#d9b891','#d997c7','#80c5e6',
    '#efd986','#a7c5ad','#dc8e9b','#9ad8dd','#bab0dc'];
  var COUNTRIES = [];
  var borderCurves, builtSmoothness = -1, builtGeneralization = -1, builtRadius = -1, builtStraight, builtAngle;

  function buildWorld() {
    var raw = (window.WORLD_DATA && window.WORLD_DATA.countries) || [];
    if (!borderCurves) borderCurves=window.prepareBorderCurves(raw,material.generalization);
    builtGeneralization = material.generalization;
    builtRadius = material.turnRadius;
    builtStraight = material.straightCut;
    builtAngle = material.turnAngle;
    borderCurves.setGeneralization(particleMode?0:builtGeneralization);
    projectedView = '';
    COUNTRIES.length = 0;
    builtSmoothness = material.smoothness;
    for (var i = 0; i < raw.length; i++) {
      var d = raw[i];
      var co = {
        name: d.n, region:d.region || '全星', cn: d.cn || '', colorIdx: d.c | 0, unclaimed: !!d.u,
        rings: [], sc: null, rstart: null, rcount: null,
        n: 0, vis: false, bbox: null,
        lx: 0, ly: 0, lz: -1, labPx: 0
      };
      var total = 0, bestArea = -1, bestRing = null;
      var rings = d.r;
      for (var j = 0; j < rings.length; j++) {
        var flat = particleMode ? rings[j] : borderCurves.ring(rings[j],builtSmoothness/100);
        var m = flat.length / 2;
        if (m < 3) continue;
        var xyz = new Float32Array(m * 3);
        var sx = 0, sy = 0, sz = 0;
        var ax = 0, ay = 0, az = 0;
        for (var k = 0; k < m; k++) {
          var lon = flat[k * 2] * D2R, lat = flat[k * 2 + 1] * D2R;
          var cl = Math.cos(lat);
          var X = cl * Math.cos(lon), Y = Math.sin(lat), Z = cl * Math.sin(lon);
          xyz[k * 3] = X; xyz[k * 3 + 1] = Y; xyz[k * 3 + 2] = Z;
        }
        // Keep label anchors and culling centres independent of arc tessellation.
        var reference = rings[j], originalCount = reference.length / 2;
        for (var k = 0; k < originalCount; k++) {
          var lon = reference[k * 2] * D2R, lat = reference[k * 2 + 1] * D2R;
          var cl = Math.cos(lat);
          var X = cl * Math.cos(lon), Y = Math.sin(lat), Z = cl * Math.sin(lon);
          sx += X; sy += Y; sz += Z;
          var k2 = (k + 1) % originalCount;
          var lon2 = reference[k2 * 2] * D2R, lat2 = reference[k2 * 2 + 1] * D2R;
          var cl2 = Math.cos(lat2);
          var X2 = cl2 * Math.cos(lon2), Y2 = Math.sin(lat2), Z2 = cl2 * Math.sin(lon2);
          ax += Y * Z2 - Z * Y2;
          ay += Z * X2 - X * Z2;
          az += X * Y2 - Y * X2;
        }
        var area = Math.sqrt(ax * ax + ay * ay + az * az) / 2;
        var sl = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1;
        var cxx = sx / sl, cyy = sy / sl, czz = sz / sl;
        var minDot = 1;
        for (var q = 0; q < m; q++) {
          var dd = xyz[q * 3] * cxx + xyz[q * 3 + 1] * cyy + xyz[q * 3 + 2] * czz;
          if (dd < minDot) minDot = dd;
        }
        if (minDot < -1) minDot = -1;
        if (minDot > 1) minDot = 1;
        var ring = {
          xyz: xyz, n: m, xyzF: xyz, nF: m, xyzC: null, nC: 0,
          cx: cxx, cy: cyy, cz: czz,
          sinR: Math.sqrt(Math.max(0, 1 - minDot * minDot)),
          rad: Math.acos(minDot), area: area
        };
        // 粗档几何：直接来自数据（同样由共享弧线简化而来，邻国之间不会裂缝）
        if (flatEdition && flat === d.r[j] && d.rc && d.rc[j]) {
          var flatC = d.rc[j];
          var mC = flatC.length >> 1;
          if (mC >= 3 && mC !== m) {
            var xyzC = new Float32Array(mC * 3);
            for (var q3 = 0; q3 < mC; q3++) {
              var lonC = flatC[q3 * 2] * D2R, latC = flatC[q3 * 2 + 1] * D2R;
              var clC = Math.cos(latC);
              xyzC[q3 * 3] = clC * Math.cos(lonC);
              xyzC[q3 * 3 + 1] = Math.sin(latC);
              xyzC[q3 * 3 + 2] = clC * Math.sin(lonC);
            }
            ring.xyzC = xyzC;
            ring.nC = mC;
          }
        }
        co.rings.push(ring);
        total += m;
        if (area > bestArea) { bestArea = area; bestRing = ring; }
      }
      co.sc = new Float32Array(total * 2);
      co.rstart = new Int32Array(co.rings.length);
      co.rcount = new Int32Array(co.rings.length);
      co.labV = bestRing ? [bestRing.cx, bestRing.cy, bestRing.cz] : [0,0,0];
      co.labRad = bestRing ? bestRing.rad : 0;
      COUNTRIES.push(co);
    }
    buildDrawOrder();
    LOD_COARSE = false;
  }

  /* 政区按地图顺序绘制，未归属区域最后绘制。 */
  var DRAW_ORDER = [];
  var LOD_COARSE = false;

  /* 缩小时切粗档几何（帧率），放大时用精细档（边界细节） */
  function applyLOD() {
    var want = R < baseR * 1.5;
    if (want === LOD_COARSE) return;
    LOD_COARSE = want;
    for (var i = 0; i < COUNTRIES.length; i++) {
      var rs = COUNTRIES[i].rings;
      for (var j = 0; j < rs.length; j++) {
        var r = rs[j];
        if (want && r.xyzC) { r.xyz = r.xyzC; r.n = r.nC; }
        else { r.xyz = r.xyzF; r.n = r.nF; }
      }
    }
    baseDirty = true;
  }

  var priorityIndex = -1;

  function buildDrawOrder() {
    DRAW_ORDER = [];
    
    priorityIndex = -1;
    for (var i = 0; i < COUNTRIES.length; i++) {
      if (COUNTRIES[i].name === window.planetMapProfile.priority) { priorityIndex = i; }
      else if (!COUNTRIES[i].unclaimed) DRAW_ORDER.push(i);
    }
    // 叠加区域依地图的绘制优先级覆盖相邻面。
    for (var u = 0; u < COUNTRIES.length; u++) if (COUNTRIES[u].unclaimed) DRAW_ORDER.push(u);
    if (priorityIndex >= 0) DRAW_ORDER.push(priorityIndex);
  }

  /* 对指定叠加区域做镂空裁剪，避免相邻面的高亮覆盖其轮廓。 */
  function clipOutsidePriority(g) {
    var co = priorityIndex >= 0 ? COUNTRIES[priorityIndex] : null;
    if (!co || !co.vis) return false;
    g.beginPath();
    g.rect(0, 0, W, H);
    for (var ri = 0; ri < co.rings.length; ri++) {
      var cnt = co.rcount[ri];
      if (cnt < 3) continue;
      var s = co.rstart[ri];
      g.moveTo(co.sc[s * 2], co.sc[s * 2 + 1]);
      for (var k = 1; k < cnt; k++) g.lineTo(co.sc[(s + k) * 2], co.sc[(s + k) * 2 + 1]);
      g.closePath();
    }
    g.clip('evenodd');
    return true;
  }

  /* ---------------- 尺寸 / 渐变 ---------------- */
  var G = {};

  var frameLimit=240,pixelPercent=0,antiAlias='off',motionScale=true,capture=null,nextFrameAt=0;
  const displayKey=workspace?'xilanPlanets.grains.display.'+workspace.role:'xilanDemoGrains.display.v1';
  function savedDisplay(render){
    try{
      if(workspace?.role==='visual')return null;
      const saved=JSON.parse(window.planetPreferences.getItem(displayKey));
      if(!window.PlanetStudio && workspace?.role==='front' && saved?.baseline!==JSON.stringify(render || null))return null;
      return saved;
    }catch{return null;}
  }
  function bindRenderSettings(){
    const fps=document.getElementById('frameLimit'),scale=document.getElementById('pixelScale');
    const aa=document.getElementById('antiAlias'),motion=document.getElementById('motionScale');
    try{
      const saved=savedDisplay(workspace?.read('visual')?.render);
      if(Number.isInteger(saved?.fps) && saved.fps>=1 && saved.fps<=240)frameLimit=saved.fps;
      if([...scale.options].some(o=>+o.value===saved?.scale))pixelPercent=saved.scale;
      if(['off','fxaa','ssaa'].includes(saved?.aa))antiAlias=saved.aa;
      if(typeof saved?.motion==='boolean')motionScale=saved.motion;
    }catch{}
    aa.value=antiAlias;motion.checked=motionScale;
    aa.onchange=()=>{antiAlias=aa.value;baseDirty=needRender=true;save();};
    motion.onchange=()=>{motionScale=motion.checked;baseDirty=needRender=true;save();};
    fps.value=frameLimit;scale.value=pixelPercent;
    function save(){
      if(workspace?.role==='visual')return;
      const baseline=workspace?JSON.stringify(workspace.read('visual')?.render || null):undefined;
      try{window.planetPreferences.setItem(displayKey,JSON.stringify({fps:frameLimit,scale:pixelPercent,aa:antiAlias,motion:motionScale,baseline}));}catch{}
    }
    fps.onchange=()=>{
      if(fps.value!=='' && fps.validity.valid){frameLimit=fps.valueAsNumber;nextFrameAt=0;save();}
      fps.value=frameLimit;
    };
    fps.onkeydown=e=>{if(e.key==='Enter')fps.blur();};
    scale.onchange=()=>{pixelPercent=+scale.value;resize();save();};
  }
  function resize() {
    W = window.innerWidth || document.documentElement.clientWidth;
    H = window.innerHeight || document.documentElement.clientHeight;
    const requested=pixelPercent?pixelPercent/100:Math.min(window.devicePixelRatio || 1,2);
    DPR=Math.min(requested,Math.sqrt(16777216/(W*H)),8192/Math.max(W,H));
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    document.getElementById('renderPixels').textContent='画布 '+canvas.width+' × '+canvas.height+' 像素';
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    base.width = canvas.width;
    base.height = canvas.height;
    inlays.width = canvas.width;
    inlays.height = canvas.height;
    inlayCtx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    bctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    // 把球体放在不被顶栏 / 底部工具坞遮住的区域中央
    var topPad = 26, botPad = 26;
    try {
      var ch = document.querySelector('.topright');
      var dk = document.getElementById('dock');
      if (ch) topPad = Math.max(topPad, ch.getBoundingClientRect().bottom + 10);
      if (dk) botPad = Math.max(botPad, H - dk.getBoundingClientRect().top + 10);
      var panel = document.getElementById('materialPanel');
      if (W <= 720 && panel && !panel.hidden) botPad = Math.max(botPad, H - panel.getBoundingClientRect().top + 8);
    } catch (e) {}
    var availH = Math.max(140, H - topPad - botPad);
    cx = W / 2;
    cy = topPad + availH / 2;
    baseR = Math.max(60, Math.min(W * 0.455, availH * 0.485));
    R = baseR * S.zoom;
    buildStars();
    buildGradients();
    baseDirty = true;
    needRender = true;
  }

  // 旋钮只控制显示。房间里的笔迹、国家填色和标记仍使用原有数据。
  var materialDefaults = { transmission: 100, reflection: 100, roughness: 0, depth: 100, tone: 85, stars: 100, ior: 46, dispersion: 100, rounding: 30, smoothness: 81, generalization: 37, turnRadius: 50 };
  if(flatEdition)materialDefaults.seam=52;
  else Object.assign(materialDefaults,{ior:1.40,tone:100,stars:200,turnAngle:90,rounding:100,
    markCurve:window.MarkLight.defaults(),panelEast:0,panelNorth:-66,panelGap:10,markChroma:80,markEdge:100,relief:10,flare:100,flareSize:160,reflection:50,sky:'silver',lighting:4,roomPreset:'whisky',straightCut:true});
  var material=Object.assign({},materialDefaults);
  var lampDefaults=[['#fdffe5']];
  if(!flatEdition)material.lampColours=lampDefaults.map(pair=>pair.slice());
  function shellIor(){return material.ior;}
  if(!flatEdition)material.roomLights=window.roomPresetLights(materialDefaults.roomPreset);
  var roomUI=null,markTestUI=null,lastCountry=-1;
  function canTestMarks(){
    return false;
  }
  function defaultTestCountry(){
    if(lastCountry>=0 && !COUNTRIES[lastCountry]?.unclaimed)return lastCountry;
    const centre=pickCountry(cx,cy);
    if(centre>=0 && !COUNTRIES[centre].unclaimed)return centre;
    return COUNTRIES.reduce((best,c,i)=>!c.unclaimed && c.labPx>(COUNTRIES[best]?.labPx||0)?i:best,priorityIndex>=0?priorityIndex:0);
  }
  function setCountryView(ci){
    const v=COUNTRIES[ci].labV;S.spin=false;syncChips();
    window.GP.setView(Math.atan2(v[2],v[0])*R2D,Math.asin(v[1])*R2D,S.zoom);
  }
  function openMarkTest(ci,n){
    if(!canTestMarks())return;
    if(document.getElementById('materialPanel').hidden)document.getElementById('btnMaterial').click();
    document.getElementById('markSettings').open=true;
    markTestUI.open(ci,n);
  }

  var materialKey=flatEdition?'xilanDemoGrains.flat.v1':'xilanDemoGrains.crystal.v10';
  var optics = null, skyVersion = 0, projectedView = '';
  var settleAt = 0, settleTimer = 0, exporting = false;
  function zoomGesture() {
    settleAt = performance.now() + 140;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(function () { baseDirty = needRender = true; }, 155);
  }
  var lensStars = document.createElement('canvas');
  var glossMap = document.createElement('canvas');
  var stars = [];
  var lastRoughness = -1;

  function buildGradients() {}

  // A reflection map in camera space: sample two elongated studio lights with
  // the reflection vector, then strengthen grazing reflections (Fresnel).
  function buildGloss() {
    if (lastRoughness === material.roughness) return;
    lastRoughness = material.roughness;
    var size = 512, rough = material.roughness / 100;
    glossMap.width = glossMap.height = size;
    var g = glossMap.getContext('2d'), pixels = g.createImageData(size, size);
    var data = pixels.data;
    var width = .045 + .26 * rough, height = .28 + .25 * rough;
    for (var y = 0; y < size; y++) {
      var ny = (y + .5) * 2 / size - 1;
      for (var x = 0; x < size; x++) {
        var nx = (x + .5) * 2 / size - 1;
        var nz2 = 1 - nx * nx - ny * ny;
        if (nz2 <= 0) continue;
        var nz = Math.sqrt(nz2), rx = 2 * nz * nx, ry = 2 * nz * ny, rz = 2 * nz2 - 1;
        var u = (rx + .66) * .83 - (ry + .63) * .55;
        var v = (rx + .66) * .55 + (ry + .63) * .83;
        var key = Math.exp(-Math.pow(u / width, 4) - Math.pow(v / height, 4)) * Math.max(0, rz + .48);
        var edge = Math.pow(1 - nz, 4);
        var bounce = Math.exp(-Math.pow((rx - .72) / (.08 + rough * .15), 2) - Math.pow((ry - .48) / .48, 2)) * Math.max(0, -rz);
        var skyRibbon = Math.exp(-Math.pow((rx + .12) / .52, 2) - Math.pow((ry + .77) / (.055 + rough * .12), 2)) * Math.max(0, -rz);
        var alpha = Math.min(1, key * (1.30 - rough) + bounce * .62 + edge * .97 + skyRibbon * .62);
        var idx = (y * size + x) * 4;
        data[idx] = 184 + 71 * Math.min(1,key + bounce * .9);
        data[idx + 1] = 216 + 39 * Math.min(1,key);
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(alpha * 255);
      }
    }
    g.putImageData(pixels, 0, 0);
  }

  function drawStar(g, x, y, star, scale) {
    var radius = star.r * scale;
    g.fillStyle = 'rgba(' + star.rgb + ',' + star.a + ')';
    g.beginPath(); g.arc(x, y, radius, 0, TAU); g.fill();
    if (star.bright) {
      g.globalAlpha = .22;
      g.fillRect(x - radius * 2.8, y - .35, radius * 5.6, .7);
      g.fillRect(x - .35, y - radius * 2.8, .7, radius * 5.6);
      g.globalAlpha = 1;
    }
  }

  // Cache distant dust and emission separately from the adjustable point stars.
  var galaxyPlate,galaxyKey;
  function galacticLatitude(u,warm){
    return warm ? .85-.76*u+.042*Math.sin(7*u) : .12+.69*u+.045*Math.sin(6*u);
  }
  function drawGalaxy(g,warm){
    const w=Math.max(2,Math.min(1000,Math.ceil(W*.85))),h=Math.max(2,Math.round(w*H/Math.max(W,1)));
    const key=[w,h,warm].join('/');
    if(galaxyKey!==key){
      galaxyPlate=document.createElement('canvas');galaxyPlate.width=w;galaxyPlate.height=h;
      const ctx=galaxyPlate.getContext('2d'),img=ctx.createImageData(w,h);
      function hash(x,y){
        let n=Math.imul(x,374761393)+Math.imul(y,668265263);
        n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296;
      }
      function noise(x,y){
        const i=Math.floor(x),j=Math.floor(y);
        let f=x-i,t=y-j;f=f*f*(3-2*f);t=t*t*(3-2*t);
        const a=hash(i,j),b=hash(i+1,j),c=hash(i,j+1),d=hash(i+1,j+1);
        return (a+(b-a)*f)*(1-t)+(c+(d-c)*f)*t;
      }
      const aspect=w/h;
      for(let x=0;x<w;x++){
        const u=x/w,mid=galacticLatitude(u,warm),core=Math.exp(-(((u-(warm ? .76 : .23))/.24)**2));
        for(let y=0;y<h;y++){
          const v=y/h,off=v-mid;
          const i=(y*w+x)*4;img.data[i+3]=255;
          if(Math.abs(off)>.55)continue;
          const X=u*aspect,Y=v;
          const n=noise(4*X+8,4*Y+3),s=noise(15*X,15*Y),fine=noise(48*X,48*Y);
          const cloud=.53*n+.30*s+.17*fine;
          const warp=off+.105*(n-.5)+.04*(s-.5);
          const band=Math.exp(-((warp/(.086+.074*core))**2));
          const lane=Math.exp(-(((warp+.024*Math.sin(12*u)+.018*(fine-.5))/.022)**2));
          const filament=noise(105*X+2*s,86*Y+2*n);
          const grain=hash(x+501,y+807);
          const light=band*(.14+2.8*cloud**2.6)*(.70+core)*(1-.84*lane)*
            (.69+.37*filament+.30*grain)+(band*(1-lane))*Math.max(0,grain-.94)*2.5;
          const tint=warm?core:core*.2;
          img.data[i]=light*(47+64*tint);img.data[i+1]=light*(60+20*tint);img.data[i+2]=light*(85-35*tint);
        }
      }
      ctx.putImageData(img,0,0);galaxyKey=key;
    }
    g.drawImage(galaxyPlate,0,0,W,H);
  }
  function buildStars() {
    skyVersion++;
    starCv.width = canvas.width; starCv.height = canvas.height;
    var g = starCv.getContext('2d');
    g.setTransform(DPR, 0, 0, DPR, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    stars = [];
    var seed = 72919;
    function random() {
      seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }
    var count = Math.min(4200, Math.round(W * H / 1240 * material.stars / 100));
    for (var i = 0; i < count; i++) {
      var x = W * random(), y = H * random(), magnitude = Math.pow(random(), 3);
      var hue = random();
      var star = { x:x, y:y, r:.28 + magnitude * .95, a:.22 + .76 * magnitude,
        rgb:hue < .13 ? '211,224,255' : hue < .22 ? '255,230,206' : '244,246,250',
        bright:magnitude > .96 };
      stars.push(star);
      drawStar(g, x, y, star, 1);
    }
  }



  // Render transmitted starlight once per view size/zoom. Radial displacement
  // makes the ocean read as a curved lens when compared with the sky outside.

  /* ---------------- 相机 ---------------- */
  function updateBasis() {
    var la = S.lon * D2R, ph = S.lat * D2R;
    var cp = Math.cos(ph), sp = Math.sin(ph);
    C[0] = cp * Math.cos(la); C[1] = sp; C[2] = cp * Math.sin(la);
    var rx = -C[2], ry = 0, rz = C[0];
    var rl = Math.sqrt(rx * rx + rz * rz) || 1;
    RV[0] = rx / rl; RV[1] = 0; RV[2] = rz / rl;
    UV[0] = RV[1] * C[2] - RV[2] * C[1];
    UV[1] = RV[2] * C[0] - RV[0] * C[2];
    UV[2] = RV[0] * C[1] - RV[1] * C[0];
  }

  function editableRadius(){return optics && optics.ready?R*(1+material.relief*.00045):R;}

  function screenToGeo(mx, my) {
    const faceR=editableRadius();
    var xv = (mx - cx) / faceR, yv = (cy - my) / faceR;
    var d2 = xv * xv + yv * yv;
    if (d2 > 1) return null;
    var zv = Math.sqrt(1 - d2);
    var px = RV[0] * xv + UV[0] * yv + C[0] * zv;
    var py = RV[1] * xv + UV[1] * yv + C[1] * zv;
    var pz = RV[2] * xv + UV[2] * yv + C[2] * zv;
    var lat = Math.asin(Math.max(-1, Math.min(1, py)));
    var lon = Math.atan2(pz, px);
    return [lon * R2D, lat * R2D];
  }

  var TMP = [0, 0, 0];
  function geoToXyz(lon, lat, out) {
    var la = lon * D2R, ph = lat * D2R, cl = Math.cos(ph);
    out[0] = cl * Math.cos(la); out[1] = Math.sin(ph); out[2] = cl * Math.sin(la);
    return out;
  }

  /* 经纬度 -> 屏幕坐标（不可见返回 null） */
  function geoScreen(lon, lat) {
    const faceR=editableRadius();
    var v = geoToXyz(lon, lat, [0, 0, 0]);
    var z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
    if (z <= 0) return null;
    return [
      cx + faceR * (v[0] * RV[0] + v[1] * RV[1] + v[2] * RV[2]),
      cy - faceR * (v[0] * UV[0] + v[1] * UV[1] + v[2] * UV[2])
    ];
  }

  /* ---------------- 基础层 ---------------- */
  function mapOutline(g) {
    g.beginPath();
    g.arc(cx,cy,R,0,TAU);
  }
  function renderFlat(b) {
    b.drawImage(starCv,0,0,W,H);
    b.save();mapOutline(b);b.clip();b.fillStyle='#000';b.fillRect(0,0,W,H);

    drawCountries(null);
    for (var i of DRAW_ORDER) {
      var co=COUNTRIES[i];
      if (!co.vis) continue;
      var hex=co.unclaimed?'#7e8692':S.fills[i] || matteFill(THEME[themeIndexFor(WORLD_DATA.countries[i])],.94);
      b.fillStyle=hex;
      b.fill(co.face,'evenodd');
      if (material.tone<100) {
        b.fillStyle='rgba(0,0,0,'+(1-material.tone/100)+')';b.fill(co.face,'evenodd');
      }
      if (material.seam>0) {
        b.strokeStyle='rgba(14,22,33,.76)';b.lineJoin='round';
        b.lineWidth=material.seam*.019;b.stroke(co.face);
      }
      if (S.marks[i]) { b.strokeStyle='#ffe3a0';b.lineWidth=2;b.stroke(co.face); }
    }
    if (S.grid) drawGraticule(b);
    b.restore();mapOutline(b);b.lineWidth=.8;b.strokeStyle='#445665';b.stroke();
  }
  function renderBase(){
    if(!particleMode){renderFlat(bctx);return;}
    const signature=[S.lon,S.lat,cx,cy,R,LOD_COARSE].join('/');
    if(projectedView!==signature){drawCountries(null);projectedView=signature;}
    bctx.setTransform(DPR,0,0,DPR,0,0);
    grainSurface??=createGrains();
    grainSurface(bctx);
    regions.chart(bctx,{cx,cy,R,C,RV,UV,W,H});
    if(S.grid)drawGraticule(bctx);
  }

  function drawGraticule(b) {
    var STEP = 2, lon, lat, pen, v, z, x, y;
    b.lineWidth = 0.8;
    b.strokeStyle = 'rgba(150,215,255,0.16)';
    for (lon = -180; lon < 180; lon += 30) {
      b.beginPath(); pen = false;
      for (lat = -90; lat <= 90; lat += STEP) {
        v = geoToXyz(lon, lat, TMP);
        z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
        if (z > 0.002) {
          x = cx + R * (v[0] * RV[0] + v[1] * RV[1] + v[2] * RV[2]);
          y = cy - R * (v[0] * UV[0] + v[1] * UV[1] + v[2] * UV[2]);
          if (pen) b.lineTo(x, y); else { b.moveTo(x, y); pen = true; }
        } else pen = false;
      }
      b.stroke();
    }
    for (lat = -60; lat <= 60; lat += 30) {
      b.beginPath(); pen = false;
      for (lon = -180; lon <= 180; lon += STEP) {
        v = geoToXyz(lon, lat, TMP);
        z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
        if (z > 0.002) {
          x = cx + R * (v[0] * RV[0] + v[1] * RV[1] + v[2] * RV[2]);
          y = cy - R * (v[0] * UV[0] + v[1] * UV[1] + v[2] * UV[2]);
          if (pen) b.lineTo(x, y); else { b.moveTo(x, y); pen = true; }
        } else pen = false;
      }
      b.stroke();
    }
    b.strokeStyle = 'rgba(150,215,255,0.26)';
    b.beginPath(); pen = false;
    for (lon = -180; lon <= 180; lon += STEP) {
      v = geoToXyz(lon, 0, TMP);
      z = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
      if (z > 0.002) {
        x = cx + R * (v[0] * RV[0] + v[1] * RV[1] + v[2] * RV[2]);
        y = cy - R * (v[0] * UV[0] + v[1] * UV[1] + v[2] * UV[2]);
        if (pen) b.lineTo(x, y); else { b.moveTo(x, y); pen = true; }
      } else pen = false;
    }
    b.stroke();
  }

  var borderW = 0.85;

  function drawCountries(b, farSide) {
    const faceR=editableRadius();
    var c0 = C[0], c1 = C[1], c2 = C[2];
    if (farSide) { c0 = -c0; c1 = -c1; c2 = -c2; }
    var r0 = RV[0], r1 = RV[1], r2 = RV[2];
    var u0 = UV[0], u1 = UV[1], u2 = UV[2];

    for (var oi = 0; oi < DRAW_ORDER.length; oi++) {
      var i = DRAW_ORDER[oi];
      var co = COUNTRIES[i];
      var rings = co.rings;
      var buf = co.sc;
      var n = 0, anyVis = false, hasPath = false;
      var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;

      var face = new Path2D();
      for (var ri = 0; ri < rings.length; ri++) {
        var ring = rings[ri];
        var zc = ring.cx * c0 + ring.cy * c1 + ring.cz * c2;
        // 背面剔除
        if (zc < -ring.sinR) { co.rcount[ri] = 0; continue; }
        // 环在屏幕上的近似半径（投影上限）
        var rpx = faceR * (ring.sinR < 0.999 ? ring.sinR : 1) * 1.1 + 2;
        // 亚像素的小岛直接不画（放大后会重新出现）
        if (rpx < 1.4) { co.rcount[ri] = 0; continue; }
        // 屏幕外剔除（放大时特别有效）
        var pcx = cx + faceR * (ring.cx * r0 + ring.cy * r1 + ring.cz * r2);
        var pcy = cy - faceR * (ring.cx * u0 + ring.cy * u1 + ring.cz * u2);
        if (pcx + rpx < -6 || pcx - rpx > W + 6 || pcy + rpx < -6 || pcy - rpx > H + 6) {
          co.rcount[ri] = 0;
          continue;
        }
        var xyz = ring.xyz, cnt = ring.n;
        var start = n >> 1;
        var vis = false;
        var ldx = 1, ldy = 0;
        for (var k = 0; k < cnt; k++) {
          var X = xyz[k * 3], Y = xyz[k * 3 + 1], Z = xyz[k * 3 + 2];
          var z = X * c0 + Y * c1 + Z * c2;
          var xv = X * r0 + Y * r1 + Z * r2;
          var yv = X * u0 + Y * u1 + Z * u2;
          var sx, sy, dd;
          if (z >= 0) {
            vis = true;
            sx = cx + faceR * xv; sy = cy - faceR * yv;
            dd = Math.sqrt(xv * xv + yv * yv);
            if (dd > 1e-6) { ldx = xv / dd; ldy = yv / dd; }
          } else {
            dd = Math.sqrt(xv * xv + yv * yv);
            if (dd > 1e-6) { ldx = xv / dd; ldy = yv / dd; }
            sx = cx + faceR * ldx; sy = cy - faceR * ldy;
          }
          buf[n++] = sx; buf[n++] = sy;
          if (sx < minx) minx = sx; if (sx > maxx) maxx = sx;
          if (sy < miny) miny = sy; if (sy > maxy) maxy = sy;
        }
        co.rstart[ri] = start;
        if (!vis) { n = start * 2; co.rcount[ri] = 0; continue; }
        face.moveTo(buf[start * 2], buf[start * 2 + 1]);
        for (var pi = start * 2 + 2; pi < n; pi += 2) face.lineTo(buf[pi], buf[pi + 1]);
        face.closePath();
        hasPath = anyVis = true;
        co.rcount[ri] = (n >> 1) - start;
      }

      co.n = n >> 1;
      co.vis = anyVis && hasPath;
      co.bbox = [minx, miny, maxx, maxy];
      co.face = face;
      co.tint = co.unclaimed ? '#7e8692' : S.fills[i] || PALETTE[co.colorIdx % PALETTE.length];
      co.baseTint=co.tint;
      co.lit = !flatEdition && !co.unclaimed ? markPowerAt(i) : 0;
      if (b && co.lit) {
        let hex=co.tint.slice(1);
        if(hex.length===3)hex=hex.split('').map(c=>c+c).join('');
        const rgb=parseInt(hex,16), channels=[rgb>>16,(rgb>>8)&255,rgb&255];
        const peak=Math.max(...channels), strength=1-Math.exp(-co.lit*2);
        const saturation=peak?1-Math.min(...channels)/peak:0;
        const chroma=Math.min(material.markChroma/100,1/Math.max(.00001,saturation));
        co.tint='rgb('+channels.map(c=>{
          const tint=peak?1-(1-c/peak)*chroma:0;
          return Math.round(c+(255*tint-c)*strength);
        }).join(',')+')';
      }
      if (farSide && co.vis) {
        b.fillStyle = co.tint;
        b.fill(face, 'evenodd');
      }

      var lv = co.labV;
      var lz = lv[0] * c0 + lv[1] * c1 + lv[2] * c2;
      co.lz = lz;
      if (lz > 0) {
        co.lx = cx + faceR * (lv[0] * r0 + lv[1] * r1 + lv[2] * r2);
        co.ly = cy - faceR * (lv[0] * u0 + lv[1] * u1 + lv[2] * u2);
        co.labPx = Math.sin(Math.min(co.labRad, 1.4)) * faceR * (0.35 + 0.65 * lz);
      } else {
        co.labPx = 0;
      }
    }
    if (farSide || !b) return;
    // Inner faces lie on a smaller concentric sphere. Project the connecting
    // walls before the caps so shared borders never obscure a neighbouring cap.
    if (material.depth > 0) drawInlayWalls(b);
    for (var k = 0; k < DRAW_ORDER.length; k++) {
      var top = COUNTRIES[DRAW_ORDER[k]];
      if (top.vis) paintCountryFace(b, top);
    }
  }

  var wallAtlas = document.createElement('canvas');
  var wallCtx = wallAtlas.getContext('2d');

  // The shell cross sections are concentric: for an orthographic camera their
  // projected coordinates differ by a uniform scale about the sphere centre.
  // Batch the country silhouettes once, then composite slices back to front.
  function drawInlayWalls(g) {
    var inset = material.depth * .00093;
    var left = Math.max(0, Math.floor(cx - R)), top = Math.max(0, Math.floor(cy - R));
    // At high zoom an offscreen coast can enter the view on an inner slice.
    var margin = Math.ceil(Math.max(W, H) * inset);
    left -= margin; top -= margin;
    var width = Math.min(W, Math.ceil(cx + R)) + margin - left;
    var height = Math.min(H, Math.ceil(cy + R)) + margin - top;
    var scale = Math.min(DPR, 1.25);
    var w = Math.ceil(width * scale), h = Math.ceil(height * scale);
    if (wallAtlas.width !== w || wallAtlas.height !== h) {
      wallAtlas.width = w; wallAtlas.height = h;
    }
    var a = wallCtx;
    a.setTransform(scale,0,0,scale,-left * scale,-top * scale);
    a.clearRect(left, top, width + 1, height + 1);
    for (var i = 0; i < DRAW_ORDER.length; i++) {
      var co = COUNTRIES[DRAW_ORDER[i]];
      if (!co.vis) continue;
      a.fillStyle = co.tint; a.fill(co.face, 'evenodd');
    }
    a.globalCompositeOperation = 'source-atop';
    a.fillStyle = 'rgba(6,13,34,.43)'; a.fillRect(left,top,width,height);
    a.globalCompositeOperation = 'source-over';
    var slices = Math.min(56, Math.max(2, Math.ceil(Math.min(R,W) * inset / .9)));
    for (var layer = 0; layer < slices; layer++) {
      var s = 1 - inset * (1 - layer / slices);
      g.drawImage(wallAtlas,cx + (left - cx) * s,cy + (top - cy) * s,width * s,height * s);
    }
  }

  function paintCountryFace(g, co) {
    g.fillStyle=co.tint;
    if (co.lit) {
      const span=Math.max(3,co.labPx), v=co.labV;
      const lat=Math.asin(v[1]), lon=Math.atan2(v[2],v[0]), reach=Math.sin(Math.min(1.4,co.labRad));
      const point=geoScreen((lon+material.panelEast*.01*reach/Math.max(.05,Math.cos(lat)))*R2D,
        Math.max(-89.9,Math.min(89.9,(lat+material.panelNorth*.01*reach)*R2D)));
      const x=point?point[0]:co.lx, y=point?point[1]:co.ly;
      const field=g.createRadialGradient(x,y,0,x,y,span*(1.25+material.panelGap*.005));
      field.addColorStop(0,co.tint);
      field.addColorStop(.55,'color-mix(in srgb,'+co.tint+' 87%, '+co.baseTint+')');
      field.addColorStop(1,co.baseTint);
      g.fillStyle=field;
    }
    g.fill(co.face, 'evenodd');
    g.lineJoin = 'round';
    if (co.name === window.planetMapProfile.priority) {
      g.strokeStyle = co.tint;
      g.lineWidth = Math.min(7, Math.max(1, R * .0015));
      g.stroke(co.face);
    }
    g.strokeStyle = 'rgba(8,13,29,.70)';
    g.lineWidth = .5; g.stroke(co.face);
    if (co.lit && material.markEdge>0) {
      g.save();g.globalAlpha=Math.min(1,co.lit*material.markEdge/100);g.clip(co.face,'evenodd');g.shadowColor=g.strokeStyle=co.tint;
      g.shadowBlur=4+6*co.lit;g.lineWidth=1+2*co.lit;g.stroke(co.face);g.restore();
    }
    if (material.depth && material.reflection) {
      g.save(); g.clip(co.face, 'evenodd');
      g.translate(.55,.8);
      g.strokeStyle = 'rgba(230,247,255,' + material.reflection * .005 + ')';
      g.lineWidth = .45 + material.depth * .015; g.stroke(co.face);
      g.restore();
    }
  }
  /* ---------------- 涂鸦 ---------------- */
  function strokeAddPoint(st, lonlat) {
    st.pts.push(lonlat[0], lonlat[1]);
    st.n++;
    st._built = false;
  }

  function strokeXyz(st) {
    if (st._built && st._xyzN === st.n) return st._xyz;
    if (!st._xyz || st._xyz.length < st.n * 3) {
      st._xyz = new Float32Array(Math.max(64, st.n * 3 * 2));
    }
    var a = st._xyz, p = st.pts;
    for (var i = 0; i < st.n; i++) {
      var lon = p[i * 2] * D2R, lat = p[i * 2 + 1] * D2R, cl = Math.cos(lat);
      a[i * 3] = cl * Math.cos(lon);
      a[i * 3 + 1] = Math.sin(lat);
      a[i * 3 + 2] = cl * Math.sin(lon);
    }
    st._built = true;
    st._xyzN = st.n;
    return a;
  }

  function projectStroke(st) {
    const faceR=editableRadius();
    if (st.n < 1) return false;
    var a = strokeXyz(st);
    var n = st.n;
    if (!st._b || st._b.length < n * 3) {
      st._b = new Float32Array(n * 3 + 64);
      st._v = new Uint8Array(n + 8);
    }
    var b = st._b, v = st._v;
    var c0 = C[0], c1 = C[1], c2 = C[2];
    var r0 = RV[0], r1 = RV[1], r2 = RV[2];
    var u0 = UV[0], u1 = UV[1], u2 = UV[2];
    var any = false;
    for (var i = 0; i < n; i++) {
      var X = a[i * 3], Y = a[i * 3 + 1], Z = a[i * 3 + 2];
      var z = X * c0 + Y * c1 + Z * c2;
      var xv = X * r0 + Y * r1 + Z * r2;
      var yv = X * u0 + Y * u1 + Z * u2;
      if (z > 0) {
        b[i * 3] = cx + faceR * xv;
        b[i * 3 + 1] = cy - faceR * yv;
        var kp = (st.pw && st.pw[i] !== undefined) ? st.pw[i] / 255 : 1;
        b[i * 3 + 2] = Math.max(0.35, st.aw * faceR * z * kp);
        v[i] = 1; any = true;
      } else {
        v[i] = 0;
      }
    }
    return any;
  }

  /* 线宽量化分档：细线小步、粗线大步，兼顾笔锋平滑与绘制次数 */
  function quantW(v) {
    if (v < 1) v = 1;
    var q = v < 6 ? 0.5 : (v < 16 ? 1 : 2.5);
    return Math.max(1, Math.round(v / q) * q);
  }

  function particleGrain(n) {
    var x = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  /* 粒子模式的笔迹不是实色贴纸：柔光晕开、压力笔芯与颜料颗粒共同沉积。 */
  function drawParticleStroke(g, st) {
    var b = st._b, v = st._v, n = st.n;
    g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
    var ink = '#ffffff';
    g.strokeStyle = ink; g.fillStyle = ink; g.globalCompositeOperation = 'lighter';
    if (n === 1) {
      if (v[0]) {
        var radius = Math.max(0.8, b[2] / 2);
        g.globalAlpha = 0.09; g.shadowColor = ink; g.shadowBlur = 12;
        g.beginPath(); g.arc(b[0], b[1], radius * 1.9, 0, TAU); g.fill();
        g.shadowBlur = 0; g.globalAlpha = 0.48;
        g.beginPath(); g.arc(b[0], b[1], radius * 0.62, 0, TAU); g.fill();
        for (var d = 0; d < 9; d++) {
          var angle = particleGrain(d + 3) * TAU, spread = radius * (0.4 + particleGrain(d + 17));
          g.globalAlpha = 0.16 + particleGrain(d + 31) * 0.30;
          g.beginPath(); g.arc(b[0] + Math.cos(angle) * spread, b[1] + Math.sin(angle) * spread,
            0.35 + particleGrain(d + 49) * 0.65, 0, TAU); g.fill();
        }
      }
      g.restore(); return;
    }
    function pass(widthScale, alpha) {
      g.globalAlpha = alpha;
      var i = 0;
      while (i < n - 1) {
        if (!(v[i] && v[i + 1])) { i++; continue; }
        var qw = quantW((b[i * 3 + 2] + b[i * 3 + 5]) * 0.5);
        g.beginPath(); g.moveTo(b[i * 3], b[i * 3 + 1]);
        var j = i;
        while (j < n - 1) {
          if (!(v[j] && v[j + 1])) break;
          var wj = quantW((b[j * 3 + 2] + b[j * 3 + 5]) * 0.5);
          if (wj !== qw) break;
          g.lineTo(b[j * 3 + 3], b[j * 3 + 4]); j++;
        }
        g.lineWidth = Math.max(0.45, qw * widthScale); g.stroke(); i = j > i ? j : i + 1;
      }
    }
    g.shadowColor = ink; g.shadowBlur = 10; pass(2.25, 0.065);
    g.shadowBlur = 0; pass(0.48, 0.34);

    var budget = 900, stride = Math.max(1, Math.ceil(n / 320));
    for (var i = 0; i < n - 1 && budget > 0; i += stride) {
      if (!(v[i] && v[i + 1])) continue;
      var x0 = b[i * 3], y0 = b[i * 3 + 1], x1 = b[i * 3 + 3], y1 = b[i * 3 + 4];
      var dx = x1 - x0, dy = y1 - y0, length = Math.hypot(dx, dy);
      if (length < 0.2) continue;
      var nx = -dy / length, ny = dx / length, width = (b[i * 3 + 2] + b[i * 3 + 5]) * 0.5;
      var count = Math.min(14, Math.max(1, Math.ceil(length / 3)));
      for (var k = 0; k <= count && budget > 0; k++, budget--) {
        var t = k / count, key = i * 37 + k * 11 + n * 0.17;
        var side = (particleGrain(key) - 0.5) * width * 1.32;
        var along = (particleGrain(key + 5) - 0.5) * 1.8;
        var x = x0 + dx * t + nx * side + dx / length * along;
        var y = y0 + dy * t + ny * side + dy / length * along;
        var grain = particleGrain(key + 9);
        g.globalAlpha = 0.13 + grain * 0.40;
        g.beginPath(); g.arc(x, y, 0.28 + grain * Math.min(1.05, 0.35 + width * 0.07), 0, TAU); g.fill();
      }
    }
    g.restore();
  }

  function drawStroke(g, st) {
    if (!projectStroke(st)) return;
    if(st.brushKind==='grain'){drawParticleStroke(g,st);return;}
    g.save();
    if (st.brushKind==='fiber') {
      // Cladding, coloured core and a narrow line of escaping light.
      g.shadowColor=st.col;
      g.shadowBlur=Math.min(14,Math.max(2,st.aw*editableRadius()*.6));
      drawStrokeLayer(g,st,1.8,st.col,.20);
      g.shadowBlur=0;
      drawStrokeLayer(g,st,1.08,st.col,.64);
      drawStrokeLayer(g,st,.55,st.col,1);
      drawStrokeLayer(g,st,.18,'#fffaf2',.88);
    } else if (st.brushKind==='engrave' || st.brushKind==='metal') {
      let lx=-.65,ly=-.76,lamp='#fff4df';
      if (material.lighting===4 && material.roomLights?.length) {
        const key=material.roomLights.reduce((a,b)=>a.power>=b.power?a:b);
        const len=Math.hypot(key.x,key.y);
        if (len>.01){lx=key.x/len;ly=-key.y/len;}
        lamp=key.color;
      }
      if (st.brushKind==='engrave') {
        // The recessed edge facing the key is in shadow; the opposite lip catches it.
        drawStrokeLayer(g,st,.82,'#17222f',.65,lx*.16,ly*.16);
        drawStrokeLayer(g,st,.66,lamp,.80,-lx*.21,-ly*.21);
        drawStrokeLayer(g,st,.48,st.col,.60);
      } else {
        const span=editableRadius();
        const stripe=g.createLinearGradient(cx-lx*span,cy-ly*span,cx+lx*span,cy+ly*span);
        stripe.addColorStop(0,'#19212b');stripe.addColorStop(.31,st.col);
        stripe.addColorStop(.47,lamp);stripe.addColorStop(.54,st.col);
        stripe.addColorStop(.71,'#39333a');stripe.addColorStop(.88,lamp);stripe.addColorStop(1,st.col);
        drawStrokeLayer(g,st,1,'#30272b',.94);
        drawStrokeLayer(g,st,.78,stripe,1);
        drawStrokeLayer(g,st,.19,lamp,.70,lx*.21,ly*.21);
      }
    } else drawStrokeLayer(g,st,1,st.col,1);
    g.restore();
  }

  function drawStrokeLayer(g,st,scale,colour,opacity,dx=0,dy=0) {
    const b=st._b,v=st._v,n=st.n;
    g.globalAlpha=opacity;
    g.strokeStyle=g.fillStyle=colour;
    g.lineCap=g.lineJoin='round';

    if (n === 1) {
      if (v[0]) { g.beginPath(); g.arc(b[0]+dx*b[2], b[1]+dy*b[2], Math.max(0.6, b[2] / 2)*scale, 0, TAU); g.fill(); }
      return;
    }

    var i = 0;
    while (i < n - 1) {
      if (!(v[i] && v[i + 1])) { i++; continue; }
      var qw = quantW((b[i * 3 + 2] + b[i * 3 + 5]) * 0.5);
      g.beginPath();
      g.moveTo(b[i*3]+dx*b[i*3+2], b[i*3+1]+dy*b[i*3+2]);
      var j = i;
      while (j < n - 1) {
        if (!(v[j] && v[j + 1])) break;
        var wj = quantW((b[j * 3 + 2] + b[j * 3 + 5]) * 0.5);
        if (wj !== qw) break;
        g.lineTo(b[j*3+3]+dx*b[j*3+5], b[j*3+4]+dy*b[j*3+5]);
        j++;
      }
      g.lineWidth = qw*scale;
      g.stroke();
      i = j > i ? j : i + 1;
    }
  }

  /* ---------------- 国家标记：多人累积发光 ---------------- */

  function markPowerAt(ci) {
    const real=S.marks[ci] || 0;
    const n=markTestUI?markTestUI.countFor(ci,real):real;
    return window.MarkLight.brightness(material.markCurve,n)/100;
  }

  function strokeCountryPath(g, co) {
    g.beginPath();
    for (var ri = 0; ri < co.rings.length; ri++) {
      var cnt = co.rcount[ri];
      if (cnt < 3) continue;
      var s = co.rstart[ri];
      g.moveTo(co.sc[s * 2], co.sc[s * 2 + 1]);
      for (var k = 1; k < cnt; k++) g.lineTo(co.sc[(s + k) * 2], co.sc[(s + k) * 2 + 1]);
      g.closePath();
    }
  }

  function drawHoverHighlight(g, hi) {
    var co = COUNTRIES[hi];
    if (!co || !co.vis) return;
    if (flatEdition) {
      g.save();g.strokeStyle='#fff';g.lineWidth=1.3;g.stroke(co.face);g.restore();return;
    }
    g.save();
    const clipped = priorityIndex >= 0 && hi !== priorityIndex && clipOutsidePriority(g);
    var p = new Path2D();
    for (var ri = 0; ri < co.rings.length; ri++) {
      var cnt = co.rcount[ri];
      if (cnt < 3) continue;
      var s = co.rstart[ri];
      p.moveTo(co.sc[s * 2], co.sc[s * 2 + 1]);
      for (var k = 1; k < cnt; k++) p.lineTo(co.sc[(s + k) * 2], co.sc[(s + k) * 2 + 1]);
      p.closePath();
    }
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 1.3;
    g.stroke(p);
    if (clipped) { strokeCountryPath(g, COUNTRIES[priorityIndex]); g.stroke(); }
    g.restore();
  }

  /* ---------------- 文字标注：小标签 + 聚合 ---------------- */
  var LABEL_LAYOUT = [];
  var LABEL_HOVER = -1;
  var labelPop = null, labelPopIdx = -1, labelInput = null, labelDraft = null;

  function layoutLabelPins() {
    var raw = [];
    for (var i = 0; i < S.labels.length; i++) {
      var l = S.labels[i];
      var s = geoScreen(l.lon, l.lat);
      if (!s) continue;
      if (s[0] < -30 || s[0] > W + 30 || s[1] < -30 || s[1] > H + 30) continue;
      raw.push({ x: s[0], y: s[1], items: [l] });
    }
    var res = [];
    for (var k = 0; k < raw.length; k++) {
      var it = raw[k], hit = null;
      for (var j = 0; j < res.length; j++) {
        var dx = res[j].x - it.x, dy = res[j].y - it.y;
        if (dx * dx + dy * dy < 36 * 36) { hit = res[j]; break; }
      }
      if (hit) {
        var c = hit.items.length;
        hit.x = (hit.x * c + it.x) / (c + 1);
        hit.y = (hit.y * c + it.y) / (c + 1);
        hit.items.push(it.items[0]);
      } else {
        res.push(it);
      }
    }
    return res;
  }

  function drawLabelPins(g) {
    LABEL_LAYOUT = layoutLabelPins();
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    for (var i = 0; i < LABEL_LAYOUT.length; i++) {
      var cl = LABEL_LAYOUT[i];
      var single = cl.items.length === 1;
      var hov = LABEL_HOVER === i;
      var r = single ? 9 : 11.5;
      g.beginPath();
      g.arc(cl.x, cl.y, r + (hov ? 1.4 : 0), 0, TAU);
      g.fillStyle = 'rgba(10,17,27,0.93)';
      g.shadowColor = 'rgba(0,0,0,0.6)';
      g.shadowBlur = 9;
      g.fill();
      g.shadowBlur = 0;
      g.lineWidth = single ? 1.8 : 2;
      g.strokeStyle = single
        ? (hov ? '#cdefff' : 'rgba(150,220,255,0.92)')
        : (hov ? '#ffeeb0' : 'rgba(255,209,102,0.95)');
      g.stroke();
      if (single) {
        g.fillStyle = hov ? '#eaf9ff' : '#9fe0ff';
        g.font = '700 10px system-ui,-apple-system,sans-serif';
        g.fillText('T', cl.x, cl.y + 0.5);
      } else {
        g.fillStyle = hov ? '#fff6d6' : '#ffe0a0';
        g.font = '700 11.5px system-ui,-apple-system,sans-serif';
        g.fillText(String(cl.items.length), cl.x, cl.y + 0.5);
      }
    }
    g.restore();
  }

  function pickLabelPin(mx, my, shrink) {
    for (var i = LABEL_LAYOUT.length - 1; i >= 0; i--) {
      var cl = LABEL_LAYOUT[i];
      var r = (cl.items.length > 1 ? 13 : 11) + 4 - (shrink || 0);
      if (r < 4) r = 4;
      var dx = cl.x - mx, dy = cl.y - my;
      if (dx * dx + dy * dy <= r * r) return i;
    }
    return -1;
  }

  function ensureLabelDOM() {
    if (!labelPop) {
      labelPop = document.createElement('div');
      labelPop.className = 'label-pop';
      labelPop.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      labelPop.addEventListener('click', function (e) {
        var b = e.target && e.target.closest ? e.target.closest('.lp-del') : null;
        if (!b) return;
        removeLabel(b.getAttribute('data-id'), true);
      });
      document.body.appendChild(labelPop);
    }
    if (!labelInput) {
      labelInput = document.createElement('input');
      labelInput.className = 'label-input';
      labelInput.maxLength = 120;
      labelInput.setAttribute('placeholder', '写点什么 · 回车保存');
      labelInput.addEventListener('keydown', function (e) {
        e.stopPropagation();
        if (e.key === 'Enter') commitLabel();
        else if (e.key === 'Escape') cancelLabel();
      });
      labelInput.addEventListener('blur', function () {
        if (labelDraft) commitLabel();
      });
      document.body.appendChild(labelInput);
    }
  }

  function openLabelInput(pt) {
    ensureLabelDOM();
    var geo = screenToGeo(pt.x, pt.y);
    if (!geo) return;
    closeLabelPop();
    labelDraft = { lon: geo[0], lat: geo[1], c: pickCountry(pt.x, pt.y) };
    labelInput.value = '';
    var halfW = Math.min(160, W / 2 - 12);
    labelInput.style.left = Math.round(Math.min(Math.max(halfW, pt.x), W - halfW)) + 'px';
    labelInput.style.top = Math.round(Math.min(Math.max(48, pt.y - 8), H - 30)) + 'px';
    labelInput.classList.add('show');
    setTimeout(function () { if (labelInput) labelInput.focus(); }, 20);
  }

  function hideLabelInput() {
    labelDraft = null;
    if (!labelInput) return;
    labelInput.classList.remove('show');
    labelInput.blur();
  }

  function cancelLabel() { hideLabelInput(); }

  function commitLabel() {
    if (!labelInput || !labelDraft) { hideLabelInput(); return; }
    var text = (labelInput.value || '').trim();
    var d = labelDraft;
    hideLabelInput();
    if (!text) return;
    var l = {
      id: newStrokeId(), owner: mySid(),
      lon: d.lon, lat: d.lat, c: d.c,
      text: text.slice(0, 120), t: Date.now()
    };
    // 点在国家上时，标签一律收束到该国国土重心，避免同国多条标签散落各处
    if (d.c >= 0 && COUNTRIES[d.c]) {
      var v = COUNTRIES[d.c].labV;
      l.lat = Math.asin(Math.max(-1, Math.min(1, v[1]))) * R2D;
      l.lon = Math.atan2(v[2], v[0]) * R2D;
    }
    S.labels.push(l);
    if (HOOKS && HOOKS.labelAdd) HOOKS.labelAdd(l);
    needRender = true;
  }

  function removeLabel(id, notify) {
    for (var i = S.labels.length - 1; i >= 0; i--) {
      if (S.labels[i].id !== id) continue;
      var l = S.labels.splice(i, 1)[0];
      if (notify && HOOKS && HOOKS.labelDel) HOOKS.labelDel(l);
    }
    closeLabelPop();
    needRender = true;
  }

  function labelMeta(l) {
    var bits = [];
    if (l.c >= 0 && COUNTRIES[l.c]) bits.push(COUNTRIES[l.c].cn || COUNTRIES[l.c].name);
    if (l.t) {
      var dt = new Date(l.t);
      bits.push((dt.getMonth() + 1) + '/' + dt.getDate() + ' ' +
        ('0' + dt.getHours()).slice(-2) + ':' + ('0' + dt.getMinutes()).slice(-2));
    }
    var s = escapeHtml(bits.join(' · '));
    if (l.owner === mySid() || (HOOKS && HOOKS.isAdmin && HOOKS.isAdmin())) {
      s += ' <button class="lp-del" data-id="' + escapeHtml(l.id) + '">删除</button>';
    }
    return s;
  }

  function renderLabelPop() {
    var cl = LABEL_LAYOUT[labelPopIdx];
    if (!cl || !labelPop) return;
    var html = '';
    if (cl.items.length === 1) {
      html = '<div class="lp-text">' + escapeHtml(cl.items[0].text) + '</div>' +
        '<div class="lp-meta">' + labelMeta(cl.items[0]) + '</div>';
    } else {
      html = '<div class="lp-head">这里叠了 ' + cl.items.length + ' 条标注</div>';
      for (var i = 0; i < cl.items.length; i++) {
        var it = cl.items[i];
        html += '<div class="lp-item"><div class="lp-text">' + escapeHtml(it.text) +
          '</div><div class="lp-meta">' + labelMeta(it) + '</div></div>';
      }
    }
    labelPop.innerHTML = html;
  }

  function positionLabelPop() {
    if (labelPopIdx < 0 || !labelPop) return;
    var cl = LABEL_LAYOUT[labelPopIdx];
    if (!cl) { closeLabelPop(); return; }
    var w = labelPop.offsetWidth || 240;
    var h = labelPop.offsetHeight || 70;
    // 整块气泡都要在视口内：贴边也不裁切
    var half = Math.min(w / 2, W / 2 - 12);
    var x = Math.min(Math.max(12 + half, cl.x), W - 12 - half);
    var y = cl.y - 18 - h;
    if (y < 10) y = cl.y + 22;
    y = Math.max(10, Math.min(y, H - 12 - h));
    labelPop.style.left = Math.round(x) + 'px';
    labelPop.style.top = Math.round(y) + 'px';
  }

  function openLabelPop(idx) {
    ensureLabelDOM();
    labelPopIdx = idx;
    renderLabelPop();
    labelPop.classList.add('show');
    positionLabelPop();
  }

  function closeLabelPop() {
    labelPopIdx = -1;
    if (labelPop) labelPop.classList.remove('show');
  }

  /* ---------------- 管理员：按人删标记 ---------------- */
  var markPop = null, markPopC = -1, markPopPos = { x: 0, y: 0 };

  function ensureMarkPop() {
    if (markPop) return;
    markPop = document.createElement('div');
    markPop.className = 'label-pop mark-pop';
    markPop.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    markPop.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('.mp-del') : null;
      if(e.target.closest('.mp-test')){const ci=markPopC;closeMarkPop();openMarkTest(ci);return;}
      if (!b) return;
      removeMarkBy(markPopC, b.getAttribute('data-n'));
    });
    document.body.appendChild(markPop);
  }

  function renderMarkPop() {
    if (!markPop || markPopC < 0) return;
    var c = markPopC;
    var by = S.marksBy[c] || [];
    var co = COUNTRIES[c];
    var label = co ? (co.cn || co.name) : ('国家 ' + c);
    var html = '<div class="lp-head">' + escapeHtml(label) + ' · ' + by.length + ' 人标记</div>';
    if (!by.length) {
      html += '<div class="lp-meta">现在没有人标记这个国家</div>';
    } else {
      for (var i = 0; i < by.length; i++) {
        html += '<div class="mp-row"><span class="mp-name">' + escapeHtml(by[i]) +
          '</span><button class="lp-del mp-del" data-n="' + escapeHtml(by[i]) + '">删除</button></div>';
      }
    }
    if(canTestMarks())html+='<button type="button" class="lp-del mp-test">测试点亮次数</button>';
    markPop.innerHTML = html;
    positionMarkPop();
  }

  function positionMarkPop() {
    if (!markPop || markPopC < 0) return;
    var w = markPop.offsetWidth || 200, h = markPop.offsetHeight || 80;
    var half = Math.min(w / 2, W / 2 - 12);
    var x = Math.min(Math.max(12 + half, markPopPos.x), W - 12 - half);
    var y = markPopPos.y - 16 - h;
    if (y < 10) y = markPopPos.y + 22;
    y = Math.max(10, Math.min(y, H - 12 - h));
    markPop.style.left = Math.round(x) + 'px';
    markPop.style.top = Math.round(y) + 'px';
  }

  function openMarkPop(ci, pt) {
    ensureMarkPop();
    markPopC = ci;
    markPopPos = { x: pt.x, y: pt.y };
    renderMarkPop();
    markPop.classList.add('show');
  }

  function closeMarkPop() {
    markPopC = -1;
    if (markPop) markPop.classList.remove('show');
  }

  function removeMarkBy(ci, name) {
    var by = S.marksBy[ci] || [];
    var i = by.indexOf(name);
    if (i >= 0) by.splice(i, 1);
    if (by.length) {
      S.marks[ci] = by.length;
      S.marksBy[ci] = by;
    } else {
      delete S.marks[ci];
      delete S.marksBy[ci];
    }
    baseDirty = true;
    needRender = true;
    if (HOOKS && HOOKS.markRemove) HOOKS.markRemove(ci, name);
    renderMarkPop();
  }

  function toggleMark(ci) {
    if (ci < 0) return;
    var on = !S.marksMine[ci];
    if (on) {
      S.marks[ci] = (S.marks[ci] || 0) + 1;
      S.marksMine[ci] = true;
    } else {
      S.marks[ci] = Math.max(0, (S.marks[ci] || 0) - 1);
      delete S.marksMine[ci];
      if (!S.marks[ci]) delete S.marks[ci];
    }
    baseDirty = true;
    needRender = true;
    if (HOOKS && HOOKS.mark) HOOKS.mark(ci, on);
  }

  /* ---------------- 合成 ---------------- */
  function render() {
    if (builtAngle !== material.turnAngle || builtStraight !== material.straightCut || builtRadius !== material.turnRadius || builtSmoothness !== material.smoothness || builtGeneralization !== material.generalization) buildWorld();
    updateBasis();
    applyLOD();
    if (baseDirty) { renderBase(); baseDirty = false; }

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.drawImage(base, 0, 0, W, H);
    if(openingLamp)window.planetOpening.shadeCanvas(ctx,cx,cy,R,openingLamp);

    ctx.save();
    ctx.beginPath();ctx.arc(cx,cy,editableRadius(),0,TAU);ctx.clip();

    var hov = S.hover;
    var hovValid = !particleMode && !optics?.ready && hov >= 0 && COUNTRIES[hov] && COUNTRIES[hov].vis;
    if (hovValid) drawHoverHighlight(ctx, hov);

    // Keep ink, labels and gestures on the editable face of the crystal.
    for (var i = 0; i < S.strokes.length; i++) drawStroke(ctx, S.strokes[i]);
    if (S.draft) drawStroke(ctx, S.draft);

    if (S.showNames) drawLabels(ctx);
    ctx.restore();

    // 标签小圆点画在裁剪层之外：贴到球体边缘也不会被切掉
    drawLabelPins(ctx);

    if (labelPopIdx >= 0) positionLabelPop();

    if (mouse.over && (S.tool === 'brush' || S.tool === 'eraser') && !S.spin) {
      var rr = Math.max(2, S.brush / 2);
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, rr + 2.5, 0, TAU);
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(mouse.x, mouse.y, rr, 0, TAU);
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  function drawLabels(g) {
    var list = [], i;
    for (i = 0; i < COUNTRIES.length; i++) {
      var co = COUNTRIES[i];
      if (!co.vis || co.labPx < 16 || co.lz < 0.20) continue;
      if (co.unclaimed || (particleMode && regions.isLiftedCountry(i))) continue;
      list.push(co);
    }
    list.sort(function (a, b) { return b.labPx - a.labPx; });

    var placed = [];
    var fs = Math.max(9.5, Math.min(12.5, Math.sqrt(R) * 0.44));
    g.font = '600 ' + fs.toFixed(1) + 'px system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';

    for (var j = 0; j < list.length; j++) {
      var c = list[j];
      var label = document.documentElement.lang==='en' ? c.name : c.cn || c.name;
      var tw = g.measureText(label).width;
      // 标签比国土还宽就不画，避免较小政区标签糊成一片
      if (c.bbox) {
        var bbw = c.bbox[2] - c.bbox[0], bbh = c.bbox[3] - c.bbox[1];
        if (tw > Math.max(bbw, bbh) * 1.7 + 6) continue;
      }
      var rect = [c.lx - tw / 2 - 2, c.ly - fs * 0.7, tw + 4, fs * 1.4];
      var clash = false;
      for (var q = 0; q < placed.length; q++) {
        var o = placed[q];
        if (rect[0] < o[0] + o[2] && rect[0] + rect[2] > o[0] &&
            rect[1] < o[1] + o[3] && rect[1] + rect[3] > o[1]) { clash = true; break; }
      }
      if (clash) continue;
      placed.push(rect);

      var a = Math.min(1, c.labPx / 40) * Math.min(1, (c.lz - 0.20) / 0.34);
      if (a <= 0.03) continue;
      g.globalAlpha = a * 0.96;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(3,9,17,0.82)';
      g.strokeText(label, c.lx, c.ly);
      g.fillStyle = 'rgba(255,255,255,0.95)';
      g.fillText(label, c.lx, c.ly);
      g.globalAlpha = 1;
    }
  }

  /* ---------------- 命中测试 ---------------- */
  function pointInRing(px, py, buf, start, cnt) {
    var inside = false;
    var j = cnt - 1;
    for (var i = 0; i < cnt; i++) {
      var xi = buf[(start + i) * 2], yi = buf[(start + i) * 2 + 1];
      var xj = buf[(start + j) * 2], yj = buf[(start + j) * 2 + 1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
      j = i;
    }
    return inside;
  }

  function pickCountry(mx, my) {
    var best = -1, bestA = Infinity;
    for (var i = 0; i < COUNTRIES.length; i++) {
      var co = COUNTRIES[i];
      if (!co.vis || !co.bbox || co.unclaimed) continue;
      var bb = co.bbox;
      if (mx < bb[0] || mx > bb[2] || my < bb[1] || my > bb[3]) continue;
      var inside = false;
      for (var ri = 0; ri < co.rings.length; ri++) {
        var cnt = co.rcount[ri];
        if (cnt < 3) continue;
        if (pointInRing(mx, my, co.sc, co.rstart[ri], cnt)) inside = !inside;
      }
      if (inside) {
        var a = 0;
        for (var q = 0; q < co.rings.length; q++) a += co.rings[q].area;
        if (a < bestA) { bestA = a; best = i; }
      }
    }
    return best;
  }

  /* ---------------- 历史 ---------------- */
  var undoStack = [], redoStack = [];
  function snapshot() {
    return { strokes: S.strokes.slice(), fills: Object.assign({}, S.fills) };
  }
  function pushUndo() {
    if (EXT_HIST) return;
    undoStack.push(snapshot());
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }
  function restore(s) {
    S.strokes = s.strokes;
    S.fills = s.fills;
    baseDirty = true;
    needRender = true;
  }
  function undo() {
    if (EXT_HIST) { if (HOOKS && HOOKS.undo) HOOKS.undo(); return; }
    if (!undoStack.length) return;
    redoStack.push(snapshot());
    restore(undoStack.pop());
  }
  function redo() {
    if (EXT_HIST) { if (HOOKS && HOOKS.redo) HOOKS.redo(); return; }
    if (!redoStack.length) return;
    undoStack.push(snapshot());
    restore(redoStack.pop());
  }
  /* ---------------- 交互 ---------------- */
  var drag = null;
  var inertia = { vx: 0, vy: 0, on: false };

  function setTool(t) {
    S.tool = t;
    var els = document.querySelectorAll('.tool');
    for (var i = 0; i < els.length; i++) {
      var active = els[i].dataset.tool === t;
      els[i].classList.toggle('on', active);
      els[i].setAttribute('aria-pressed', String(active));
    }
    clearPendingTap();
    document.getElementById('brushOptions').hidden = t !== 'brush';
    canvas.className = { brush:'drawing', eraser:'erasing', fill:'filling' }[t] || '';
    if (labelDraft) cancelLabel();
    closeLabelPop();
    closeMarkPop();
    needRender = true;
  }

  function pointerPos(e) {
    var r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /* ---------- 双指缩放 ---------- */
  function commitDraftNow() {
    var st = S.draft;
    S.draft = null;
    if (!st || st.n < 2) return;
    st._built = false;
    S.strokes.push(st);
    if (HOOKS && HOOKS.strokeCommit) HOOKS.strokeCommit(st);
  }

  function startPinch() {
    // 第三根手指 / 已有笔画：收尾进入缩放
    if (S.draft) {
      if (S.draft.n >= 4) commitDraftNow(); else S.draft = null;
    }
    if(regions?.isDragging())regions.end();
    drag = null;
    inertia.on = false;
    if (labelDraft) cancelLabel();
    closeLabelPop();
    closeMarkPop();
    pinch = { d0: Math.max(14, pinchDist()), z0: S.zoom };
    needRender = true;
  }

  function updatePinch() {
    if (!pinch) return;
    var d = pinchDist();
    if (d < 14) return;
    var z = pinch.z0 * (d / pinch.d0);
    if (z < 0.62) z = 0.62;
    if (z > MAX_ZOOM) z = MAX_ZOOM;
    if (Math.abs(z - S.zoom) < 0.0015) return;
    S.zoom = z;
    if (S.spin && z>=2.6) { S.spin=false; syncChips(); }
    zoomGesture();
    R = baseR * z;
    buildGradients();
    baseDirty = true;
    needRender = true;
  }

  /* ---------- 笔锋：真实压力优先，没有压力就用速度 ---------- */
  function strokeAddWidth(st, e, px, py) {
    var w = 255;
    if (S.taper !== false) {
      var raw;
      if (e && e.pointerType === 'pen' && typeof e.pressure === 'number') {
        if (st._pwMode === undefined) {
          st._pwMode = 'pen';
          st._pMin = e.pressure;
          st._pMax = e.pressure;
        } else {
          if (e.pressure < st._pMin) st._pMin = e.pressure;
          if (e.pressure > st._pMax) st._pMax = e.pressure;
          // 采样一段时间后压力几乎不变 -> 这支笔不报压力，改用速度
          if (st._pwMode === 'pen' && st.n > 12 && (st._pMax - st._pMin) < 0.02) st._pwMode = 'speed';
        }
        if (st._pwMode === 'pen') {
          var pv = Math.max(0, Math.min(1, e.pressure));
          raw = 0.18 + 0.82 * Math.pow(pv, 0.65);
        }
      }
      if (raw === undefined) {
        var d = 0;
        if (st._lx !== undefined) {
          var dx = px - st._lx, dy = py - st._ly;
          d = Math.sqrt(dx * dx + dy * dy);
        }
        var s = Math.min(1, d / 17);
        raw = 1.02 - 0.5 * s;
      }
      st._lx = px; st._ly = py;
      if (st._pwLast !== undefined) raw = st._pwLast * 0.55 + raw * 0.45;
      st._pwLast = raw;
      w = Math.round(raw * 255);
      if (w < 40) w = 40;
      if (w > 255) w = 255;
    }
    if (!st.pw) st.pw = [];
    st.pw.push(w);
  }

  function onDown(e) {
    pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
    if (pinchCount() >= 2) { clearPendingTap(); startPinch(); return; }

    if (e.button === 2 || e.button === 1 || spaceDown) { startRotate(e); return; }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    var p = pointerPos(e);

    // 画笔画布优先画画；其他工具下点标签小圆点 = 展开内容
    if (S.tool === 'hand') {
      startRotate(e, true);
      return;
    }
    if (S.tool === 'fill') {
      var pi = pickLabelPin(p.x, p.y);
      if (pi >= 0) { closeMarkPop(); openLabelPop(pi); return; }
      if (labelPopIdx >= 0) closeLabelPop();
    }
    if (markPopC >= 0) closeMarkPop();

    var geo = screenToGeo(p.x, p.y);
    if (!geo) { startRotate(e); return; }

    try { canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); } catch (err) {}

    if (S.tool === 'brush') {
      if (!writable()) return;
      if (S.spin) { S.spin = false; syncChips(); }
      pushUndo();
      var st0 = {
        id: newStrokeId(), owner: mySid(),
        brushKind:S.brushKind, col: S.color, aw: Math.max(0.0008, S.brush / R),
        pts: [geo[0], geo[1]], n: 1
      };
      STR_BY_ID[st0.id] = st0;
      st0.pw = [];
      strokeAddWidth(st0, e, p.x, p.y);
      S.draft = st0;
      drag = { mode: 'draw', id: e.pointerId };
      if (HOOKS && HOOKS.strokeStart) HOOKS.strokeStart(st0);
      needRender = true;
    } else if (S.tool === 'eraser') {
      if (!writable()) return;
      pushUndo();
      drag = { mode: 'erase', id: e.pointerId, dirty: false };
      eraseAt(p.x, p.y);
    } else if (S.tool === 'fill') {
      if (!writable()) return;
      var ci = pickCountry(p.x, p.y);
      if (ci >= 0) {
        var prevFill = S.fills[ci];
        pushUndo();
        S.fills[ci] = S.color;
        if (HOOKS && HOOKS.fill) HOOKS.fill(ci, S.color, prevFill);
        baseDirty = true;
        needRender = true;
      }
    }
  }

  var pendingTap = null;
  function clearPendingTap() {
    if (pendingTap) clearTimeout(pendingTap.timer);
    pendingTap = null;
  }
  function singleTap(tap) {
    closeMarkPop(); closeLabelPop();
    if(tap.country>=0 && !COUNTRIES[tap.country].unclaimed){
      lastCountry=tap.country;
      if(markTestUI?.active){markTestUI.select(tap.country);return;}
    }
    if(markTestUI?.active)return;
    if (tap.pin >= 0) { openLabelPop(tap.pin); return; }
    if (tap.country < 0 || !writable()) return;
    if (HOOKS && HOOKS.isAdmin && HOOKS.isAdmin()) {
      openMarkPop(tap.country, tap.at);
    } else toggleMark(tap.country);
  }
  function finishTap(e) {
    const at=pointerPos(e), country=pickCountry(at.x,at.y);
    if (drag.secondTap) {
      if (writable()) openLabelInput(at);
      return;
    }
    const tap={at,country,pin:pickLabelPin(at.x,at.y),type:e.pointerType};
    pendingTap=tap;
    tap.timer=setTimeout(()=>{pendingTap=null;singleTap(tap);},350);
  }
  function startRotate(e, canTap=false) {
    let secondTap=false;
    if (pendingTap) {
      const first=pendingTap, at=pointerPos(e);
      secondTap=canTap && first.type===e.pointerType && Math.hypot(first.at.x-at.x,first.at.y-at.y)<=12;
      clearPendingTap();
      if (!secondTap && canTap) singleTap(first);
    }
    try { canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); } catch (err) {}
    drag = {
      mode: 'rotate', id: e.pointerId, canTap, secondTap,
      country: canTap && particleMode ? pickCountry(pointerPos(e).x,pointerPos(e).y) : -1,
      x: e.clientX, y: e.clientY,
      vx: 0, vy: 0, t: performance.now()
    };
    inertia.on = false;
  }

  function onMove(e) {
    if (pointers[e.pointerId]) { pointers[e.pointerId].x = e.clientX; pointers[e.pointerId].y = e.clientY; }
    if (pinch) { updatePinch(); return; }

    var p = pointerPos(e);
    mouse.x = p.x; mouse.y = p.y;
    var inDisk = (p.x-cx)*(p.x-cx)+(p.y-cy)*(p.y-cy)<=editableRadius()**2;
    mouse.over = inDisk;
    if(particleMode)regions.hover(p.x,p.y,!lowMotion && inDisk && S.tool==='hand' && !drag);

    if (drag && drag.id !== undefined && e.pointerId !== drag.id) return;

    if(drag?.mode==='lift'){
      regions.move(e.clientX-drag.x,e.clientY-drag.y);
      baseDirty=needRender=true;
      return;
    }
    if (drag && drag.mode === 'rotate') {
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (drag.canTap && Math.hypot(dx,dy) < (e.pointerType==='touch'?9:5)) return;
      if(drag.canTap && particleMode && drag.country>=0){
        drag.mode='lift';drag.canTap=false;
        regions.begin(drag.country);regions.move(dx,dy);
        S.hover=-1;tipEl.classList.remove('show');baseDirty=needRender=true;
        return;
      }
      drag.canTap=false;
      drag.x = e.clientX; drag.y = e.clientY;
      var k = R2D / R;
      S.lon -= dx * k;
      S.lat += dy * k;
      zoomGesture();
      clampLat();
      var now = performance.now();
      var dt = Math.max(4, now - drag.t);
      drag.t = now;
      drag.vx = -dx * k / dt;
      drag.vy = dy * k / dt;
      baseDirty = true;
      needRender = true;
      return;
    }

    if (drag && drag.mode === 'draw') {
      var geo = screenToGeo(p.x, p.y);
      if (geo && S.draft && S.draft.n < 6000) {
        var lx = S.draft.pts[(S.draft.n - 1) * 2];
        var ly = S.draft.pts[(S.draft.n - 1) * 2 + 1];
        if (Math.abs(geo[0] - lx) + Math.abs(geo[1] - ly) > 0.05) {
          strokeAddPoint(S.draft, geo);
          strokeAddWidth(S.draft, e, p.x, p.y);
          if (HOOKS && HOOKS.strokePoint) HOOKS.strokePoint(S.draft);
          needRender = true;
        }
      }
      return;
    }

    if (drag && drag.mode === 'erase') { eraseAt(p.x, p.y); return; }

    // 标签小圆点的悬停态
    var ph = (S.tool === 'brush' || S.tool === 'eraser') ? -1 : pickLabelPin(p.x, p.y);
    if (ph !== LABEL_HOVER) {
      LABEL_HOVER = ph;
      needRender = true;
    }
    canvas.style.cursor = ph >= 0 ? 'pointer' : '';

    var h = -1;
    if (inDisk && (S.tool === 'fill' || S.tool === 'brush' || S.tool === 'hand')) {
      h = pickCountry(p.x, p.y);
    }
    if (h !== S.hover) {
      S.hover = h;
      updateTip();
    } else if (inDisk) {
      updateTipPos();
    }
    needRender = true;
  }

  function onUp(e) {
    delete pointers[e.pointerId];
    if (pinch) {
      if (pinchCount() < 2) { pinch = null; }
      needRender = true;
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    var mode = drag.mode;
    if(mode==='lift'){regions.end();baseDirty=true;}
    if (mode === 'draw') {
      if (S.draft && S.draft.n >= 1) {
        S.draft._built = false;
        S.strokes.push(S.draft);
        if (HOOKS && HOOKS.strokeCommit) HOOKS.strokeCommit(S.draft);
      }
      S.draft = null;
    } else if (mode === 'erase') {
      if (!drag.dirty) { undoStack.pop(); }
    } else if (mode === 'rotate' && e.type !== 'pointercancel') {
      if (drag.canTap && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<(e.pointerType==='touch'?9:5)) finishTap(e);
      if (Math.abs(drag.vx) > 0.00010 || Math.abs(drag.vy) > 0.00010) {
        inertia.vx = drag.vx * 0.55; inertia.vy = drag.vy * 0.55; inertia.on = true;
      }
    }
    drag = null;
    needRender = true;
  }

  function clampLat() {
    if (S.lat > 85) S.lat = 85;
    if (S.lat < -85) S.lat = -85;
    if (S.lon > 180) S.lon -= 360;
    if (S.lon < -180) S.lon += 360;
  }

  function eraseAt(mx, my) {
    var hit = -1, blocked = false;
    for (var i = S.strokes.length - 1; i >= 0; i--) {
      var st = S.strokes[i];
      if (!projectStroke(st)) continue;
      var b = st._b, v = st._v, n = st.n;
      var touched = false;
      for (var k = 0; k < n; k++) {
        if (!v[k]) continue;
        var rad = b[k * 3 + 2] * 0.5 + 5;
        var dx = b[k * 3] - mx, dy = b[k * 3 + 1] - my;
        if (dx * dx + dy * dy <= rad * rad) { touched = true; break; }
      }
      if (!touched) continue;
      if (HOOKS && HOOKS.canErase && !HOOKS.canErase(st)) { blocked = true; continue; }
      hit = i;
      break;
    }
    if (hit >= 0) {
      var gone = S.strokes[hit];
      S.strokes.splice(hit, 1);
      if (gone) delete STR_BY_ID[gone.id];
      if (drag) drag.dirty = true;
      if (HOOKS && HOOKS.erase) HOOKS.erase([gone]);
      needRender = true;
    } else if (blocked && HOOKS && HOOKS.denied) {
      HOOKS.denied('别人的笔迹擦不掉，只能擦自己的');
    }
  }

  /* ---------------- 提示 ---------------- */
  function updateTip() {
    if (S.hover < 0) { tipEl.classList.remove('show'); return; }
    var co = COUNTRIES[S.hover];
    var cn = document.documentElement.lang==='en' ? co.name : co.cn || co.name;
    var en = co.cn && cn!==co.name ? co.name : '';
    var n = S.marks[S.hover] | 0;
    var badge = n > 0
      ? '<em>' + n + ' 人标记' + (S.marksMine[S.hover] ? '（含你）' : '') + '</em>'
      : (S.tool === 'hand' ? '<em>单击点亮</em>' : '');
    if(particleMode && S.tool==='hand')badge+='<em>拖出'+escapeHtml(regions.regionFor(S.hover).name)+'</em>';
    tipEl.innerHTML = '<b>' + escapeHtml(cn) + '</b>' +
      (en ? '<span>' + escapeHtml(en) + '</span>' : '') + badge;
    tipEl.classList.add('show');
    updateTipPos();
  }
  function updateTipPos() {
    if (S.hover < 0) return;
    tipEl.style.left = mouse.x + 'px';
    tipEl.style.top = mouse.y + 'px';
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------------- 主循环 ---------------- */
  const spinDegreesPerSecond=1.9;
  var lastT = performance.now();
  let openingLamp=null;
  function frame(now) {
    requestAnimationFrame(frame);
    if(window.frameElement?.hidden || document.body.classList.contains("show-crystal")){lastT=now;return;}
    const interval=1000/(capture?.orbit?Math.min(capture.fps,frameLimit):frameLimit);
    if(now+.1<nextFrameAt)return;
    // Keep the fractional phase for limits that do not divide the display refresh rate.
    nextFrameAt=nextFrameAt && now-nextFrameAt<interval ? nextFrameAt+interval : now+interval;
    const orbit=capture?.advance(now);
    var dt = Math.min(Math.max(.05,1/frameLimit), Math.max(0, (now - lastT) / 1000));
    lastT = now;
    var moving = false;
    if(particleMode){
      const animate=regions.isActive();
      regions.update(dt);
      if(animate || !lowMotion || now<=gatherStart+gatherDuration+100)baseDirty=true;
    }

    if (!orbit && inertia.on) {
      S.lon += inertia.vx * dt * 1000;
      S.lat += inertia.vy * dt * 1000;
      clampLat();
      var damp = Math.pow(0.88, dt * 60);
      inertia.vx *= damp; inertia.vy *= damp;
      if (Math.abs(inertia.vx) < 0.00008 && Math.abs(inertia.vy) < 0.00008) inertia.on = false;
      baseDirty = true;
      moving = true;
    }
    if (!orbit && S.spin && !regions.isActive() && !(drag && (drag.mode === 'rotate' || drag.mode === 'draw'))) {
      S.lon += spinDegreesPerSecond * dt;
      clampLat();
      baseDirty = true;
      moving = true;
    }

    const opening=window.planetOpening, openingStyle=particleMode?'particles':'flat';
    const priorLamp=openingLamp;
    openingLamp=opening?.sample(openingStyle,now,true);
    if(priorLamp || openingLamp)needRender=true;
    if (needRender || baseDirty || moving) {
      render();
      opening?.painted(openingStyle);
      needRender = false;
    }
    capture?.sample(now);
  }

  /* ---------------- UI ---------------- */
  var COLORS = ['#ff5470', '#ff9f43', '#ffe066', '#7bed9f', '#3ae3c4', '#49d3ff', '#7c9cff', '#c084fc', '#ff8adf', '#ffffff'];

  function buildSwatches() {
    var box = document.getElementById('swatches');
    for (var i = 0; i < COLORS.length; i++) {
      var b = document.createElement('button');
      b.className = 'sw';
      b.style.background = COLORS[i];
      b.setAttribute('data-c', COLORS[i]);
      b.title = COLORS[i];
      if (COLORS[i] === S.color) b.classList.add('on');
      box.appendChild(b);
    }
    box.addEventListener('click', function (e) {
      var t = e.target;
      if (!t.getAttribute || !t.getAttribute('data-c')) return;
      setColor(t.getAttribute('data-c'));
    });
  }

  function setColor(c) {
    S.color = c;
    var els = document.querySelectorAll('.sw');
    for (var i = 0; i < els.length; i++) {
      els[i].classList.toggle('on', els[i].getAttribute('data-c') === c);
    }
    var inp = document.getElementById('customColor');
    if (inp && /^#[0-9a-f]{6}$/i.test(c)) inp.value = c;
    needRender = true;
  }

  function syncChips() {
    for (const [id,active] of [['btnLabels',S.showNames],['btnGrid',S.grid],['btnSpin',S.spin]]) {
      const button=document.getElementById(id);
      button.classList.toggle('on',active);button.setAttribute('aria-pressed',String(active));
    }
  }

  function setSize(v) {
    S.brush = Math.max(1, Math.min(42, v | 0));
    var el = document.getElementById('size');
    el.value = S.brush;
    el.style.setProperty('--p', ((S.brush - 1) / 41 * 100).toFixed(1) + '%');
    document.getElementById('sizeVal').textContent = S.brush;
    needRender = true;
  }

  function resetView() {
    S.lon = 100; S.lat = 22; S.zoom = 1;
    R = baseR * S.zoom;
    buildGradients();
    inertia.on = false;
    baseDirty = true; needRender = true;
  }

  function paintPicture(g){
    const surface=g.canvas;
    const scale=Math.min(surface.width/W,surface.height/H);
    g.setTransform(1,0,0,1,0,0);
    g.fillStyle='#000';g.fillRect(0,0,surface.width,surface.height);
    g.setTransform(scale,0,0,scale,(surface.width-W*scale)/2,(surface.height-H*scale)/2);
    if(optics?.ready){
      g.drawImage(starCv,0,0,W,H);
      g.drawImage(optics.canvas,...optics.bounds);
    }
    g.drawImage(canvas,0,0,W,H);
    const moon=document.getElementById('satellitePaint');
    if(moon?.width && moon.height) g.drawImage(moon,0,0,W,H);
  }
  function pictureCanvas(){
    if(!optics?.ready && !document.getElementById('satellitePaint'))return canvas;
    const image=document.createElement('canvas');
    image.width=canvas.width;image.height=canvas.height;
    paintPicture(image.getContext('2d'));
    return image;
  }

  function savePng() {
    var keep = S.hover;
    S.hover = -1;
    var tipShow = tipEl.classList.contains('show');
    tipEl.classList.remove('show');
    exporting = true;
    try { baseDirty = true; render(); } finally { exporting = false; }
    var url = pictureCanvas().toDataURL('image/png');
    S.hover = keep;
    if (tipShow) tipEl.classList.add('show');
    var a = document.createElement('a');
    a.download = 'earth-painter-' + new Date().toISOString().slice(0, 10) + '.png';
    a.href = url;
    a.click();
    needRender = true;
  }

  function bindToolReveal() {
    const top=document.getElementById('viewTools'), bottom=document.getElementById('dock');
    const settings=document.getElementById('settingsTools'),groups=[settings,top,bottom];
    const brush=document.getElementById('brushOptions');
    for(const group of groups){
      const setDelays=()=>{
        let index=0;
        for(const button of group.querySelectorAll(':scope > button')){
          if(!button.getClientRects().length)continue;
          const delay=(index++ * 160)+'ms';
          button.style.setProperty('--enter-delay',delay);
          if(button.dataset.tool==='brush')brush.style.setProperty('--enter-delay',delay);
        }
      };
      setDelays();
      const observer=new ResizeObserver(setDelays);
      observer.observe(group);
      new MutationObserver(setDelays).observe(group,{childList:true});
    }
    function near(box,x,y,pad) {
      return x>=box.left-pad && x<=box.right+pad && y>=box.top-pad && y<=box.bottom+pad;
    }
    document.addEventListener('pointermove', e=>{
      if (e.pointerType==='touch' || e.buttons) return;
      const x=e.clientX,y=e.clientY;
      for(const group of [settings,top])group.classList.toggle('revealed',near(group.getBoundingClientRect(),x,y,52) || !!group.querySelector('.planet-menu[data-open]'));
      const overBrush=!brush.hidden && bottom.classList.contains('revealed') && near(brush.getBoundingClientRect(),x,y,12);
      bottom.classList.toggle('revealed',near(bottom.getBoundingClientRect(),x,y,48) || overBrush);
    }, {passive:true});
    function moveButtonLight(e) {
      const button=e.target.closest('button');
      if (!button || !e.currentTarget.contains(button)) return;
      const box=button.getBoundingClientRect();
      const x=(e.clientX-box.left)/box.width, y=(e.clientY-box.top)/box.height;
      const angle=Math.atan2(x-.5,.5-y)*180/Math.PI;
      button.style.setProperty('--shine-angle',angle+'deg');
      button.style.setProperty('--shine-x',(100*x)+'%');
      button.style.setProperty('--shine-y',(100*y)+'%');
    }
    for (const group of groups) {
      group.addEventListener('pointermove',moveButtonLight,{passive:true});
      group.addEventListener('pointerdown',moveButtonLight,{passive:true});
    }
    for (const [handle,group] of [['.settings-handle',settings],['.top-handle',top],['.bottom-handle',bottom]]) {
      document.querySelector(handle).onclick=()=>{
        if(group.classList.contains('revealed'))fold(group);else unfold(group);
      };
    }
    let edgeTouch=null;
    function fold(group){
      group.classList.remove('revealed');
      if(group.contains(document.activeElement))document.activeElement.blur();
    }
    function unfold(group){
      groups.filter(g=>g!==group).forEach(fold);group.classList.add('revealed');
    }
    document.addEventListener('pointerdown',e=>{
      if(e.pointerType!=='touch')return;
      if(edgeTouch){onDown(edgeTouch.down);edgeTouch=null;return;}
      if(e.target!==canvas){
        if(e.target.closest('.edge-handle'))return;
        groups.filter(g=>!g.contains(e.target)).forEach(fold);
        return;
      }
      if(pinchCount() || drag)return;
      const x=e.clientX,y=e.clientY;
      const group=groups.find(g=>near(g.getBoundingClientRect(),x,y,20) && getComputedStyle(g).visibility!=='hidden');
      if(!group && !groups.some(g=>g.classList.contains('revealed')))return;
      edgeTouch={down:e,group};e.stopPropagation();e.preventDefault();
    },true);
    document.addEventListener('pointermove',e=>{
      if(!edgeTouch || e.pointerId!==edgeTouch.down.pointerId)return;
      const down=edgeTouch.down;
      if(Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)<7){e.stopPropagation();return;}
      edgeTouch=null;groups.forEach(fold);onDown(down);
    },true);
    document.addEventListener('pointerup',e=>{
      if(!edgeTouch || e.pointerId!==edgeTouch.down.pointerId)return;
      const group=edgeTouch.group;edgeTouch=null;e.stopPropagation();e.preventDefault();
      clearPendingTap();
      if(group)unfold(group);else groups.forEach(fold);
    },true);
    document.addEventListener('pointercancel',e=>{
      if(edgeTouch?.down.pointerId===e.pointerId){edgeTouch=null;e.stopPropagation();}
    },true);
    document.documentElement.addEventListener('pointerleave',e=>{
      if (e.pointerType==='touch') return;
      groups.forEach(g=>g.classList.remove('revealed'));
    });
  }

  function bindUI() {
    bindToolReveal();
    bindMaterial();
    var tools = document.querySelectorAll('.tool');
    for (var i = 0; i < tools.length; i++) {
      tools[i].addEventListener('click', function () {
        setTool(this.getAttribute('data-tool'));
      });
    }
    document.getElementById('btnLabels').addEventListener('click', function () {
      S.showNames = !S.showNames; syncChips(); needRender = true;
    });
    document.getElementById('btnGrid').addEventListener('click', function () {
      S.grid = !S.grid; syncChips(); baseDirty = true; needRender = true;
    });
    document.getElementById('btnSpin').addEventListener('click', function () {
      S.spin = !S.spin; syncChips(); baseDirty = needRender = true;
    });
    document.getElementById('btnReset').addEventListener('click', resetView);
    document.getElementById('btnClear').addEventListener('click', function () {
      if (EXT_HIST) { if (HOOKS && HOOKS.clear) HOOKS.clear(); return; }
      if (!S.strokes.length && !Object.keys(S.fills).length) return;
      pushUndo();
      S.strokes = [];
      S.fills = Object.create(null);
      baseDirty = true; needRender = true;
    });
    bindRenderSettings();
    capture=window.bindCapture({
      canvas,savePng,paintPicture,orbitSeconds:360/spinDegreesPerSecond,getLimit:()=>frameLimit,
      longitude:()=>S.lon,
      rotate(lon){inertia.on=false;S.lon=lon;clampLat();baseDirty=needRender=true;},
      prepare(){baseDirty=true;render();}
    });
    document.getElementById('size').addEventListener('input', function () { setSize(+this.value); });
    document.getElementById('brushKind').onchange=e=>{S.brushKind=e.target.value;};
    var taperBtn = document.getElementById('btnTaper');
    if (taperBtn) {
      taperBtn.classList.toggle('on', S.taper !== false);
      taperBtn.addEventListener('click', function () {
        S.taper = !S.taper;
        this.classList.toggle('on', S.taper);
        this.blur();
        needRender = true;
      });
    }
    document.getElementById('customColor').addEventListener('input', function () { setColor(this.value); });

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', function () {
      if(particleMode)regions.hover(mouse.x,mouse.y,false);
      mouse.over = false;
      S.hover = -1;
      tipEl.classList.remove('show');
      needRender = true;
    });
    canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      var f = Math.exp(-e.deltaY * 0.0014);
      S.zoom = Math.max(0.62, Math.min(MAX_ZOOM, S.zoom * f));
      if (S.spin && S.zoom>=2.6) { S.spin=false; syncChips(); }
      zoomGesture();
      R = baseR * S.zoom;
      buildGradients();
      baseDirty = true; needRender = true;
    }, { passive: false });

    window.addEventListener('keydown', function (e) {
      if (e.target && (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable)) return;
      var k = e.key.toLowerCase();
      if (e.code === 'Space') { spaceDown = true; canvas.style.cursor = 'grab'; }
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault(); redo();
      } else if (k === 'b') setTool('brush');
      else if (k === 'e') setTool('eraser');
      else if (k === 'g') setTool('fill');
      else if (k === 'h' || k === 'm' || k === 't') setTool('hand');
      else if (k === 'r') resetView();
      else if (k === '[') setSize(S.brush - 1);
      else if (k === ']') setSize(S.brush + 1);
    });
    window.addEventListener('keyup', function (e) {
      if (e.code === 'Space') { spaceDown = false; canvas.style.cursor = ''; }
    });

    function cancelLift(){
      if(drag?.mode==='lift'){delete pointers[drag.id];drag=null;regions.end();baseDirty=needRender=true;}
    }
    canvas.addEventListener('lostpointercapture',cancelLift);
    window.addEventListener('blur',()=>{clearPendingTap();cancelLift();});
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', function () { setTimeout(resize, 120); });
  }

  // Use the same country outlines for grain placement, picking and drawing.
  let regions, particleMode=!['flat','crystal'].includes(window.planetOpening?.style);
  function setParticleMode(on){
    particleMode=!!on;buildWorld();
    document.getElementById('flatMapOptions').hidden=particleMode;
    document.getElementById('optionalEffects').hidden=!particleMode;
    if(regions)regions.disable();
    if(drag?.mode==='lift')drag=null;
    document.dispatchEvent(new CustomEvent('planet-base-style',{detail:particleMode?'particles':'flat'}));
    baseDirty=needRender=true;
    return particleMode;
  }
  const effectKey='xilanPlanets.singleGlobe.optionalEffects.v1';
  const effectDefaults={border:true,ocean:true,wind:true,width:48,power:80};
  const effects={...effectDefaults};
  function bindOptionalEffects(){
    const box=document.getElementById('optionalEffects');
    const switches=[...box.querySelectorAll('[data-effect]')];
    const width=box.querySelector('#borderWidth'), number=box.querySelector('#borderNumber');
    const power=box.querySelector('#windPower');
    try{
      const saved=JSON.parse(window.planetPreferences.getItem(effectKey)) || {};
      for(const {dataset:{effect}} of switches)if(typeof saved[effect]==='boolean')effects[effect]=saved[effect];
      for(const [key,max] of [['width',160],['power',100]])if(Number.isFinite(saved[key]))effects[key]=Math.max(0,Math.min(max,Math.round(saved[key])));
    }catch{}
    function sync(){
      switches.forEach(el=>{el.checked=effects[el.dataset.effect];});
      box.querySelector('.border-width').hidden=!effects.border;
      box.querySelector('.wind-power').hidden=!effects.wind;
      width.value=number.value=effects.width;power.value=effects.power;
      power.nextElementSibling.value=effects.power+'%';
      baseDirty=needRender=true;
    }
    function save(){try{window.planetPreferences.setItem(effectKey,JSON.stringify(effects));}catch{}}
    switches.forEach(el=>{el.onchange=()=>{effects[el.dataset.effect]=el.checked;sync();save();};});
    width.oninput=()=>{effects.width=width.valueAsNumber;sync();save();};
    number.oninput=()=>{if(number.value!=='' && number.validity.valid){effects.width=number.valueAsNumber;width.value=effects.width;baseDirty=needRender=true;save();}};
    number.onblur=()=>{number.value=effects.width;};
    power.oninput=()=>{effects.power=power.valueAsNumber;sync();save();};
    box.querySelector('#classicEffects').onclick=()=>{effects.border=effects.ocean=effects.wind=false;sync();save();};
    sync();
    return ()=>{Object.assign(effects,effectDefaults);sync();save();};
  }
  const grainDefaults = {density:72, drift:55, gather:60};
  const grainOptions = {...grainDefaults};
  const grainKey = 'xilanPlanets.singleGlobe.firstEffects.v1';
  const lowMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let grainSurface, gatherStart = -Infinity, gatherDuration = 0;
  function replayGather(){
    if(!particleMode)setParticleMode(true);
    gatherDuration = 4300 - 30 * grainOptions.gather;
    gatherStart = performance.now();
    baseDirty = true;
  }
  function bindMaterial(){
    const resetOptionalEffects=bindOptionalEffects();
    const panel = document.getElementById('materialPanel');
    const toggle = document.getElementById('btnMaterial');
    function openPanel(open){
      panel.hidden = !open;
      document.body.classList.toggle('material-editing', open);
      toggle.setAttribute('aria-expanded', String(open));
      toggle.classList.toggle('on', open);
      if(W <= 720) resize();
      const firstSetting = open && Array.from(panel.querySelectorAll('summary')).find(item => item.getClientRects().length);
      (firstSetting || toggle).focus({preventScroll:true});
    }
    toggle.onclick = () => openPanel(panel.hidden);
    document.getElementById('closeMaterial').onclick = () => openPanel(false);
    panel.onkeydown = e => { e.stopPropagation(); if(e.key === 'Escape') openPanel(false); };
    let saved = {};
    try { saved = JSON.parse(window.planetPreferences.getItem(grainKey)) || {}; } catch {}
    for (const key of Object.keys(grainDefaults)){
      if (Number.isFinite(saved[key])) grainOptions[key] = Math.max(key==='density'?15:0, Math.min(100, saved[key]));
      const control = document.getElementById('grain-' + key);
      function sync(){
        control.value = grainOptions[key];
        control.nextElementSibling.value = control.value + '%';
      }
      sync();
      control.oninput = () => {grainOptions[key] = control.valueAsNumber; sync(); baseDirty = true;};
      control.onchange = () => {
        try {window.planetPreferences.setItem(grainKey, JSON.stringify(grainOptions));} catch {}
        if((key==='drift' || key==='gather') && !lowMotion) replayGather();
      };
    }
    const flatDefaults={generalization:37,smoothness:81,seam:52,tone:100,stars:0};
    const flatNames={generalization:'国界概括',smoothness:'国界圆滑',seam:'边线宽度',tone:'国家明度',stars:'球外星点密度'};
    const flatPanel=document.getElementById('flatMapOptions');
    const inputs={};
    function saveOptions(){try{window.planetPreferences.setItem(grainKey,JSON.stringify({...grainOptions,flat:Object.fromEntries(Object.keys(flatDefaults).map(k=>[k,material[k]]))}));}catch{}}
    panel.addEventListener('change',saveOptions);
    for(const [key,value] of Object.entries(flatDefaults)){
      const row=document.createElement('label'),slider=document.createElement('input'),out=document.createElement('output');
      slider.type='range';slider.min=0;slider.max=100;
      row.append(flatNames[key],slider,out);flatPanel.append(row);
      inputs[key]=slider;
      const previous=saved.flat?.[key];
      material[key]=Number.isFinite(previous)?Math.max(0,Math.min(100,previous)):value;
      slider.value=material[key];out.value=material[key]+'%';
      slider.oninput=()=>{material[key]=slider.valueAsNumber;out.value=slider.value+'%';if(key==='stars')buildStars();baseDirty=needRender=true;};
    }
    document.getElementById('resetMap').onclick=()=>{
      resetOptionalEffects();
      for(const key of Object.keys(flatDefaults)){inputs[key].value=flatDefaults[key];inputs[key].oninput();}
      for(const key of Object.keys(grainDefaults)){const el=document.getElementById('grain-'+key);el.value=grainDefaults[key];el.oninput();}
      saveOptions();
    };
    document.getElementById('copyMap').onclick=async e=>{
      const values=[...Object.keys(grainDefaults).map(k=>document.querySelector('label[for="grain-'+k+'"]').textContent.trim()),...Object.keys(flatNames).map(k=>flatNames[k]+' '+material[k]+'%')];
      if(particleMode)values.unshift('国界留白 '+(effects.border?effects.width+' km':'关'),'全黑海洋 '+(effects.ocean?'开':'关'),'Gather 风散 '+(effects.wind?effects.power+'%':'关'));
      try{await navigator.clipboard.writeText(values.join('，'));e.target.textContent='已复制';}catch{window.prompt(window.planetLanguage?.text('复制地图参数') || '复制地图参数',values.join('，'));}
    };
    // The shared style switch also coordinates the crystal view.
    document.getElementById('replayGrains').onclick = replayGather;
  }

  var REGIONS = Object.create(null);
  WORLD_DATA.countries.forEach(function (country) {
    var key = country.region || '全星';
    REGIONS[key] = window.planetMapProfile.regions?.[key] || { name: key };
  });
  var REGION_KEYS = Object.keys(REGIONS);

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function normalize(v) {
    var d = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / d, v[1] / d, v[2] / d];
  }
  function createRegions(countries, rawCountries){
    const regionIndex=Object.fromEntries(REGION_KEYS.map((key,i)=>[key,i+1]));
    const centers=REGION_KEYS.map(()=>[0,0,0]);
    countries.forEach(co=>{

      const v=centers[regionIndex[co.region]-1];
      for(let k=0;k<3;k++)v[k]+=co.labV[k];
    });
    centers.forEach((v,i)=>{centers[i]=normalize(v);});
    /* 星图使用国家真实中心。共同边界顶点生成邻接边；岛屿用最近中心补边，
       再以最小生成树保证整张区域图连通，不绘制随意的装饰线。 */
    var constellations = {}, vertexOwners = Object.create(null), borderPairs = Object.create(null);
    REGION_KEYS.forEach(function (key) { constellations[key] = { nodes: [], edges: [] }; });
    countries.forEach(function (co, ci) {
      constellations[co.region].nodes.push({ ci: ci, co: co, v: normalize(co.labV) });
    });
    rawCountries.forEach(function (d, ci) {
      d.r.forEach(function (ring) {
        for (var j = 0; j < ring.length; j += 2) {
          var key = Math.round(ring[j] * 100) + ':' + Math.round(ring[j + 1] * 100);
          var list = vertexOwners[key] || (vertexOwners[key] = []);
          if (list[list.length - 1] !== ci) list.push(ci);
        }
      });
    });
    Object.keys(vertexOwners).forEach(function (key) {
      var list = vertexOwners[key]; if (list.length < 2) return;
      for (var a = 0; a < list.length; a++) for (var b = a + 1; b < list.length; b++) {
        var ca = list[a], cb = list[b];
        if (ca === cb || countries[ca].region !== countries[cb].region) continue;
        var lo = Math.min(ca, cb), hi = Math.max(ca, cb), pair = lo + ':' + hi;
        borderPairs[pair] = (borderPairs[pair] || 0) + 1;
      }
    });
    REGION_KEYS.forEach(function (key) {
      var graph = constellations[key], nodes = graph.nodes, edgeKeys = Object.create(null);
      function addEdge(a, b) {
        if (a === b) return;
        var pair = Math.min(a, b) + ':' + Math.max(a, b);
        if (edgeKeys[pair]) return; edgeKeys[pair] = true; graph.edges.push([a, b]);
      }
      Object.keys(borderPairs).forEach(function (pair) {
        if (borderPairs[pair] < 2) return;
        var ab = pair.split(':').map(Number);
        if (countries[ab[0]].region === key) addEdge(ab[0], ab[1]);
      });
      if (nodes.length > 1) {
        var inside = [0], outside = nodes.map(function (_, i) { return i; }).slice(1);
        while (outside.length) {
          var bestA = -1, bestB = -1, bestAt = -1, bestD = Infinity;
          for (var a = 0; a < inside.length; a++) for (var b = 0; b < outside.length; b++) {
            var va = nodes[inside[a]].v, vb = nodes[outside[b]].v;
            var dx = va[0] - vb[0], dy = va[1] - vb[1], dz = va[2] - vb[2];
            var distance = dx * dx + dy * dy + dz * dz;
            if (distance < bestD) { bestD = distance; bestA = nodes[inside[a]].ci; bestB = nodes[outside[b]].ci; bestAt = b; }
          }
          addEdge(bestA, bestB); inside.push(outside[bestAt]); outside.splice(bestAt, 1);
        }
      }
    });

    var active = { country: -1, region: '', dragging: false, x: 0, y: 0, vx: 0, vy: 0,
      tx: 0, ty: 0, lift: 0, liftV: 0, time: 0,
      hoverX: -999, hoverY: -999, pointerTX: -999, pointerTY: -999, pointerVX: 0, pointerVY: 0,
      hover: 0, hoverTarget: 0 };
    var lastWidth = 0, lastHeight = 0, lastDpr = 0;
    var hud = document.createElement('div'), hudTitle = document.createElement('b'), hudSub = document.createElement('span');
    hud.className = 'particle-region-hud'; hud.setAttribute('aria-live', 'polite');
    hud.appendChild(hudTitle); hud.appendChild(hudSub); hud.style.display = 'none'; document.body.appendChild(hud);

    function spring(dt) {
      dt = Math.min(dt, 1 / 24);
      active.vx += ((active.tx - active.x) * 230 - active.vx * 11.5) * dt;
      active.vy += ((active.ty - active.y) * 230 - active.vy * 11.5) * dt;
      active.x += active.vx * dt; active.y += active.vy * dt;
      var target = active.dragging ? 1 : 0;
      active.liftV += ((target - active.lift) * 180 - active.liftV * 12.0) * dt;
      active.lift += active.liftV * dt;
      if (!active.dragging && Math.abs(active.lift) < 0.001 && Math.abs(active.liftV) < 0.012 &&
          Math.abs(active.x) < 0.04 && Math.abs(active.y) < 0.04 && Math.abs(active.vx) < 0.4 && Math.abs(active.vy) < 0.4) {
        active.lift = 0; active.liftV = 0; active.x = active.y = active.vx = active.vy = 0;
        active.region = ''; active.country = -1; hud.style.display = 'none';
      }
    }
    function projectNode(node, view, ri) {
      var v = normalize(node.v), radial = centers[ri - 1], e = active.lift;
      var centerWeight = Math.pow(Math.max(0, v[0] * radial[0] + v[1] * radial[1] + v[2] * radial[2]), 4);
      var gathered = normalize([v[0] + (radial[0] - v[0]) * 0.06,
        v[1] + (radial[1] - v[1]) * 0.06, v[2] + (radial[2] - v[2]) * 0.06]);
      var p = [v[0] * (1 - e) + gathered[0] * e,
        v[1] * (1 - e) + gathered[1] * e, v[2] * (1 - e) + gathered[2] * e];
      var radialLift = (0.20 + centerWeight * 0.30 + 0.009) * e;
      var frontLift = (0.12 + centerWeight * 0.20) * e;
      var pull = e / Math.max(view.R, 1);
      for (var k = 0; k < 3; k++) {
        p[k] += radial[k] * radialLift + view.C[k] * frontLift;
        p[k] += (view.RV[k] * active.x - view.UV[k] * active.y) * pull;
        p[k] -= (view.RV[k] * active.vx - view.UV[k] * active.vy) * (0.018 + centerWeight * 0.022) * e / Math.max(view.R, 1);
      }
      var z = p[0] * view.C[0] + p[1] * view.C[1] + p[2] * view.C[2];
      var perspective = 1 / (1 - z * (0.075 + 0.125 * clamp(e, 0, 1)));
      return { z: z,
        x: view.cx + view.R * (p[0] * view.RV[0] + p[1] * view.RV[1] + p[2] * view.RV[2]) * perspective,
        y: view.cy - view.R * (p[0] * view.UV[0] + p[1] * view.UV[1] + p[2] * view.UV[2]) * perspective };
    }
    function drawConstellation(b, view, ri) {
      if (!ri || active.lift < 0.055) return;
      var graph = constellations[active.region]; if (!graph || !graph.nodes.length) return;
      var alpha = clamp(active.lift * 1.45, 0, 1);
      var centerPosition = projectNode({ v: centers[ri - 1] }, view, ri);
      var mobile = view.W < 700, panelW = Math.min(336, view.W - 28);
      var panelH = clamp(view.H * 0.34, 218, 268), gap = 42;
      var globeLeft = view.cx - view.R, globeRight = view.cx + view.R;
      var rightX = Math.max(centerPosition.x + gap, globeRight + 28);
      var leftX = Math.min(centerPosition.x - panelW - gap, globeLeft - panelW - 28);
      var canRight = rightX + panelW <= view.W - 14, canLeft = leftX >= 14;
      var preferRight = centerPosition.x <= view.cx, panelX;
      /* 星图直接落在球体外侧的宇宙星空上，不再制造任何面板或底色。 */
      if ((preferRight && canRight) || (!canLeft && canRight)) panelX = rightX;
      else if (canLeft) panelX = leftX;
      else if (canRight) panelX = rightX;
      else panelX = preferRight ? view.W - panelW - 14 : 14;
      panelX = clamp(panelX, 14, Math.max(14, view.W - panelW - 14));
      var panelY = mobile ? Math.max(view.cy + view.R + 24, view.H - panelH - 92) : centerPosition.y - panelH * 0.48;
      panelY = clamp(panelY, 82, Math.max(82, view.H - panelH - 88));

      b.save(); b.globalAlpha = alpha;
      b.strokeStyle = 'rgba(255,255,255,.22)'; b.lineWidth = 0.7;
      b.beginPath(); b.moveTo(centerPosition.x, centerPosition.y);
      b.lineTo(panelX > centerPosition.x ? panelX : panelX + panelW, panelY + 48); b.stroke();
      var region = REGIONS[active.region];
      b.fillStyle = 'rgba(255,255,255,.94)'; b.font = '500 13px system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      b.textAlign = 'left'; b.textBaseline = 'middle'; b.fillText(document.documentElement.lang==='en' ? (region.en || region.name)+' star chart' : region.name+'星图', panelX + 17, panelY + 22);
      b.fillStyle = 'rgba(255,255,255,.46)'; b.font = '8px ui-monospace,monospace';
      b.textAlign = 'right'; b.fillText(graph.nodes.length + ' NODES', panelX + panelW - 16, panelY + 23);

      var chartX = panelX + 16, chartY = panelY + 43, chartW = panelW - 32, chartH = panelH - 58;
      var meanLat = 0, firstLon = Math.atan2(graph.nodes[0].v[2], graph.nodes[0].v[0]);
      graph.nodes.forEach(function (node) { meanLat += Math.asin(clamp(node.v[1], -1, 1)); });
      meanLat /= graph.nodes.length;
      var geo = graph.nodes.map(function (node) {
        var lon = Math.atan2(node.v[2], node.v[0]);
        lon += Math.round((firstLon - lon) / TAU) * TAU;
        return { node: node, gx: lon * Math.cos(meanLat), gy: Math.asin(clamp(node.v[1], -1, 1)) };
      });
      var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      geo.forEach(function (item) {
        minX = Math.min(minX, item.gx); maxX = Math.max(maxX, item.gx);
        minY = Math.min(minY, item.gy); maxY = Math.max(maxY, item.gy);
      });
      var rangeX = Math.max(0.001, maxX - minX), rangeY = Math.max(0.001, maxY - minY);
      var scale = geo.length === 1 ? 1 : Math.min((chartW - 58) / rangeX, (chartH - 30) / rangeY);
      var usedW = (maxX - minX) * scale, usedH = (maxY - minY) * scale;
      var positioned = geo.map(function (item) {
        var x = geo.length === 1 ? chartX + chartW / 2 : chartX + 29 + (item.gx - minX) * scale + (chartW - 58 - usedW) / 2;
        var y = geo.length === 1 ? chartY + chartH / 2 : chartY + 15 + (maxY - item.gy) * scale + (chartH - 30 - usedH) / 2;
        return { node: item.node, x: x, y: y, ox: x, oy: y };
      });
      /* 轻微排斥只用于拉开过密的小国节点，仍保留原中心排列的图形。 */
      for (var iteration = 0; iteration < 28; iteration++) {
        for (var a = 0; a < positioned.length; a++) for (var c = a + 1; c < positioned.length; c++) {
          var pa = positioned[a], pc = positioned[c], dx = pc.x - pa.x, dy = pc.y - pa.y;
          var distance = Math.hypot(dx, dy) || 0.01;
          if (distance < 21) {
            var push = (21 - distance) * 0.055, nx = dx / distance, ny = dy / distance;
            pa.x -= nx * push; pa.y -= ny * push; pc.x += nx * push; pc.y += ny * push;
          }
        }
        positioned.forEach(function (p) {
          p.x = clamp(p.x + (p.ox - p.x) * 0.025, chartX + 7, chartX + chartW - 7);
          p.y = clamp(p.y + (p.oy - p.y) * 0.025, chartY + 7, chartY + chartH - 7);
        });
      }
      var byCountry = Object.create(null);
      positioned.forEach(function (item) { byCountry[item.node.ci] = item; });
      b.strokeStyle = 'rgba(255,255,255,.60)'; b.lineWidth = 0.8;
      b.shadowColor = 'rgba(255,255,255,.38)'; b.shadowBlur = 4; b.beginPath();
      graph.edges.forEach(function (edge) {
        var pa = byCountry[edge[0]], pc = byCountry[edge[1]]; if (!pa || !pc) return;
        b.moveTo(pa.x, pa.y); b.lineTo(pc.x, pc.y);
      });
      b.stroke(); b.shadowBlur = 0;
      positioned.forEach(function (item) {
        var chosen = item.node.ci === active.country;
        b.fillStyle = chosen ? '#ffffff' : 'rgba(255,255,255,.82)';
        b.shadowColor = 'rgba(255,255,255,.86)'; b.shadowBlur = chosen ? 12 : 7;
        b.beginPath(); b.arc(item.x, item.y, chosen ? 2.7 : 1.8, 0, TAU); b.fill();
      });
      b.shadowBlur = 0;
      var placed = [], fontSize = 10;
      b.font = '500 10px system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif';
      positioned.sort(function (a, c) { return a.node.ci === active.country ? -1 : (c.node.ci === active.country ? 1 : 0); });
      positioned.forEach(function (item) {
        var label = document.documentElement.lang==='en' ? item.node.co.name : item.node.co.cn || item.node.co.name, width = b.measureText(label).width;
        var candidates = [[6, -6], [-width - 6, -6], [6, 8], [-width - 6, 8], [6, -16], [-width - 6, 16]];
        for (var q = 0; q < candidates.length; q++) {
          var x = clamp(item.x + candidates[q][0], chartX + 2, chartX + chartW - width - 2);
          var y = clamp(item.y + candidates[q][1], chartY + 8, chartY + chartH - 5);
          var rect = [x - 1, y - 6, width + 2, 12], clash = false;
          for (var n = 0; n < placed.length; n++) {
            var o = placed[n];
            if (rect[0] < o[0] + o[2] && rect[0] + rect[2] > o[0] && rect[1] < o[1] + o[3] && rect[1] + rect[3] > o[1]) { clash = true; break; }
          }
          if (clash && q < candidates.length - 1) continue;
          if (!clash) {
            placed.push(rect); b.textAlign = 'left';
            b.fillStyle = item.node.ci === active.country ? '#ffffff' : 'rgba(255,255,255,.82)';
            b.fillText(label, x, y);
          }
          break;
        }
      });
      b.restore();
    }
    function chart(b,view){
      const ri=regionIndex[active.region] || 0;
      if(!ri || active.lift<.015){hud.style.display='none';return;}
      drawConstellation(b,view,ri);
        var cp = centers[ri - 1], centerPosition = projectNode({ v: cp }, view, ri);
        hud.style.display = 'block'; hud.style.opacity = String(clamp(active.lift * 1.6, 0, 1));
        hud.style.left = clamp(centerPosition.x, 110, view.W - 110) + 'px';
        hud.style.top = clamp(centerPosition.y - 28, 82, view.H - 110) + 'px';
    }
    return {
      chart, active, regionIndex, centers, projectNode,
      begin: function (ci) {
        var co = countries[ci]; if (!co) return;
        active.country = ci; active.region = co.region; active.dragging = true;
        active.x = active.y = active.vx = active.vy = active.tx = active.ty = 0;
        active.lift = 0; active.liftV = 4.2; active.hoverTarget = 0; active.hover = 0;
        var region = REGIONS[co.region];
        hudTitle.textContent = region.name;
        hudSub.textContent = (co.cn || co.name) + (region.en ? ' · ' + region.en : ' · ' + region.name);
      },
      hover: function (x, y, inside) {
        active.pointerTX = x; active.pointerTY = y;
        if (inside && !active.dragging && (active.hoverTarget === 0 || active.hoverX < -100)) {
          active.hoverX = x; active.hoverY = y; active.pointerVX = active.pointerVY = 0;
        }
        active.hoverTarget = inside && !active.dragging ? 1 : 0;
      },
      move: function (dx, dy) {
        if (!active.dragging) return;
        var limit = Math.max(160, Math.min(420, innerWidth * 0.34));
        active.tx = clamp(dx * 1.08, -limit, limit); active.ty = clamp(dy * 1.08, -limit, limit);
      },
      end: function () { active.dragging = false; active.tx = active.ty = 0; active.hoverTarget = 0; },
      disable: function () {
        active.dragging = false; active.region = ''; active.country = -1;
        active.x = active.y = active.vx = active.vy = active.tx = active.ty = 0;
        active.lift = active.liftV = active.hover = active.hoverTarget = 0;
        active.pointerVX = active.pointerVY = 0; active.hoverX = active.hoverY = active.pointerTX = active.pointerTY = -999;
        hud.style.display = 'none';
      },
      update: function (dt) {
        dt = Math.min(dt, 0.05); active.time += dt;
        active.hover += (active.hoverTarget - active.hover) * Math.min(1, dt * 7.5);
        if (active.pointerTX > -100 && active.hoverX > -100) {
          active.pointerVX += ((active.pointerTX - active.hoverX) * 150 - active.pointerVX * 16) * dt;
          active.pointerVY += ((active.pointerTY - active.hoverY) * 150 - active.pointerVY * 16) * dt;
          active.hoverX += active.pointerVX * dt; active.hoverY += active.pointerVY * dt;
        }
        if (Math.abs(active.hover) < 0.0001 && !active.hoverTarget) active.hover = 0;
        if (active.region) spring(dt);
      },
      isActive: function () { return !!active.region; },
      isDragging: function () { return active.dragging; },
      hasMotion: function () { return true; },
      isLiftedCountry: function (ci) { var co = countries[ci]; return !!(active.region && co && co.region === active.region && active.lift > 0.02); },
      regionFor: function (ci) { var co = countries[ci]; return co ? REGIONS[co.region] : null; },
      debug: function () { return { country: active.country, region: active.region, dragging: active.dragging, x: active.x, y: active.y, lift: active.lift, hover: active.hover, hoverTarget: active.hoverTarget, pointerX: active.hoverX, pointerY: active.hoverY, pointerVX: active.pointerVX, pointerVY: active.pointerVY, regionCountries: active.region ? countries.filter(function (co) { return co.region === active.region; }).map(function (co) { return co.name; }) : [] }; }
    };
  }

  function makeBorderDistance(){
    const maxGapKm=160, earthRadiusKm=6371;
    const vertices=[], index=new Map(), edges=new Map();
    function vertex(lon,lat){
      const key=Math.round((((lon+540)%360)-180)*1e5)+','+Math.round(lat*1e5);
      if(index.has(key))return index.get(key);
      const id=vertices.length, phi=lat*D2R, lambda=lon*D2R;
      vertices.push([Math.cos(phi)*Math.cos(lambda),Math.sin(phi),Math.cos(phi)*Math.sin(lambda)]);
      index.set(key,id);
      return id;
    }
    WORLD_DATA.countries.forEach((country,id)=>{
      country.r.forEach(ring=>{
        let prev=vertex(ring[ring.length-2],ring[ring.length-1]);
        for(let k=0;k<ring.length;k+=2){
          const next=vertex(ring[k],ring[k+1]);
          if(next!==prev){
            const key=prev<next?prev+','+next:next+','+prev;
            const entry=edges.get(key);
            if(!entry)edges.set(key,{a:prev,b:next,owners:[id]});
            else if(!entry.owners.includes(id))entry.owners.push(id);
          }
          prev=next;
        }
      });
    });
    // Cache distance to shared edges in globe coordinates, so a lifted country
    // takes its half of the gap along. Coastlines never enter this index.
    const reach=maxGapKm/(2*earthRadiusKm),cell=.035;
    const bins=WORLD_DATA.countries.map(()=>new Map());
    const bin=v=>Math.floor((v+1.1)/cell);
    const key=(i,j,k)=>(i*128+j)*128+k;
    for(const {a,b,owners} of edges.values()){
      if(owners.length<2)continue;
      const va=vertices[a],vb=vertices[b];
      const steps=Math.max(1,Math.ceil(Math.hypot(...vb.map((v,k)=>v-va[k]))/cell));
      let start=va;
      for(let n=1;n<=steps;n++){
        const q=vb.map((v,k)=>va[k]+(v-va[k])*n/steps),length=Math.hypot(...q);
        const end=q.map(v=>v/length),d=end.map((v,k)=>v-start[k]);
        const inv=1/(d[0]*d[0]+d[1]*d[1]+d[2]*d[2]);
        if(!Number.isFinite(inv))continue;
        const segment=[...start,...d,inv];
        const lo=start.map((v,k)=>bin(Math.min(v,end[k])-reach));
        const hi=start.map((v,k)=>bin(Math.max(v,end[k])+reach));
        for(let i=lo[0];i<=hi[0];i++)for(let j=lo[1];j<=hi[1];j++)for(let k=lo[2];k<=hi[2];k++){
          const id=key(i,j,k);
          for(const owner of owners){
            const map=bins[owner];
            if(!map.has(id))map.set(id,[]);
            map.get(id).push(segment);
          }
        }
        start=end;
      }
    }
    function borderDistance(x,y,z,owner){
      const candidates=bins[owner].get(key(bin(x),bin(y),bin(z)));
      if(!candidates)return maxGapKm;
      let best=reach*reach;
      for(const s of candidates){
        let dx=x-s[0],dy=y-s[1],dz=z-s[2];
        const t=Math.max(0,Math.min(1,(dx*s[3]+dy*s[4]+dz*s[5])*s[6]));
        dx-=t*s[3];dy-=t*s[4];dz-=t*s[5];
        best=Math.min(best,dx*dx+dy*dy+dz*dz);
      }
      return earthRadiusKm*Math.sqrt(best);
    }
    return borderDistance;
  }

  function createGrains() {
    const borderDistance=makeBorderDistance();
    const surface = document.createElement('canvas');
    const gl = surface.getContext('webgl', {alpha:false, antialias:false, depth:false, preserveDrawingBuffer:false});
    const rawCountries = WORLD_DATA.countries;
    const countries = COUNTRIES;
    const clamp = (value,low,high) => Math.max(low,Math.min(high,value));
    let seed = 0x51f15e;
    function random(){seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;return seed / 4294967296;}
        /* 先把国家边界栅格化成索引图，再均匀采样球面。避免逐粒子执行多边形求交。 */
    var mapW = 2048, mapH = 1024, map = document.createElement('canvas');
    map.width = mapW; map.height = mapH;
    var mc = map.getContext('2d', { willReadFrequently: true });
    mc.fillStyle = '#000'; mc.fillRect(0, 0, mapW, mapH);
    function ringPath(flat, shift) {
      var previous = flat[0], first = previous + shift;
      mc.moveTo((first + 180) / 360 * mapW, (90 - flat[1]) / 180 * mapH);
      for (var j = 2; j < flat.length; j += 2) {
        var lon = flat[j]; lon += Math.round((previous - lon) / 360) * 360;
        mc.lineTo((lon + shift + 180) / 360 * mapW, (90 - flat[j + 1]) / 180 * mapH);
        previous = lon;
      }
      // A coast winding around a pole ends one full chart width from its start.
      // Complete the coast across the seam, then close the cap along the map edge.
      const turns = Math.round((previous - flat[0]) / 360);
      if (turns) {
        const startX = (first + 180) / 360 * mapW;
        const endX = startX + turns * mapW;
        const poleY = flat[1] < 0 ? mapH : 0;
        mc.lineTo(endX, (90 - flat[1]) / 180 * mapH);
        mc.lineTo(endX, poleY);
        mc.lineTo(startX, poleY);
      }
      mc.closePath();
    }
    var order = rawCountries.map(function (d, ci) {
      var area = 0;
      d.r.forEach(function (r) {
        var minLon = 999, maxLon = -999, minLat = 999, maxLat = -999;
        for (var j = 0; j < r.length; j += 2) {
          minLon = Math.min(minLon, r[j]); maxLon = Math.max(maxLon, r[j]);
          minLat = Math.min(minLat, r[j + 1]); maxLat = Math.max(maxLat, r[j + 1]);
        }
        area += Math.max(1, (maxLon - minLon) * (maxLat - minLat));
      });
      return { ci: ci, area: area };
    }).sort(function (a, b) { return b.area - a.area; });
    order.forEach(function (item) {
      var ci = item.ci;
      mc.fillStyle = 'rgb(' + (ci + 1) + ',91,197)';
      [-720, -360, 0, 360, 720].forEach(function (shift) {
        mc.beginPath(); rawCountries[ci].r.forEach(function (ring) { ringPath(ring, shift); });
        mc.fill('evenodd');
      });
    });
    var pixels = mc.getImageData(0, 0, mapW, mapH).data;
    var borderSamples = [[2,0],[-2,0],[0,2],[0,-2],[2,2],[-2,2],[2,-2],[-2,-2]];
    function mapCountry(x, y) {
      x = (x + mapW) % mapW; y = clamp(y, 0, mapH - 1);
      var offset = (y * mapW + x) * 4;
      if (pixels[offset + 1] <= 84 || pixels[offset + 1] >= 98 || pixels[offset + 2] <= 190 || pixels[offset + 2] >= 204) return -1;
      var index = pixels[offset] - 1;
      return index >= 0 && index < countries.length ? index : -1;
    }
    canvas.dataset.renderer = gl ? 'webgl-grains' : 'canvas-grains';
    // Render the selected region with the original project shader and samples.
    function makeLiftLayer(){
      const POINTS=524288, LAND_TARGET=Math.floor(POINTS*.94),active=regions.active;
  function compile(gl, type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source); gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      var message = gl.getShaderInfoLog(shader); gl.deleteShader(shader);
      throw new Error('粒子着色器编译失败：' + message);
    }
    return shader;
  }

  var VERTEX = [
    'precision highp float;',
    'attribute vec3 aPos; attribute float aGap; uniform float uGap;',
    'attribute vec3 aSeed;',
    'attribute vec3 aMeta;',
    'uniform vec3 uC; uniform vec3 uRV; uniform vec3 uUV; uniform vec3 uCenter;',
    'uniform vec2 uViewport; uniform vec2 uScreenCenter; uniform vec2 uDrag; uniform vec2 uVelocity; uniform vec2 uPointer; uniform vec2 uPointerVelocity;',
    'uniform float uR; uniform float uDpr; uniform float uTime; uniform float uRegion; uniform float uLift; uniform float uHover;',
    'varying vec3 vColor; varying float vAlpha; varying float vCore; varying float vSparkle;',
    'void main(){',
    '  if(abs(aMeta.x-uRegion)>.24 || aGap<uGap){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}',
    '  vec3 p = aPos;',
    '  float selected = 1.0 - step(0.24, abs(aMeta.x - uRegion));',
    '  float land = aMeta.y;',
    '  float edge = aMeta.z;',
    '  float depth = dot(p, uC);',
    '  vec3 unit = normalize(p);',
    /* 主体点阵不做切向流动，避免在国家内部打转。 */
    /* 少量粒子只沿各自球面法线向外蒸发，在轮廓四周形成离散细沙。 */
    '  float evaporating = mix(step(0.988, aSeed.z), step(0.86, aSeed.z), land) * (1.0 - edge);',
    '  float life = fract(aSeed.x + uTime * mix(0.016 + aSeed.y * 0.012, 0.024 + aSeed.y * 0.018, land));',
    '  float lifeAlpha = pow(sin(life * 3.14159265), 0.85);',
    '  float stream = pow(life, 1.55) * evaporating;',
    '  vec2 screenDirection = vec2(dot(unit, uRV), -dot(unit, uUV));',
    '  vec3 planarOut = uRV * screenDirection.x + uUV * screenDirection.y;',
    '  float planarLength = length(planarOut);',
    '  float frontSurface = smoothstep(-0.10, 0.35, depth);',
    '  p += unit * (0.035 + aSeed.z * 0.125) * stream;',
    '  p += planarOut / max(planarLength, 0.08) * (0.025 + aSeed.y * 0.080) * stream * frontSurface;',
    /* 指针下只有连续的柔性隆起与速度拖曳，没有环带或正弦涟漪。 */
    '  vec2 baseScreen = uScreenCenter + vec2(dot(p, uRV), -dot(p, uUV)) * uR;',
    '  float pointerDistance = length((baseScreen - uPointer) / max(uR, 1.0));',
    '  float hoverMask = exp(-pointerDistance * pointerDistance * 19.0) * uHover * smoothstep(-0.06, 0.18, depth) * (1.0 - selected * uLift);',
    '  float pointerEnergy = clamp(length(uPointerVelocity) / 900.0, 0.0, 1.0);',
    '  p += unit * (0.052 + pointerEnergy * 0.026) * hoverMask;',
    '  p += uC * 0.038 * hoverMask;',
    /* 整个区域共享完全相同的平移和基础抬升；中心隆起只是额外项，不会再像单国被拖出。 */
    '  float e = uLift * selected;',
    '  vec3 radial = normalize(uCenter);',
    '  float centerWeight = pow(max(dot(normalize(aPos), radial), 0.0), 4.0);',
    '  vec3 gathered = normalize(mix(p, radial, 0.045 + aSeed.y * 0.025));',
    '  p = mix(p, gathered * length(aPos), e);',
    '  p += radial * (0.20 + centerWeight * 0.30 + aSeed.z * 0.018) * e;',
    '  p += uC * (0.12 + centerWeight * 0.20) * e;',
    '  p += (uRV * uDrag.x - uUV * uDrag.y) * e / max(uR, 1.0);',
    '  p -= (uRV * uVelocity.x - uUV * uVelocity.y) * (0.018 + centerWeight * 0.022) * e / max(uR, 1.0);',
    '  depth = dot(p, uC);',
    '  float perspective = 1.0 / (1.0 - depth * mix(0.075, 0.20, selected * uLift));',
    '  vec2 screen = uScreenCenter + vec2(dot(p, uRV), -dot(p, uUV)) * uR * perspective;',
    '  vec2 ndc = screen / uViewport * 2.0 - 1.0;',
    '  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);',
    '  float front = smoothstep(-0.32, 0.72, depth);',
    '  float size = mix(0.18, 0.86, front) * (0.84 + aSeed.y * 0.14);',
    '  size *= mix(0.70, 1.0, land);',
    '  size += edge * (0.04 + front * 0.08);',
    '  size += pow(aSeed.z, 10.0) * front * 0.035;',
    '  size *= 1.0 - evaporating * life * 0.70;',
    '  size += selected * uLift * (0.025 + aSeed.z * 0.050) + hoverMask * (0.040 + pointerEnergy * 0.060);',
    /* 只有约 0.8% 的悬浮陆地粒子成为短暂散粉闪光。 */
    '  float sparkle = step(0.992, aSeed.z) * selected * clamp(uLift, 0.0, 1.0);',
    '  float flash = 0.5 + 0.5 * sin(uTime * (4.0 + aSeed.x * 5.0) + aSeed.y * 40.0);',
    '  vSparkle = sparkle * pow(flash, 3.0);',
    '  size += vSparkle * (0.18 + aSeed.x * 0.32);',
    '  gl_PointSize = clamp(size * uDpr * perspective, 0.22, 2.0 * uDpr);',
    '  float idle = 0.90 + 0.10 * sin(uTime * 0.40 + aSeed.z * 12.0);',
    '  float baseAlpha = mix(0.001 + front * 0.004, 0.120 + front * 0.72, land) * (0.80 + aSeed.x * 0.34);',
    '  baseAlpha *= 1.0 + edge * 0.85;',
    '  float evaporationAlpha = mix(1.0, lifeAlpha, evaporating);',
    '  vAlpha = min(1.0, baseAlpha * idle * evaporationAlpha * (1.0 + hoverMask * (0.48 + pointerEnergy * 0.30)) * mix(1.0 - uLift * 0.46, 1.16, selected * uLift) + vSparkle * 0.35);',
    '  float mono = mix(0.16, 1.0, land) * (1.0 + front * 0.12 + edge * 0.20 + selected * uLift * 0.12 + hoverMask * 0.10);',
    '  vColor = vec3(mono);',
    '  vColor = mix(vColor, vec3(1.0), clamp(vSparkle * 1.4, 0.0, 1.0));',
    '  vCore = 0.62 + aSeed.x * 0.22;',
    '}'
  ].join('\n');
  var FRAGMENT = [
    'precision mediump float;',
    'varying vec3 vColor; varying float vAlpha; varying float vCore; varying float vSparkle;',
    'void main(){',
    '  vec2 q = gl_PointCoord - 0.5;',
    '  float d = length(q) * 2.0;',
    '  if(d > 1.0) discard;',
    '  float core = 1.0 - smoothstep(0.02, vCore, d);',
    '  float halo = (1.0 - smoothstep(0.18, 1.0, d)) * 0.08;',
    '  float rayX = pow(max(0.0, 1.0 - abs(q.x) * 2.0), 14.0);',
    '  float rayY = pow(max(0.0, 1.0 - abs(q.y) * 2.0), 14.0);',
    '  float star = (rayX + rayY) * (1.0 - smoothstep(0.05, 1.0, d));',
    '  float alpha = max((core + halo) * vAlpha, (core + star * 0.60 + halo) * vSparkle);',
    '  gl_FragColor = vec4(vColor * (0.82 + core * 0.34 + vSparkle * 0.35), alpha);',
    '}'
  ].join('\n');
    var seed = 0x51f15e;
    function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }

    var glCanvas = document.createElement('canvas');
    var gl = glCanvas.getContext('webgl', {
      alpha: true, antialias: false, depth: false, stencil: false,
      preserveDrawingBuffer: true, powerPreference: 'high-performance'
    });
    if (!gl) throw new Error('当前浏览器未启用 WebGL，无法运行 GPU 粒子星球');
    var positions = new Float32Array(POINTS * 3), seeds = new Float32Array(POINTS * 3);
    var meta = new Float32Array(POINTS * 3);
    const liftGaps=new Float32Array(POINTS);
    var regionIndex = regions.regionIndex;
    var centers = REGION_KEYS.map(function () { return [0, 0, 0]; });
    var landPoints = 0, borderPoints = 0;
    /* 94% 的点均匀铺满陆地，6% 留给海洋。经纬度必须独立采样，
       不能共用同一个递推序号，否则两点列会相关并退化成一条螺旋线。 */
    for (var i = 0; i < POINTS; i++) {
      var wantLand = i < LAND_TARGET, y, rr, angle, ux, uz, lon, lat, mx, my, ci;
      do {
        y = 1 - 2 * random();
        angle = random() * TAU;
        rr = Math.sqrt(Math.max(0, 1 - y * y));
        ux = Math.cos(angle) * rr; uz = Math.sin(angle) * rr;
        lon = Math.atan2(uz, ux) / D2R; lat = Math.asin(clamp(y, -1, 1)) / D2R;
        mx = clamp(Math.floor((lon + 180) / 360 * mapW), 0, mapW - 1);
        my = clamp(Math.floor((90 - lat) / 180 * mapH), 0, mapH - 1);
        ci = mapCountry(mx, my);
      } while ((ci >= 0) !== wantLand);
      var edge = 0;
      if (ci >= 0) {
        for (var n = 0; n < borderSamples.length; n++) {
          if (mapCountry(mx + borderSamples[n][0], my + borderSamples[n][1]) !== ci) { edge = 1; borderPoints++; break; }
        }
      }

      var radius = ci >= 0 ? 0.992 + random() * 0.025 : 0.982 + random() * 0.026;
      positions[i * 3] = ux * radius; positions[i * 3 + 1] = y * radius; positions[i * 3 + 2] = uz * radius;
      seeds[i * 3] = random(); seeds[i * 3 + 1] = random(); seeds[i * 3 + 2] = random();
      if (ci >= 0) {
        liftGaps[i]=borderDistance(ux,y,uz,ci);
        var co = countries[ci], ri = regionIndex[co.region];
        meta[i * 3] = ri; meta[i * 3 + 1] = 1; meta[i * 3 + 2] = edge; landPoints++;
        var center = centers[ri - 1]; center[0] += ux; center[1] += y; center[2] += uz;
      } else {
        meta[i * 3] = 0; meta[i * 3 + 1] = 0; meta[i * 3 + 2] = 0;
      }
    }
    centers = centers.map(function (v, i) {
      if (Math.hypot(v[0], v[1], v[2]) < 0.0001) return [0, 0, 1];
      return normalize(v);
    });
    centers.forEach((v,i)=>{regions.centers[i]=v;});
    var program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    function buffer(name, data, size) {
      var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(program, name); gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); return buf;
    }
    buffer('aGap',liftGaps,1);
    buffer('aPos', positions, 3); buffer('aSeed', seeds, 3); buffer('aMeta', meta, 3);
    var uniforms = {};
    ['uGap','uC','uRV','uUV','uCenter','uViewport','uScreenCenter','uDrag','uVelocity','uPointer','uPointerVelocity','uR','uDpr','uTime','uRegion','uLift','uHover'].forEach(function (name) {
      uniforms[name] = gl.getUniformLocation(program, name);
    });
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.clearColor(0, 0, 0, 0);
    var lastWidth=0,lastHeight=0,lastDpr=0;
    return function drawLiftedRegion(b, view, opacity) {
      var dpr = Math.min(2, (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
      var width = Math.max(1, Math.round(view.W * dpr)), height = Math.max(1, Math.round(view.H * dpr));
      if (width !== lastWidth || height !== lastHeight || dpr !== lastDpr) {
        glCanvas.width = width; glCanvas.height = height; lastWidth = width; lastHeight = height; lastDpr = dpr;
      }
      gl.viewport(0, 0, width, height); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(program);
      gl.uniform3fv(uniforms.uC, view.C); gl.uniform3fv(uniforms.uRV, view.RV); gl.uniform3fv(uniforms.uUV, view.UV);
      var ri = regionIndex[active.region] || 0;
      gl.uniform3fv(uniforms.uCenter, ri ? centers[ri - 1] : [0, 0, 1]);
      gl.uniform2f(uniforms.uViewport, view.W, view.H);
      gl.uniform2f(uniforms.uScreenCenter, view.cx, view.cy);
      gl.uniform2f(uniforms.uDrag, active.x, active.y);
      gl.uniform2f(uniforms.uVelocity, clamp(active.vx, -1500, 1500), clamp(active.vy, -1500, 1500));
      gl.uniform2f(uniforms.uPointer, active.hoverX, active.hoverY);
      gl.uniform2f(uniforms.uPointerVelocity, clamp(active.pointerVX, -1800, 1800), clamp(active.pointerVY, -1800, 1800));
      gl.uniform1f(uniforms.uR, view.R); gl.uniform1f(uniforms.uDpr, dpr);
      gl.uniform1f(uniforms.uTime, active.time); gl.uniform1f(uniforms.uRegion, ri); gl.uniform1f(uniforms.uLift, active.lift);
      gl.uniform1f(uniforms.uGap,effects.border?effects.width/2:0);
      gl.uniform1f(uniforms.uHover, active.hover);
      gl.drawArrays(gl.POINTS, 0, POINTS);
      b.save(); b.globalCompositeOperation = 'source-over'; b.globalAlpha = opacity;
      b.drawImage(glCanvas, 0, 0, view.W, view.H); b.restore();
    };
    }
    let liftLayer=null;
    if(gl){
      try{liftLayer=makeLiftLayer();}catch(error){console.warn('使用兼容区域抬升效果',error);}
    }
    const driftOut=[0,0,1];
    const fullCount=440000;
    const capacity = gl ? fullCount : 72000;
    // A sparse canvas sprite represents several GPU points. Match integrated
    // area and compensate for the softer edge of the filtered sprite atlas.
    const coverageScale=1.13*Math.sqrt(fullCount/capacity);
    const data = new Float32Array(capacity * 8);
    const pointGaps=new Float32Array(capacity);
    const pointRegions=new Float32Array(capacity);
    for(let i=0;i<capacity;i++){
      const land = random() < .66;
      let x,y,z,country,mx,my;
      do {
        y = 2 * random() - 1;
        const lon = random() * TAU - Math.PI, parallel = Math.sqrt(1-y*y);
        x = parallel*Math.cos(lon); z = parallel*Math.sin(lon);
        mx = Math.min(mapW-1,Math.floor((lon/TAU+.5)*mapW));
        my = Math.min(mapH-1,Math.floor((.5-Math.asin(y)/Math.PI)*mapH));
        country = mapCountry(mx,my);
      } while ((country>=0) !== land);
      const edge = land && borderSamples.some(([dx,dy])=>mapCountry(mx+dx,my+dy)!==country);
      if(land)pointRegions[i]=regions.regionIndex[countries[country].region];
      pointGaps[i]=land?borderDistance(x,y,z,country):160;
      data.set([x,y,z,random(),random(),random(),country+1,Number(edge)],i*8);
    }
    // Country colours are shared by every grain in the same country.
    const palette = new Uint8Array(256*4);
    let paletteSignature = null;
    function updatePalette(){
      const signature=JSON.stringify([S.fills,S.marks]);
      if(signature === paletteSignature)return false;
      paletteSignature=signature;
      palette.fill(0);
      countries.forEach((country,i)=>{
        const tint=S.fills[i], mark=markPowerAt(i);
        if(!tint && !mark)return;
        const rgb=parseInt((tint || '#ffce85').slice(1),16), k=(i+1)*4;
        palette.set([rgb>>16,(rgb>>8)&255,rgb&255,Math.min(255,160+mark*48)],k);
      });
      return true;
    }
    let program, u={}, colourMap, classicProgram, optionsUniforms, classicUniforms;
    if(gl){
      const vertex = `
        precision highp float;
        attribute vec3 position, noise;
        attribute vec2 country;
        attribute float pointRegion;
#ifdef OPTIONAL_EFFECTS
        attribute float pointGap;
        uniform float gapHalf,blackSea,useWind,windPower;
#endif
        uniform float liftedRegion, layerOpacity;
        uniform vec3 rightAxis, upAxis, frontAxis;
        uniform vec2 centre, viewport, pointer;
        uniform float influence;
        uniform float radius, pixelRatio, phase, strength, seconds;
        varying vec3 grain;
        varying highp vec2 pixelCentre; varying highp float diameter;
        ${grainField.grainGL}
        void main(){
#ifdef OPTIONAL_EFFECTS
          if(pointGap<gapHalf || (blackSea>.5 && country.x<.5)){gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;grain=vec3(0.);return;}
#endif
          vec3 n=vec3(dot(position,rightAxis), dot(position,upAxis), dot(position,frontAxis));
          vec2 xy=vec2(n.x,-n.y);
          float front=smoothstep(-.025,.08,n.z);
          float sweep=phase*2.25-.65*xy.x-.20*noise.y;
          float wave=smoothstep(-.6,.12,sweep)*(1.-smoothstep(.14,1.05,sweep));
          vec2 delta=xy-pointer;
          float nearMouse=exp(-28.*dot(delta,delta))*front*influence;
          float angle=noise.x*6.2831853;
          vec2 dir=vec2(cos(angle),sin(angle));
          vec2 shift=(vec2(.34,-.12)+dir*(.12+.63*noise.y))*wave;
#ifdef OPTIONAL_EFFECTS
          float opacityDrift=1.;
          if(useWind>.5){
            float launch=smoothstep(0.,.24,phase)*(1.-smoothstep(.30+.20*noise.z,1.,phase));
            vec3 flow=localDrift(xy,noise,seconds,windPower);
            shift=vec2(1.,-.115)*(.08+.19*noise.y)*launch;
            xy+=flow.xy;opacityDrift=flow.z;
          }
#endif
          shift+=(dir*.10+delta*.34)*nearMouse;
          shift+=dir*sin(seconds*.55+angle)*.003*noise.z;
          xy+=shift*strength;
          vec2 screen=centre+radius*xy;
          vec2 clip=2.*screen/viewport-1.;
          gl_Position=vec4(clip.x,-clip.y,0.,1.);
          float sunlight=max(0.,dot(n,normalize(vec3(${grainField.sun.join(",")}))));
          float land=step(.5,country.x);
          float energy=(.27+1.26*sunlight)*mix(.85,1.00,land)+country.y*.11;
          grain=vec3(country.x,energy,front*(.64+.36*noise.z)*(1.-.32*wave));
#ifdef OPTIONAL_EFFECTS
          grain.z*=opacityDrift;
#endif
          if(liftedRegion>.5 && abs(pointRegion-liftedRegion)<.25)grain.z*=1.-layerOpacity;
          diameter=clamp((.96+.75*noise.y+country.y*.12)*pixelRatio*clamp(sqrt(radius/320.),.80,2.6),1.,6.);
          pixelCentre=vec2(screen.x,viewport.y-screen.y)*pixelRatio;gl_PointSize=ceil(2.*max(.83,diameter*.61)+2.);
        }`;
      const fragment = `
        precision mediump float;
        varying vec3 grain;
        uniform sampler2D colours;
        varying highp vec2 pixelCentre; varying highp float diameter;
        ${grainField.coverageGL}
        void main(){
          if(grain.z<=.001)discard;
          float coverage=grainCoverage(gl_FragCoord.xy-pixelCentre,diameter);
          vec4 tint=texture2D(colours,vec2((grain.x+.5)/256.,.5));
          vec3 paper=vec3(.99,.955,.89)*grain.y;
          vec3 rgb=mix(paper,tint.rgb*(.6+grain.y*.7),tint.a);
          gl_FragColor=vec4(rgb*1.30,coverage*grain.z);
        }`;
      function linkGrains(sourceText,shared){
      const handle=gl.createProgram();
      for(const [type,source] of [[gl.VERTEX_SHADER,sourceText],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(type);
        gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(handle,shader);gl.deleteShader(shader);
      }
      if(shared)for(const name of ['position','noise','country','pointRegion']){
        gl.bindAttribLocation(handle,gl.getAttribLocation(shared,name),name);
      }
      gl.linkProgram(handle);
      if(!gl.getProgramParameter(handle,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(handle));
        return handle;
      }
      program=linkGrains("#define OPTIONAL_EFFECTS\n"+vertex);
      classicProgram=linkGrains(vertex,program);
      gl.useProgram(program);
      const buffer=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
      for(const [name,n,offset] of [['position',3,0],['noise',3,12],['country',2,24]]){
        const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc,n,gl.FLOAT,false,32,offset);
      }
      const gapBuffer=gl.createBuffer(),gapLoc=gl.getAttribLocation(program,'pointGap');
      gl.bindBuffer(gl.ARRAY_BUFFER,gapBuffer);gl.bufferData(gl.ARRAY_BUFFER,pointGaps,gl.STATIC_DRAW);
      gl.enableVertexAttribArray(gapLoc);gl.vertexAttribPointer(gapLoc,1,gl.FLOAT,false,0,0);
      const regionBuffer=gl.createBuffer(), regionLoc=gl.getAttribLocation(program,'pointRegion');
      gl.bindBuffer(gl.ARRAY_BUFFER,regionBuffer);gl.bufferData(gl.ARRAY_BUFFER,pointRegions,gl.STATIC_DRAW);
      gl.enableVertexAttribArray(regionLoc);gl.vertexAttribPointer(regionLoc,1,gl.FLOAT,false,0,0);
      for(const name of ['gapHalf','blackSea','useWind','windPower','liftedRegion','layerOpacity','rightAxis','upAxis','frontAxis','centre','viewport','pointer','radius','pixelRatio','phase','strength','seconds','influence'])
        u[name]=gl.getUniformLocation(program,name);
      optionsUniforms=u;classicUniforms={};
      for(const name of Object.keys(u))classicUniforms[name]=gl.getUniformLocation(classicProgram,name);
      colourMap=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,colourMap);
      for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,key,gl.NEAREST);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE);gl.clearColor(.013,.013,.016,1);
    }
    function easeBetween(lo,hi,value){const t=clamp((value-lo)/(hi-lo),0,1);return t*t*(3-2*t);}
    let pointerX=8, pointerY=8, influence=0, lastPaint=0;
    return function paint(b){
      const now=performance.now(), phase=gatherDuration ? Math.min(1,(now-gatherStart)/gatherDuration) : 1;
      const count=Math.floor(capacity*grainOptions.density/100);
      const strength=grainOptions.drift/100, newColours=updatePalette();
      const pointerOn=!lowMotion && mouse.over && S.tool==='hand' && !drag;
      const ease=1-Math.exp(-Math.min(100,now-lastPaint)/85);
      lastPaint=now;
      influence+=((pointerOn?1:0)-influence)*ease;
      if(pointerOn){
        const weight=influence<.1 || pointerX===8?1:ease;
        pointerX+=((mouse.x-cx)/R-pointerX)*weight;
        pointerY+=((mouse.y-cy)/R-pointerY)*weight;
      }
      const px=pointerX, py=pointerY;
      const halfGap=effects.border?effects.width/2:0;
      const seconds=lowMotion?0:now/1000;
      const windPower=effects.power/100;
      const ri=regions.regionIndex[regions.active.region] || 0;
      const opacity=ri?Math.min(1,Math.abs(regions.active.lift)*5):0;
      if(gl){
        if(surface.width!==base.width || surface.height!==base.height){surface.width=base.width;surface.height=base.height;}
        const classic=!effects.wind && !effects.ocean && !halfGap;
        gl.useProgram(classic?classicProgram:program);
        u=classic?classicUniforms:optionsUniforms;
        gl.clearColor(effects.ocean?0:.013,effects.ocean?0:.013,effects.ocean?0:.016,1);
        gl.uniform1f(u.gapHalf,halfGap);gl.uniform1f(u.blackSea,Number(effects.ocean));
        gl.uniform1f(u.useWind,Number(effects.wind));gl.uniform1f(u.windPower,windPower);
        gl.viewport(0,0,surface.width,surface.height);gl.clear(gl.COLOR_BUFFER_BIT);
        if(newColours)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,1,0,gl.RGBA,gl.UNSIGNED_BYTE,palette);
        gl.uniform3fv(u.rightAxis,RV);gl.uniform3fv(u.upAxis,UV);gl.uniform3fv(u.frontAxis,C);
        gl.uniform2f(u.centre,cx,cy);gl.uniform2f(u.viewport,W,H);gl.uniform2f(u.pointer,px,py);
        gl.uniform1f(u.radius,R);gl.uniform1f(u.pixelRatio,DPR);gl.uniform1f(u.phase,phase);
        gl.uniform1f(u.influence,influence);gl.uniform1f(u.strength,strength);gl.uniform1f(u.seconds,lowMotion?0:now/1000);
        gl.uniform1f(u.liftedRegion,ri);gl.uniform1f(u.layerOpacity,opacity);
        gl.drawArrays(gl.POINTS,0,count);b.drawImage(surface,0,0,W,H);
      } else {
        b.fillStyle=effects.ocean?'#000':'#030304';b.fillRect(0,0,W,H);
        b.save();b.globalCompositeOperation='lighter';
        for(let i=0;i<count*8;i+=8){
          const x=data[i],y=data[i+1],z=data[i+2], depth=x*C[0]+y*C[1]+z*C[2];
          if(depth<=0 || pointGaps[i/8]<halfGap || (effects.ocean && data[i+6]===0))continue;
          const sx=x*RV[0]+y*RV[1]+z*RV[2],sy=-(x*UV[0]+y*UV[1]+z*UV[2]);
          const wave=Math.max(0,1-Math.abs(phase*2.25-.65*sx-.2*data[i+4]-.18)/.85);
          const near=influence*Math.exp(-28*((sx-px)**2+(sy-py)**2));
          const angle=TAU*data[i+3], scatter=(wave*(.12+.63*data[i+4])+near*.1)*strength;
          let dx=Math.cos(angle)*scatter+.34*wave*strength,dy=Math.sin(angle)*scatter-.12*wave*strength,windAlpha=1;
          if(effects.wind){
            const launch=easeBetween(0,.24,phase)*(1-easeBetween(.30+.20*data[i+5],1,phase));
            const flow=grainField.drift(sx,sy,data[i+3],data[i+4],data[i+5],seconds,windPower,driftOut);
            dx=strength*(launch*(.08+.19*data[i+4])+(Math.cos(angle)*.10+(sx-px)*.34)*near)+flow[0];
            dy=strength*(-.115*launch*(.08+.19*data[i+4])+(Math.sin(angle)*.10+(sy-py)*.34)*near)+flow[1];
            windAlpha=flow[2];
          }
          const id=data[i+6],k=id*4;
          b.fillStyle=palette[k+3]?'rgb('+palette[k]+','+palette[k+1]+','+palette[k+2]+')':'#fff4df';
          b.globalAlpha=Math.min(1,(.16+.84*grainField.sunlight(sx,-sy,depth))*(id ? .94 : .43));
          const size=coverageScale*clamp((.96+.75*data[i+4]+data[i+7]*.12)*grainField.zoomScale(R),1/DPR,6/DPR);
          b.globalAlpha*=windAlpha;
          if(ri && pointRegions[i/8]===ri)b.globalAlpha*=1-opacity;
          if(!palette[k+3]){
            b.globalAlpha=(.64+.36*data[i+5])*windAlpha*(ri && pointRegions[i/8]===ri?1-opacity:1);
            grainField.dot(b,cx+R*(sx+dx),cy+R*(sy+dy),size,.27+1.26*grainField.sunlight(sx,-sy,depth));
          }else b.fillRect(cx+R*(sx+dx),cy+R*(sy+dy),size,size);
        }
        b.restore();
      }
      if(opacity>0){
        const view={cx,cy,R,C,RV,UV,W,H};
        if(liftLayer)liftLayer(b,view,opacity);
        else{
          b.save();b.fillStyle='#fff';
          for(let i=0;i<count;i++){
            if(pointRegions[i]!==ri || pointGaps[i]<halfGap)continue;
            const k=i*8, v=[data[k],data[k+1],data[k+2]];
            const p=regions.projectNode({v},view,ri);
            if(p.z<=0)continue;
            b.globalAlpha=opacity*Math.min(1,.12+.72*p.z);
            const size=Math.max(1,R/310)*(1+data[k+4]*.42);
            b.fillRect(p.x,p.y,size,size);
          }
          b.restore();
        }
      }
    };
  }


  /* ---------------- 对外调试接口 ---------------- */
  function makeStroke(pts, color, size) {
    var st = { col: color || '#ff5470', aw: Math.max(0.0008, (size || 7) / R), pts: [], n: 0 };
    for (var i = 0; i < pts.length; i++) { st.pts.push(pts[i][0], pts[i][1]); st.n++; }
    return st;
  }

  function expose() {
    window.GP = {
      get drawing() {
        const {strokes,fills,labels,marks,marksBy,marksMine} = S;
        return {content:{strokes,fills,labels,marks,marksBy,marksMine},index:STR_BY_ID,undoStack,redoStack};
      },
      set drawing(value) {
        Object.assign(S,value.content);
        STR_BY_ID=value.index; undoStack=value.undoStack; redoStack=value.redoStack;
        baseDirty=needRender=true;
      },
      S: S, C: COUNTRIES, particles:regions, setParticleMode,
      grainScene:()=>({power:effects.wind?effects.power/100:0,radius:R,dpr:DPR,density:grainOptions.density/72}),
      musicScene:()=>({width:W,height:H,cx,cy,radius:editableRadius(),zoom:S.zoom,
        order:DRAW_ORDER,countries:COUNTRIES,marks:S.marks}),
      markLight:flatEdition?null:{
        brightnessAt(n){return window.MarkLight.brightness(material.markCurve,n);},
        preview(country,n){
          if(!canTestMarks() || !Number.isSafeInteger(n) || n<0 || n>1000000)return false;
          const ci=typeof country==='string'?COUNTRIES.findIndex(c=>c.name===country || c.cn===country):country;
          if(!Number.isInteger(ci) || !COUNTRIES[ci] || COUNTRIES[ci].unclaimed)return false;
          openMarkTest(ci,n);setCountryView(ci);return true;
        },
        endPreview(){markTestUI?.close();}
      },
      render: function () { baseDirty = true; needRender = true; },
      addStroke: function (pts, color, size) {
        var st = makeStroke(pts, color, size);
        st.id = newStrokeId();
        st.owner = mySid();
        STR_BY_ID[st.id] = st;
        S.strokes.push(st);
        if (HOOKS) {
          if (HOOKS.strokeStart) HOOKS.strokeStart(st);
          if (HOOKS.strokePoint) HOOKS.strokePoint(st);
          if (HOOKS.strokeCommit) HOOKS.strokeCommit(st);
        }
        needRender = true;
      },
      fill: function (nameOrIdx, color) {
        var idx = typeof nameOrIdx === 'number' ? nameOrIdx : -1;
        if (idx < 0) {
          for (var i = 0; i < COUNTRIES.length; i++) {
            if (COUNTRIES[i].name === nameOrIdx || COUNTRIES[i].cn === nameOrIdx) { idx = i; break; }
          }
        }
        if (idx >= 0) {
          var prev = S.fills[idx];
          S.fills[idx] = color || '#ff5470';
          if (HOOKS && HOOKS.fill) HOOKS.fill(idx, S.fills[idx], prev);
          baseDirty = true; needRender = true;
        }
        return idx;
      },
      setView: function (lon, lat, zoom) {
        S.lon = lon; S.lat = lat;
        if (zoom) { S.zoom = zoom; R = baseR * S.zoom; buildGradients(); }
        inertia.on = false;
        drag = null;
        baseDirty = true; needRender = true;
      },
      /* ---- 协作层接口 ---- */
      owner: 'me',
      geoToScreen: function (lon, lat) { return geoScreen(lon, lat); },
      attach: function (h) {
        HOOKS = h || null;markTestUI?.permissions();
        EXT_HIST = !!(h && h.externalHistory);
        undoStack.length = 0;
        redoStack.length = 0;
      },
      syncMarkRole: function(){markTestUI?.permissions();},
      syncHistory: function () {}, // Older collaboration clients call this after history changes.
      toast: function (msg) { if (HOOKS && HOOKS.denied) HOOKS.denied(msg); },
      remote: {
        begin: function (id, col, aw, owner, brushKind) {
          if (!id || STR_BY_ID[id]) return STR_BY_ID[id] || null;
          var st = {
            id: id, owner: owner || '', remote: true, brushKind:brushKind || 'ink',
            col: col || '#ff5470', aw: Math.max(0.0005, Number(aw) || 0.01),
            pts: [], n: 0, pw: []
          };
          STR_BY_ID[id] = st;
          S.strokes.push(st);
          needRender = true;
          return st;
        },
        points: function (id, flat, widths) {
          var st = STR_BY_ID[id];
          if (!st || !flat || !flat.length) return;
          if (!st.pw) st.pw = [];
          var pairs = flat.length >> 1;
          var hasW = widths && widths.length === pairs;
          for (var i = 0; i + 1 < flat.length; i += 2) {
            var lon = Number(flat[i]), lat = Number(flat[i + 1]);
            if (!isFinite(lon) || !isFinite(lat)) { pairs = st.pw.length; continue; }
            st.pts.push(lon, lat);
            st.pw.push(hasW ? Math.max(0, Math.min(255, widths[i >> 1] | 0)) : 255);
            st.n++;
          }
          st._built = false;
          needRender = true;
        },
        remove: function (id) {
          var st = STR_BY_ID[id];
          if (!st) return;
          var i = S.strokes.indexOf(st);
          if (i >= 0) S.strokes.splice(i, 1);
          delete STR_BY_ID[id];
          needRender = true;
        },
        /* 整笔覆盖：一笔画完后用权威数据替换，修掉实时同步的抖动与丢点 */
        replace: function (id, col, aw, owner, pts, widths, brushKind) {
          if (!id || !pts || pts.length < 2) return;
          var st = STR_BY_ID[id];
          if (!st) {
            st = {
              id: id, owner: owner || '', remote: true, brushKind:brushKind || 'ink',
              col: col || '#ff5470', aw: Math.max(0.0005, Number(aw) || 0.01),
              pts: [], n: 0, pw: []
            };
            STR_BY_ID[id] = st;
            S.strokes.push(st);
          }
          if (brushKind) st.brushKind=brushKind;
          var arr = new Array(pts.length);
          for (var k = 0; k < pts.length; k++) arr[k] = +pts[k];
          st.pts = arr;
          st.n = arr.length >> 1;
          if (widths && widths.length === st.n) {
            var w = new Array(widths.length);
            for (var q = 0; q < widths.length; q++) {
              var x = +widths[q];
              w[q] = (isFinite(x) ? Math.max(0, Math.min(255, x | 0)) : 255);
            }
            st.pw = w;
          } else {
            st.pw = null;
          }
          st._built = false;
          needRender = true;
        },
        has: function (id) { return !!STR_BY_ID[id]; },
        fill: function (ci, color) {
          if (color === null || color === undefined) delete S.fills[ci];
          else S.fills[ci] = color;
          baseDirty = true;
          needRender = true;
        },
        label: function (o) {
          if (!o || !o.id || typeof o.text !== 'string' || !o.text) return;
          for (var i = 0; i < S.labels.length; i++) if (S.labels[i].id === o.id) return;
          var lon = Number(o.lon), lat = Number(o.lat);
          if (!isFinite(lon) || !isFinite(lat)) return;
          S.labels.push({
            id: o.id, owner: o.owner || '', lon: lon, lat: lat,
            c: (o.c === undefined || o.c === null) ? -1 : (o.c | 0),
            text: String(o.text), t: Number(o.t) || Date.now()
          });
          needRender = true;
        },
        unlabel: function (id) {
          for (var i = S.labels.length - 1; i >= 0; i--) {
            if (S.labels[i].id !== id) continue;
            S.labels.splice(i, 1);
            break;
          }
          closeLabelPop();
          needRender = true;
        },
        mark: function (c, n, mine, by) {
          if (n > 0) S.marks[c] = n;
          else delete S.marks[c];
          if (Array.isArray(by)) {
            if (by.length) S.marksBy[c] = by.slice();
            else delete S.marksBy[c];
          }
          if (mine === true) S.marksMine[c] = true;
          baseDirty = true;
          needRender = true;
          if (markPopC === c) renderMarkPop();
        },
        wipe: function (scope) {
          if (scope === 'all' || scope === 'marks') {
            S.marks = Object.create(null);
            S.marksBy = Object.create(null);
            S.marksMine = Object.create(null);
            closeMarkPop();
          }
          if (scope === 'all' || scope === 'strokes') {
            S.strokes.length = 0;
            for (var k in STR_BY_ID) delete STR_BY_ID[k];
            S.draft = null;
          }
          if (scope === 'all' || scope === 'labels') {
            S.labels.length = 0;
            closeLabelPop();
          }
          if (scope === 'all') S.fills = Object.create(null);
          baseDirty = true;
          needRender = true;
        },
        reset: function () {
          S.strokes.length = 0;
          for (var k in STR_BY_ID) delete STR_BY_ID[k];
          S.fills = Object.create(null);
          S.labels.length = 0;
          S.marks = Object.create(null);
          S.marksBy = Object.create(null);
          S.marksMine = Object.create(null);
          S.draft = null;
          closeLabelPop();
          closeMarkPop();
          hideLabelInput();
          baseDirty = true;
          needRender = true;
        }
      },
      /* 给外部（自检/演示）用的标注、标记入口 */
      addLabel: function (lon, lat, text, c) {
        var idx = (typeof c === 'number') ? c : -1;
        if (idx < 0) {
          var s = geoScreen(lon, lat);
          if (s) idx = pickCountry(s[0], s[1]);
        }
        if (idx >= 0 && COUNTRIES[idx]) {
          var v = COUNTRIES[idx].labV;
          lat = Math.asin(Math.max(-1, Math.min(1, v[1]))) * R2D;
          lon = Math.atan2(v[2], v[0]) * R2D;
        }
        var l = {
          id: newStrokeId(), owner: mySid(), lon: lon, lat: lat,
          c: idx, text: String(text).slice(0, 120), t: Date.now()
        };
        S.labels.push(l);
        if (HOOKS && HOOKS.labelAdd) HOOKS.labelAdd(l);
        needRender = true;
        return l;
      },
      markCountry: function (nameOrIdx) {
        var idx = typeof nameOrIdx === 'number' ? nameOrIdx : -1;
        if (idx < 0) {
          for (var i = 0; i < COUNTRIES.length; i++) {
            if (COUNTRIES[i].name === nameOrIdx || COUNTRIES[i].cn === nameOrIdx) { idx = i; break; }
          }
        }
        if (idx >= 0) toggleMark(idx);
        return idx;
      },
      labels: function () { return S.labels; },
      marks: function () { return S.marks; }
    };
  }

  /* ---------------- 自动化自检 ---------------- */
  function runTest() {
    var log = [];
    function ok(name, cond, extra) {
      log.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : ''));
    }
    var t0 = performance.now();

    S.spin = false; syncChips();
    window.GP.setView(...WORLD_DATA.views.crowd.slice(0, 2), 1.1);
    updateBasis();
    render();

    ok('countries loaded', COUNTRIES.length === WORLD_DATA.countries.length, COUNTRIES.length + ' countries');
    var visCount = 0;
    for (var i = 0; i < COUNTRIES.length; i++) if (COUNTRIES[i].vis) visCount++;
    ok('visible hemisphere', visCount > 10 && visCount < COUNTRIES.length, visCount + ' visible');

    var far = COUNTRIES.filter(co => co.rings.every(r =>
      r.cx * C[0] + r.cy * C[1] + r.cz * C[2] < -r.sinR));
    ok('far side culled', far.every(co => !co.vis), far.length + ' fully hidden regions');

    function fire(type, x, y, id) {
      canvas.dispatchEvent(new PointerEvent(type, {
        clientX: x, clientY: y, pointerId: id || 1, pointerType: 'mouse',
        button: type === 'pointerdown' ? 0 : -1,
        buttons: (type === 'pointerup' || type === 'pointercancel') ? 0 : 1,
        bubbles: true, cancelable: true
      }));
    }

    setTool('brush'); setColor('#ffe066'); setSize(9);
    fire('pointerdown', cx - 120, cy - 40);
    for (var a = 0; a <= 40; a++) {
      var tt = a / 40;
      fire('pointermove', cx - 120 + tt * 240, cy - 40 + Math.sin(tt * Math.PI * 3) * 55);
    }
    fire('pointerup', cx + 120, cy - 40);
    ok('brush stroke', S.strokes.length === 1, S.strokes.length + ' strokes, ' + (S.strokes[0] ? S.strokes[0].n : 0) + ' pts');

    setTool('fill'); setColor('#ff5470');
    var tgt = geoScreen(...WORLD_DATA.views.crowd.slice(0, 2));
    ok('target on land found', !!tgt, tgt ? tgt.map(Math.round).join(',') : 'null');
    if (tgt) {
      fire('pointerdown', tgt[0], tgt[1]);
      fire('pointerup', tgt[0], tgt[1]);
    }
    var nFill = Object.keys(S.fills).length;
    var filledName = '';
    for (var fk in S.fills) filledName += (COUNTRIES[fk].cn || COUNTRIES[fk].name);
    ok('country fill', nFill >= 1, nFill + ' filled: ' + filledName);

    setTool('eraser');
    fire('pointerdown', cx - 120, cy - 40);
    fire('pointermove', cx - 110, cy - 38);
    fire('pointerup', cx - 110, cy - 38);
    ok('eraser', S.strokes.length === 0, S.strokes.length + ' left');

    undo();
    var had = S.strokes.length === 1;
    redo();
    ok('undo/redo', had && S.strokes.length === 0, 'undo=' + (had ? 1 : 0) + ' redo=' + S.strokes.length);

    setTool('hand');
    var lon0 = S.lon;
    fire('pointerdown', cx, cy, 3);
    fire('pointermove', cx + 90, cy + 10, 3);
    fire('pointerup', cx + 90, cy + 10, 3);
    ok('drag rotate', Math.abs(S.lon - lon0) > 5, 'dLon=' + (S.lon - lon0).toFixed(1));

    var z0 = S.zoom;
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -300, bubbles: true, cancelable: true }));
    ok('wheel zoom', S.zoom > z0, S.zoom.toFixed(2));
    S.zoom = 1.1; R = baseR * S.zoom; buildGradients();

    // 收尾画面
    window.GP.setView(...WORLD_DATA.views.crowd.slice(0, 2), 1.15);
    updateBasis();
    var cols = ['#ff5470', '#ff9f43', '#ffe066', '#7bed9f', '#49d3ff', '#c084fc'];
    for (var c = 0; c < cols.length; c++) {
      var pts = [];
      for (var k = 0; k <= 50; k++) {
        var q = k / 50;
        pts.push([-18 + q * 60, 58 + Math.sin(q * Math.PI * 2.2) * 7 - c * 3]);
      }
      window.GP.addStroke(pts, cols[c], 7);
    }
    var heart = [];
    for (var h = 0; h <= 80; h++) {
      var th = h / 80 * Math.PI * 2;
      heart.push([-2 + 16 * Math.pow(Math.sin(th), 3) * 0.6,
        8 + (13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th)) * 0.6]);
    }
    window.GP.addStroke(heart, '#ff2f6d', 8);
    COUNTRIES.filter(co => co.vis).slice(0, 5).forEach((co, i) => window.GP.fill(co.name, cols[i]));
    baseDirty = true; needRender = true;

    // 渲染性能
    updateBasis();
    render();
    var t1 = performance.now(), FR = 30;
    for (var ff = 0; ff < FR; ff++) { S.lon += 1.5; baseDirty = true; render(); }
    var per = (performance.now() - t1) / FR;
    ok('render speed', per < 30, per.toFixed(1) + ' ms/frame');

    // 悬停提示
    setTool('fill');
    window.GP.setView(...WORLD_DATA.views.crowd.slice(0, 2), 1.15);
    updateBasis(); baseDirty = true; render();
    var tp = geoScreen(...WORLD_DATA.views.crowd.slice(0, 2));
    if (tp) fire('pointermove', tp[0], tp[1], 9);
    ok('hover tooltip', S.hover >= 0 && tipEl.classList.contains('show'),
      (S.hover >= 0 ? (COUNTRIES[S.hover].cn || COUNTRIES[S.hover].name) : 'none') + ' tip=' + tipEl.classList.contains('show'));
    S.hover = -1; tipEl.classList.remove('show');

    // PNG 导出
    var url = pictureCanvas().toDataURL('image/png');
    ok('png export', url.length > 20000 && url.indexOf('data:image/png') === 0, Math.round(url.length / 1024) + ' KB');

    var hitName = '';
    for (var m = 0; m < 48; m++) {
      var ang = m / 48 * TAU, rr = R * 0.4;
      var hn = pickCountry(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr);
      if (hn >= 0) hitName += (COUNTRIES[hn].cn || COUNTRIES[hn].name) + ' ';
    }
    ok('hit test', hitName.length > 0, hitName.slice(0, 70));
    setTool('brush');

    var dur = Math.round(performance.now() - t0);
    log.push('elapsed ' + dur + 'ms');
    console.log('GPTEST ' + JSON.stringify(log));
    var el = document.getElementById('hint');
    if (el) {
      el.innerHTML = log.map(function (s) {
        return '<div style="color:' + (s.indexOf('FAIL') === 0 ? '#ff6b81' : '#6ee7a8') + ';font-family:ui-monospace,monospace;font-size:11px">' + s + '</div>';
      }).join('');
      el.classList.remove('fade');
      el.style.maxWidth = '520px';
    }
  }

  /* ---------------- 演示 (?demo=1) ---------------- */
  function runDemo() {
    S.spin = false; syncChips();
    window.GP.setView(100, 16, 1.12);
    var cols = ['#ff5470', '#ff9f43', '#ffe066', '#7bed9f', '#49d3ff', '#c084fc'];
    for (var c = 0; c < cols.length; c++) {
      var pts = [];
      for (var t = 0; t <= 70; t++) {
        var a = t / 70;
        pts.push([38 + a * 118, 61 + Math.sin(a * Math.PI * 2.6) * 8 - c * 3]);
      }
      window.GP.addStroke(pts, cols[c], 7);
    }
    var heart = [];
    for (var i = 0; i <= 90; i++) {
      var th = i / 90 * Math.PI * 2;
      heart.push([152 + 16 * Math.pow(Math.sin(th), 3) * 0.62,
        2 + (13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th)) * 0.62]);
    }
    window.GP.addStroke(heart, '#ff2f6d', 8);
    updateBasis(); render();
    COUNTRIES.filter(co => co.vis).slice(0, 3).forEach((co, i) => window.GP.fill(co.name, cols[i]));
    baseDirty = true; needRender = true;
  }

  /* ---------------- 启动 ---------------- */
  function debugOverlay() {
    var el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:0;top:0;z-index:99;background:#000;color:#0f0;' +
      'font:11px/1.4 monospace;padding:5px;white-space:pre;pointer-events:none';
    document.body.appendChild(el);
    setTimeout(function () {
      function r(sel) {
        var e = document.querySelector(sel);
        if (!e) return 'missing';
        var b = e.getBoundingClientRect();
        return [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)].join(',');
      }
      el.textContent = [
        'innerW=' + window.innerWidth + ' innerH=' + window.innerHeight,
        'docElW=' + document.documentElement.clientWidth,
        'bodyW=' + document.body.scrollWidth + ' scrollH=' + document.body.scrollHeight,
        'chips=' + r('.topright'),
        'dock=' + r('.dock'),
        'cx=' + Math.round(cx) + ' cy=' + Math.round(cy) + ' R=' + Math.round(R)
      ].join('\n');
    }, 400);
  }

  function boot() {
    buildWorld();
    regions=createRegions(COUNTRIES, WORLD_DATA.countries);
    buildSwatches();
    syncChips();
    bindUI();
    setSize(7);
    setColor('#ff5470');
    setTool('hand');
    resize();
    expose();
    if(workspace)document.dispatchEvent(new Event('earth-ready'));
    if(particleMode && !lowMotion)replayGather();
    requestAnimationFrame(frame);

    var q = new URLSearchParams(location.search);
    if (q.has('view')) {
      var vv = q.get('view').split(',').map(Number);
      S.spin = false; syncChips();
      window.GP.setView(vv[0] || 0, vv[1] || 0, vv[2] || 1);
    }
    // 延后一点，等协作层挂上钩子（?demo / ?test 也能产生同步笔迹）
    if (q.has('demo') || q.has('test') || q.has('debug')) {
      setTimeout(function () {
        if (q.has('demo')) runDemo();
        if (q.has('test')) runTest();
        if (q.has('debug')) debugOverlay();
      }, 200);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
