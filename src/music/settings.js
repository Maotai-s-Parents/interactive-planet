// The crystal iframe and both canvas styles share the top document's music mix.
(() => {
  const mainView = window.parent === window || !!window.parent.planetOverview;
  const host = mainView ? window : window.parent;
  const key = 'xilanPlanets.grains.published.v1.music';
  const preferenceKey = mainView
    ? 'xilanPlanets.grains.viewer.music' : 'xilanPlanets.shards.viewer.music';
  const format = 'local-planets/music-mix';
  function read() {
    try { return JSON.parse(host.localStorage.getItem(key)); }
    catch { return null; }
  }
  function editorButtons(snapshot, apply, validate) {
    const header = document.querySelector('header');
    const group = document.createElement('div');
    group.className = 'actions';
    const status = document.createElement('output');
    status.setAttribute('aria-live', 'polite');
    function addButton(label, id, action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = id;
      button.textContent = label;
      button.onclick = action;
      group.append(button);
    }
    addButton('应用到三种星球', 'publish-music', () => {
      try {
        host.localStorage.setItem(key, JSON.stringify(snapshot()));
        status.textContent = '三种星球的默认配乐已更新';
      } catch { status.textContent = '本地存储不可用，可导出 JSON 保存'; }
    });
    addButton('导出 JSON', 'export-music', () => {
      const json = JSON.stringify({format, version: 1, mix: snapshot()}, null, 2);
      const url = URL.createObjectURL(new Blob([json], {type: 'application/json'}));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = '星球配乐.json';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    const file = document.createElement('input');
    file.type = 'file';
    file.id = 'music-file';
    file.accept = '.json,application/json';
    file.hidden = true;
    file.onchange = async () => {
      const selected = file.files[0];
      if (!selected) return;
      try {
        const doc = JSON.parse(await selected.text());
        if (doc?.format !== format || doc.version !== 1 || !validate(doc.mix)) {
          throw new Error();
        }
        apply(doc.mix);
        status.textContent = '已导入，可试听后应用到三种星球';
      } catch { status.textContent = '导入失败，请选择本合成器导出的有效 JSON'; }
      file.value = '';
    };
    addButton('导入 JSON', 'import-music', () => file.click());
    group.append(file, status);
    header.append(group);
  }
  window.planetMusicSettings = {
    read, editorButtons,
    preference() {
      try { return host.localStorage.getItem(preferenceKey) || ''; } catch { return ''; }
    },
    choose(value) {
      try { host.localStorage.setItem(preferenceKey, value); } catch {}
    },
    watch(receive) {
      function update(event) {
        if (event.key === key || event.key === null) receive(read());
      }
      host.addEventListener('storage', update);
      window.addEventListener('pagehide', () => host.removeEventListener('storage', update), {once:true});
    }
  };
})();
