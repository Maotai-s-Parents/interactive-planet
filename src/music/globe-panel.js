{
      const musicPanel=window.createPlanetMixer();
      const role=EarthWorkspace.role;
      if(role==='music'){
        const css=document.getElementById('mix-style').content.cloneNode(true);
        document.head.querySelectorAll('style,link[rel="stylesheet"]').forEach(s=>s.remove());
        document.head.append(css);
        const layout=document.createElement('style');
        layout.textContent='header{flex-wrap:wrap}header .actions{flex-wrap:wrap;gap:6px}header output{font-size:13px}';
        document.head.append(layout);
        document.body.replaceChildren(musicPanel);
        document.querySelector('h1').textContent='配乐合成器';
      }else if(role==='front'){
        const host=document.createElement('div');host.hidden=true;
        host.append(musicPanel);document.body.append(host);
        const settings=document.createElement('details');
        settings.className='setting-group';
        settings.innerHTML='<summary>音乐</summary><label>音乐预设 <select id="viewer-music"></select></label><button type="button" id="viewer-play">播放音乐</button>';
        document.getElementById('materialSliders').append(settings);
        const toggle=document.createElement('button');toggle.id='musicToggle';toggle.className='chip';
        toggle.type='button';toggle.textContent='音乐';toggle.setAttribute('aria-label','开启音乐');
        toggle.setAttribute('aria-pressed','false');
        document.getElementById('viewTools').prepend(toggle);
      }else{
        document.getElementById('materialTitle').textContent='视觉后台';
      }
    }
