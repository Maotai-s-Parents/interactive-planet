// srcdoc keeps both renderers in the same local document origin. Paths resolve from index.html.
window.crystalDocument = `<!DOCTYPE html>
<html lang="zh-CN" data-edition="standalone">
<head>
<link rel="icon" href="data:,">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<title>星球画板 · Earth Painter</title>
<link rel="stylesheet" href="styles/crystal.css">
<link rel="stylesheet" href="styles/studio.css">
<script src="src/crystal/workspace.js"></script><link rel="stylesheet" href="styles/crystal-2.css">
</head>
<body>
<canvas id="stage"></canvas>

<button class="edge-handle settings-handle" aria-label="显示设置" aria-controls="settingsTools"></button>
<div class="topright" id="settingsTools" role="group" aria-label="设置工具">
  <button class="chip material-toggle" id="btnMaterial" title="设置" aria-label="设置" aria-expanded="false" aria-controls="materialPanel">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 3 .5-1h3l.5 2 2 .9 1.8-.7 2.1 2.1-.8 1.9.9 2 2 .5v3l-2 .5-.9 2 .8 1.8-2.1 2.1-1.8-.8-2 .9-.5 2h-3l-.5-2-2-.9-1.8.8-2.1-2.1.8-1.8-.9-2-2-.5v-3l2-.5.9-2-.8-1.9 2.1-2.1 1.8.7 2-.9z"/><circle cx="12" cy="12" r="3.2"/></svg>
  </button>
  <button class="chip planet-chip" id="planetStyle" type="button" popovertarget="planetMenu" aria-label="星球样式，粒子星球" title="切换星球样式"><span>粒子</span><span class="caret" aria-hidden="true"></span></button>
  <div class="planet-menu" id="planetMenu" popover="auto" role="radiogroup" aria-label="星球样式">
    <label><input type="radio" name="earth-style" value="flat">纯色星球</label>
    <label><input type="radio" name="earth-style" value="crystal">水晶星球</label>
    <label><input type="radio" name="earth-style" value="particles" checked>粒子星球</label>
  </div>
</div>
<button class="edge-handle top-handle" aria-label="显示顶部控件" aria-controls="viewTools"></button>
<div class="topright" id="viewTools" role="group" aria-label="星球视图">
  <button class="chip" id="moonTune" type="button" aria-label="卫星调校" title="卫星调校" aria-controls="moonTunePanel" aria-expanded="false">卫星</button>
  <button class="chip share" id="btnShare" title="复制邀请链接"><i></i><span id="shareTxt">共享</span></button>

  <button class="chip on" id="btnLabels" title="显示国家名称"><i></i>国名</button>
  <button class="chip on" id="btnGrid" title="显示经纬网">经纬</button>
  <button class="chip" id="btnSpin" title="自动旋转"><i></i>自转</button>
  <button class="chip" id="btnReset" title="复位视角 (R)">复位</button>
</div>

<section class="material-panel" id="materialPanel" aria-labelledby="materialTitle" hidden>
  <header><h2 id="materialTitle">设置</h2><button type="button" id="closeMaterial" aria-label="关闭设置">×</button></header>
  <div id="materialSliders" class="material-sliders">
    <button id="restoreMoonTune" type="button" hidden>显示卫星调校入口</button>
    <details class="setting-group" id="crystalSettings" open><summary>水晶材质</summary><div id="crystalRows"></div></details>
    <details class="setting-group" id="lightSettings"><summary>布光与星空</summary>
  <label class="light-choice" hidden>星空背景<select id="material-sky"><option value="black">纯黑星野</option><option value="silver">银蓝银河</option><option value="amber">暖金银心</option><option value="aurora">翡翠极光</option><option value="nebula">玫瑰星云</option><option value="void">无星深空</option></select></label>
  <label class="light-choice" hidden>光源<select id="material-lighting"></select></label>
  <button type="button" id="editRoom" hidden aria-controls="lightRoom">布置房间光源 ↗</button>
    <div id="lightingRows"></div></details>
    <details class="setting-group" id="markSettings"><summary>点亮效果</summary><div id="markRows"></div>
    <details id="markTest" hidden><summary>点亮测试 · 亮度曲线</summary>
      <label class="test-country">测试国家<select id="testCountry"></select></label>
      <div class="test-count"><label for="testCount">模拟次数</label><input id="testScrub" type="range" min="0" max="20" value="1" aria-label="预览零到二十次标记"><input id="testCount" type="number" min="0" max="1000000" step="1" value="1"></div>
      <output id="testReading" aria-live="polite"></output>
      <svg id="markGraph" viewBox="0 0 320 166" role="img" aria-label="标记次数与亮度的自然对数曲线"></svg>
      <div class="test-edit"><label>第 1 次亮度 <input id="curveFirst" type="number" min="0" max="400" step="1"> %</label>
      <label>第 2 次亮度 <input id="curveSecond" type="number" min="0" max="400" step="1"> %</label></div>
      <button id="endMarkTest" type="button">结束模拟</button>
    </details></details>
    <details class="setting-group" id="renderSettings"><summary>渲染设置</summary>
      <label>帧率上限 <span><input id="frameLimit" type="number" min="1" max="240" step="1" value="240"> FPS</span></label>
      <label>像素精度 <select id="pixelScale"><option value="0">自动</option><option value="50">50%</option><option value="75">75%</option><option value="100">100%</option><option value="125">125%</option><option value="150">150%</option><option value="200">200%</option></select></label>
      <label>抗锯齿 <select id="antiAlias"><option value="off">关闭</option><option value="fxaa">FXAA · 快速平滑</option><option value="ssaa">SSAA · 2×2 采样</option></select></label>
      <label>转动时降低精度 <input id="motionScale" type="checkbox" checked></label>
      <output id="renderPixels"></output>
      <output id="renderAdapter" hidden></output>
    </details>
  </div>
  <div class="saved-looks">
    <label for="savedLooks">参数方案</label><select id="savedLooks"><option value="">载入已存方案…</option></select>
    <input id="lookName" aria-label="方案名称" placeholder="方案名称" maxlength="40" autocomplete="off"><button type="button" id="saveLook">保存参数</button>
  </div>
  <footer><button id="resetMaterial" type="button">恢复初始值</button><button id="copyMaterial" type="button">复制参数</button></footer>
  <output id="materialStatus" aria-live="polite"></output>
</section>
<section id="lightRoom" aria-labelledby="roomTitle" hidden>
  <header><h2 id="roomTitle">虚拟布光房</h2><button type="button" id="closeRoom" aria-label="关闭布光房">×</button></header>
  <div class="room-selection room-presets"><label>布光方案 <select id="roomPreset"><option value="custom" disabled>自定义方案</option></select></label><button id="roomUndo" type="button" disabled>撤销换灯</button></div>
  <p id="roomPresetNote"></p>
  <div class="room-tools"><div class="room-views" aria-label="房间视图"><button type="button" id="roomTop" aria-pressed="true">俯视</button><button type="button" id="roomFront" aria-pressed="false">正视</button></div><button type="button" id="roomAdd">＋ 添加灯</button></div>
  <div id="roomPlan" aria-label="光源位置"><span class="room-globe"></span><span id="roomFar">后墙</span><span id="roomNear">镜头</span></div>
  <div class="room-selection"><label>光源 <select id="roomLamp"></select></label><button type="button" id="roomRemove">移除所选灯</button></div>
  <div id="roomFields">
    <label class="room-shape">灯具 <select id="roomShape"><option value="round">圆灯</option><option value="box">柔光箱</option><option value="strip">条形灯</option><option value="pin">小硬光</option></select></label>
    <div class="room-xyz"><label>左右 X<input type="number" id="roomX" step=".1" min="-4" max="4"></label><label>高度 Y<input type="number" id="roomY" step=".1" min="-4" max="4"></label><label>前后 Z<input type="number" id="roomZ" step=".1" min="-4" max="4"></label></div>
    <div class="room-light-row"><label for="roomPower">亮度</label><input type="range" id="roomPower" min="0" max="300"><input type="number" id="roomPowerValue" aria-label="亮度百分比" min="0" max="300" step="1"><span>%</span></div>
    <div class="room-light-row"><label id="roomExtent" for="roomSize">灯面直径</label><input type="range" id="roomSize" min="10" max="180"><input type="number" id="roomSizeValue" aria-labelledby="roomExtent" min=".1" max="1.8" step=".01"><span>R</span></div>
    <div class="room-light-row" id="roomRollRow" hidden><label for="roomRoll">灯面旋转</label><input type="range" id="roomRoll" min="-90" max="90"><input type="number" id="roomRollValue" aria-label="灯面旋转角度" min="-90" max="90" step="1"><span>°</span></div>
    <label class="room-color">灯色 <input type="color" id="roomColor"><output for="roomColor"></output></label>
  </div>
  <p>拖动圆点摆灯。坐标和灯面直径以球半径 R 为单位，正 Z 朝向镜头。</p>
</section>

<button class="edge-handle bottom-handle" aria-label="显示绘图工具" aria-controls="dock"></button>
<div class="dock" id="dock" role="group" aria-label="绘图工具">
    <button class="tool on" data-tool="hand" title="鼠标 (H) · 单击点亮，双击标注，拖动旋转">
      <svg viewBox="0 0 24 24"><path d="m5 3 14 10-7 1.2-3.5 6.2z"/></svg><span>鼠标</span>
    </button>
    <button class="tool" data-tool="brush" aria-controls="brushOptions" title="画笔 (B)">
      <svg viewBox="0 0 24 24"><path d="M4 20l1-4.2 9.4-9.4 3.2 3.2L8.2 19 4 20z"/><path d="M14.4 6.4l3.2 3.2"/></svg>
      <span>画笔</span>
    </button>
    <button class="tool" data-tool="eraser" title="橡皮 (E)">
      <svg viewBox="0 0 24 24"><path d="M7 19h11"/><path d="M9.5 17.5L5 13l8-8 4.5 4.5-8 8z"/></svg>
      <span>橡皮</span>
    </button>
    <button class="tool" data-tool="fill" title="给国家填色 (G)">
      <svg viewBox="0 0 24 24"><path d="M5 11.5l5.5-5.5 6 6-5.5 5.5z"/><path d="M11 4.5V3"/><path d="M19.5 15.2c0 1.5 1.4 1.5 1.4 0 0-1-.7-2-.7-2s-.7 1-.7 2z"/></svg>
      <span>填色</span>
    </button>
  <div id="brushOptions" role="group" aria-label="画笔选项" hidden>
  <label class="brush-kind">笔触<select id="brushKind"><option value="ink">墨线</option><option value="engrave">玻璃刻痕</option><option value="metal">金属镶线</option><option value="fiber">导光纤维</option></select></label>
  <div class="group">
    <div class="swatches" id="swatches"></div>
    <label class="color-pick" title="自定义颜色">
      <input type="color" id="customColor" value="#ff5470">
      <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
    </label>
  </div>

  <div class="group size">
    <svg viewBox="0 0 24 24" class="sz-icon"><circle cx="12" cy="12" r="7.2"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/></svg>
    <input type="range" id="size" min="1" max="42" value="7" aria-label="画笔粗细">
    <span class="sz-val" id="sizeVal">7</span>
    <button class="act taper on" id="btnTaper" title="笔锋：有压感笔按力度，没有就按速度">
      <svg viewBox="0 0 24 24"><path d="M4 18.5c4.5 0 4-13 15-13"/><path d="M4 15.5c3.2 0 3-10 15-10"/></svg>
    </button>
  </div>

  </div>
    <button class="act danger" id="btnClear" title="清空所有涂鸦与填色">
      <svg viewBox="0 0 24 24"><path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/></svg><span>删除</span>
    </button>
    <button class="act" id="btnSave" aria-haspopup="dialog" title="截图与录制">
      <svg viewBox="0 0 24 24"><path d="M3 8h4l2-3h6l2 3h4v11H3z"/><circle cx="12" cy="13" r="3.2"/></svg><span>截图</span>
    </button>
</div>

<dialog id="capturePanel" aria-labelledby="captureTitle">
  <header><h2 id="captureTitle">截图与录制</h2><button id="captureClose" aria-label="关闭">×</button></header>
  <button id="capturePng">保存 PNG 截图</button>
  <label>录制内容<select id="captureMode"><option value="orbit">自动转一圈</option><option value="live">记录我的操作</option></select></label>
  <label>录制帧率<select id="captureFps"><option value="30">30 FPS</option><option value="60">60 FPS</option></select></label>
  <label>录制时长<span><input id="captureSeconds" type="number" required min="1" max="600" step="0.01"> 秒</span></label>
  <button id="captureStart">开始录制</button>
  <output id="captureStatus" aria-live="polite"></output><a id="captureDownload" hidden>下载上次录制</a>
</dialog>
<button id="captureStop" hidden>停止并保存</button>
<div class="tip" id="tip"></div>
<div class="toast" id="toast"></div>


<script src="src/music/mixer.js"></script><script src="src/music/crystal-panel.js"></script><script src="data/world.js"></script>
<script src="src/geo/map-profile.js"></script>

<script src="src/geo/coastlines.js"></script>
<script src="data/crystal-topology.js"></script>
<script src="src/geo/regions.js"></script>
<script src="src/crystal/optics.js"></script>
<script src="src/globe/light-room.js"></script>
<script src="src/globe/mark-light.js"></script>
<script src="src/globe/capture.js"></script>
<script src="src/crystal/renderer.js"></script>

<script src="vendor/zzfx.js"></script><script src="assets/music/presets.js"></script><script src="src/music/settings.js"></script><script src="src/music/synth-standalone.js"></script>
<script src="src/studio/english.js"></script><script src="src/studio/language.js"></script></body>
</html>
`;
