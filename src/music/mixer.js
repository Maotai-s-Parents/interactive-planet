// Shared markup for the music editor and the front views’ audio controls.
window.createPlanetMixer = function createPlanetMixer() {
  const template = document.createElement("template");
  template.innerHTML = `<main>
<header><h1>星球合成器</h1><a href="#">打开星球</a><button class="play" id="play">▶ 开始试听</button></header>
<div class="layout"><div class="instrument">
<div class="bar"><strong>正面投影</strong><output id="visibleCount"></output><output id="position"></output></div>
<div class="scope"><canvas id="globe" width="512" height="512" tabindex="0" aria-label="星球，方向键旋转，加减键或滚轮缩放"></canvas></div>
<div class="legend"><span><i class="dot"></i>未点亮 · 合奏</span><span><i class="dot mark"></i>已点亮 · 领奏</span><span>数字为点亮次数</span></div>
<div class="tools"><div class="row"><div class="actions"><button id="zoomOut" aria-label="缩小星球">−</button><output id="zoomLevel">1×</output><button id="zoomIn" aria-label="放大星球">＋</button><button id="zoomReset">全景</button></div><button id="spin" aria-pressed="true">暂停自转</button></div>
<p class="hint"><strong id="motion">自转中</strong> · 拖动旋转，滚轮或双指缩放，轻点国家增加一次。</p></div>
</div><aside tabindex="0" aria-label="合成器面板">
<div class="row"><h2>三轨混音台</h2><small id="tempoInfo">72 BPM · 4/4</small></div><p class="sub" id="status" role="status">准备试听</p>
<div class="scatter-controls"><label>音乐预设<select id="soundscape"><option value="custom">自定义</option></select></label><button id="restoreSoundscape" hidden>恢复此预设</button></div>
<p class="sub"><span id="soundscapeInfo"></span> <a id="soundscapeSource" target="_blank" rel="noopener noreferrer" hidden></a></p>
<div class="scatter-controls"><label>音乐与激活速度 <input id="musicSpeed" type="range" min="0.5" max="2" step=".05" value="1"><output id="speedValue">1×</output></label><button id="resetSpeed">恢复 1×</button></div>
<div class="locations"><small>对照视角</small><button data-view="pacific">大洋全景</button><button data-view="sea">远洋近景</button><button data-view="islands">群岛海岸</button><button data-view="crowd">多区全景</button><button data-view="close">单国近景</button></div>
<div class="scatter-controls"><label>地域编曲<select id="geography"><option value="responsive">随地貌变化</option><option value="original">原版对照</option></select></label><output id="terrainInfo" class="sub"></output></div>
<div class="scatter-controls"><label title="上下衰减比左右慢，三档均使用椭圆范围">椭圆听区<select id="focusWidth"><option value="2">宽</option><option value="7" selected>聚焦中央</option><option value="14">窄</option></select></label>
<label>额外配器<select id="extraThreshold"><option value="dual" selected>双层 · 40% / 80%</option><option value=".40">单层 · 40%</option><option value=".60">单层 · 60%</option><option value=".80">单层 · 80%</option><option value="off">关闭</option></select></label></div>
<div class="scatter-controls"><label>点亮次数加权 <input id="markInfluence" type="range" min="0" max="2" step=".1" value="1"><output id="markInfluenceValue">1×</output></label>
<label>配器乐句<select id="phraseMode"><option value="cycle">自动轮换</option><option value="original">原句</option><option value="rise">上行应答</option><option value="turn">切分回旋</option></select></label></div>
<p class="sub" id="weightExample"></p>
<section class="track" id="oceanTrack"><div class="row"><h3>海洋 · 和声与留白</h3><output id="sea"></output></div>
<div class="meter"><i id="seaBar"></i></div><small id="harmony"></small></section>
<section class="track" id="landTrack"><div class="row"><h3>未点亮国家 · 合奏</h3><output id="plainCount"></output></div>
<div id="sequence" class="seq" aria-label="本小节八个节奏位置"></div><p class="notes" id="plainNote">等待起奏</p><small id="density"></small></section>
<section class="track" id="leadTrack"><div class="row"><h3>已点亮国家 · 领奏</h3><output id="litCount"></output></div>
<p class="notes warm" id="bellNote">等待点亮</p><small id="bellPool"></small></section>
<section class="track"><h3>随机点亮并试听</h3>
<div class="scatter-controls"><select id="distribution" aria-label="点亮分布"><option value="cluster">相邻一片</option><option value="coast">沿海国家</option><option value="scatter">视野内散点</option></select>
<label>覆盖 <input id="coverage" type="range" min="1" max="100" value="20"><output id="coverageValue">20%</output></label>
<label>次数<select id="countMode"><option value="random">逐国随机 1–10 次</option><option value="fixed">每国固定次数</option></select></label>
<label id="fixedStrength" style="display:none">每国 <input id="strength" type="range" min="1" max="12" value="3"><output id="strengthValue">3 次</output></label></div>
<div class="scatter-controls"><button id="randomize">随机点亮并试听</button><button id="clearRandom">清除随机点亮</button></div>
<small id="randomInfo" role="status">每次替换上一批随机点亮，保留手动标记。</small></section>
<div class="edit"><div class="row"><label for="country"><strong>测试点亮次数</strong></label><select id="country" aria-label="选择测试国家"></select></div>
<div class="actions"><output id="selectedCount">0 次</output><button id="minus" aria-label="减一次">−1</button><button id="plus" aria-label="加一次">+1</button><button id="zero">归零</button><button id="focus">转到此国</button></div>
<div class="actions"><small>对比乐句</small><button data-marks="1">1 次 · 动机</button><button data-marks="4">4 次 · 应答</button><button data-marks="9">9 次 · 二声部</button></div>
<small>测试次数仅在本页有效。</small></div></aside></div>
</main>`;
  return template.content;
};
