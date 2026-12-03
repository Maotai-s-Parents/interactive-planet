(() => {
  if (location.hash === '#music') return;
  const studio = window.PlanetStudio;
  const names = {flat:'纯色星球', crystal:'水晶星球', particles:'粒子星球'};
  function link(doc, text, hash, newTab = false) {
    const item = doc.createElement('a');
    item.textContent = text;
    const target = new URL(document.baseURI);
    target.hash = hash;
    item.href = target.href;
    item.target = newTab ? '_blank' : '_top';
    if (newTab) item.rel = 'noopener';
    return item;
  }
  function offerWorkspace(doc) {
    const controls = doc.getElementById('materialSliders');
    if (!controls) return;
    const entry = link(doc, '进入此风格后台', '#particles/admin');
    const update = () => {
      const style = doc === document ? document.body.dataset.baseStyle || 'particles' : 'crystal';
      entry.href = link(doc, '', '#' + style + '/admin').href;
      entry.textContent = names[style] + '后台';
    };
    update();
    if (doc === document) document.addEventListener('planet-base-style', update);
    controls.append(entry);
  }
  if (!studio) {
    offerWorkspace(document);
    document.addEventListener('moon-frame-ready', event => offerWorkspace(event.detail));
    return;
  }
  const editing = studio.mode === 'admin';
  const flat = studio.style === 'flat';
  if (flat) {
    document.querySelector('#grainSettings > summary').textContent = '纯色地图';
    const panel = document.getElementById('materialPanel');
    const toggle = document.getElementById('btnMaterial');
    const actions = document.createElement('div');
    actions.className = 'flat-map-actions';
    document.getElementById('openArchive').before(actions);
    for (const id of ['openArchive','resetMap','copyMap']) actions.append(document.getElementById(id));
    if (!editing) {
      const sliders = document.getElementById('materialSliders');
      document.getElementById('viewer-music').closest('details').classList.add('flat-front-setting');
      const entry = link(document, '进入纯色星球后台', '#flat/admin');
      entry.className = 'flat-front-setting';
      sliders.append(entry);
    }
    document.addEventListener('pointerdown', event => {
      if (!panel.hidden && !panel.contains(event.target) && !toggle.contains(event.target)) {
        document.getElementById('closeMaterial').click();
      }
    }, true);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !panel.hidden) document.getElementById('closeMaterial').click();
    });
  }
  const title = names[studio.style] + (editing ? '后台' : '前台');
  document.title = title + ' · 可交互星球';
  if (!editing && studio.style === 'crystal') return;
  const nav = document.createElement('nav');
  nav.id = 'studioNav';
  nav.setAttribute('aria-label', title);
  const label = document.createElement('strong');
  label.textContent = title;
  nav.append(label);
  const note = document.createElement('output');
  note.setAttribute('aria-live', 'polite');
  function action(text, callback) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = () => {
      try { callback(); }
      catch (error) {
        note.textContent = error.name === 'Error' ? error.message : '操作失败，请检查浏览器的本地存储权限。';
      }
    };
    return button;
  }
  const crystalAdmin=editing && studio.style==='crystal';
  if (editing) {
    nav.append(link(document, '查看前台 ↗', '#' + studio.style + '/front', true));
  } else {
    nav.append(link(document, '后台调参', '#' + studio.style + '/admin'));
  }
  const more = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = '更多';
  const menu = document.createElement('div');
  if (editing) {
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.setAttribute('aria-label', '视觉参数 JSON');
    file.onchange = async () => {
      const selected = file.files[0];
      if (!selected) return;
      more.open = false;
      try {
        if (selected.size > 256 * 1024) throw new Error('配置文件超过 256 KB。');
        let profile;
        try { profile = JSON.parse(await selected.text()); }
        catch { throw new Error('无法读取 JSON 文件。'); }
        studio.importProfile(profile);
        try { sessionStorage.setItem('xilanPlanets.studio.imported',studio.style); } catch {}
        location.reload();
      } catch (error) {
        note.textContent = '导入失败。' + error.message;
        file.value = '';
      }
    };
    menu.append(action('导出草稿 JSON', () => {
      more.open = false;
      const profile = studio.exportProfile();
      const url = URL.createObjectURL(new Blob([JSON.stringify(profile,null,2)],{type:'application/json'}));
      const download = document.createElement('a');
      download.href = url;
      download.download = studio.style + '-visual.json';
      download.click();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      note.textContent = '已导出当前视觉草稿';
    }), action('导入草稿 JSON', () => file.click()), file,
    action('撤回至上次保存', () => { studio.restore(); location.reload(); }));
    try {
      if (sessionStorage.getItem('xilanPlanets.studio.imported') === studio.style) {
        note.textContent = '已导入草稿，确认效果后可保存到前台';
        sessionStorage.removeItem('xilanPlanets.studio.imported');
      }
    } catch {}
  }
  menu.append(link(document, '三种风格总览', ''));
  more.append(summary, menu);
  nav.append(more, note);
  function mountAdmin(doc) {
    label.remove();
    doc.getElementById('materialSliders').append(nav);
    const save = doc.createElement('button');
    save.type = 'button';
    save.id = 'studioSave';
    const title = '保存到' + names[studio.style] + '前台';
    save.title = title;
    save.className = 'act';
    save.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.7" aria-hidden="true"><path d="M4 3.5h13l3 3V20H4z"/><path d="M8 4v6h8V4M8 20v-7h8v7"/></svg>';
    const caption = doc.createElement('span');
    caption.setAttribute('aria-live', 'polite');
    caption.textContent = '保存';
    save.append(caption);
    let timer;
    save.onclick = () => {
      clearTimeout(timer);
      try {
        studio.publish();
        caption.textContent = '已保存';
        save.title = title;
      } catch {
        caption.textContent = '保存失败';
        save.title = '请检查浏览器的本地存储权限后重试';
        return;
      }
      timer = setTimeout(() => { caption.textContent = '保存'; }, 2400);
    };
    doc.getElementById('dock').append(save);
  }
  if (crystalAdmin) document.addEventListener('moon-frame-ready', event => mountAdmin(event.detail));
  else if (editing) mountAdmin(document);
  else if (studio.style === 'particles') {
    label.remove();
    document.getElementById('viewer-music').closest('details').classList.add('particle-front-music');
    document.getElementById('materialSliders').append(nav);
  }
})();
