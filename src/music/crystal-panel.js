{const musicPanel=window.createPlanetMixer();
        const host=document.createElement('div');host.hidden=true;
        host.append(musicPanel);document.body.append(host);
        const looks=document.createElement('details');looks.id='viewerSettings';looks.className='setting-group';looks.open=true;
        looks.innerHTML='<summary>音乐与背景</summary><label class="light-choice">音乐预设<select id="viewer-music"></select></label><button id="viewer-play" type="button">播放音乐</button><label class="light-choice">星空背景<select id="viewer-sky"></select></label>';
        document.getElementById('materialSliders').prepend(looks);
        if (window.PlanetStudio) {
          looks.querySelector('summary').textContent='音乐';
          looks.querySelector('#viewer-sky').closest('label').remove();
        }
        const toggle=document.createElement('button');toggle.id='musicToggle';toggle.className='chip';
        toggle.type='button';toggle.textContent='音乐';toggle.setAttribute('aria-label','开启音乐');
        toggle.setAttribute('aria-pressed','false');
        document.getElementById('viewTools').prepend(toggle);
    }
