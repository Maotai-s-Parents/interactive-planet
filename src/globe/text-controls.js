(() => {
  'use strict';
  if (location.hash === '#music') return;
  const embedded = document.getElementById('particleTextCss');
  const css = embedded ? null : new URL('纯文字.css', document.currentScript.src).href;
  function apply(doc) {
    if (doc.querySelector('link[data-text-ui]')) return;
    const link = embedded || doc.createElement('link');
    if (embedded) link.media='all';
    else {
      Object.assign(link, {rel:'stylesheet', href:css});
      link.dataset.textUi = '';
      doc.head.append(link);
    }
    const numbers = new Map(), colors = new Map();
    function decorate(root) {
      if (root.nodeType !== 1) return;
      const selector = 'button,input[type=range],input[type=color]';
      const nodes = [...root.querySelectorAll(selector)];
      if (root.matches(selector)) nodes.unshift(root);
      for (const el of nodes) {
        if (el.tagName === 'BUTTON') {
          if (el.textContent.trim() || el.closest('#orbitGalleryHits')) continue;
          const handles = {settingsTools:'设置',viewTools:'视图',dock:'工具'};
          const label = (el.classList.contains('edge-handle') && handles[el.getAttribute('aria-controls')]) || el.getAttribute('aria-label') || el.title;
          if (!label) continue;
          const span = doc.createElement('span');
          span.className = 'text-control-label';
          span.textContent = label.split(/[（(：]/)[0];
          el.append(span);
        } else if (el.type === 'color') {
          if (el.closest('.text-color')) continue;
          const wrap = doc.createElement('span'), caption = doc.createElement('span');
          wrap.className = 'text-color';
          caption.textContent = el.value.toUpperCase();
          el.before(wrap); wrap.append(el,caption);
          colors.set(el,caption);
        } else {
          if (el.classList.contains('text-range-original')) continue;
          const row = el.parentElement;
          el.classList.add('text-range-original');
          if (row.querySelector('input[type=number]')) continue;
          const field = doc.createElement('input');
          Object.assign(field,{type:'number',className:'text-range-value',min:el.min,max:el.max,step:el.step,value:el.value});
          field.setAttribute('aria-label',el.getAttribute('aria-label') || row.textContent.trim() || el.id);
          const readout = row.querySelector('output');
          // Keep the existing value and unit visible as one editable number plus its suffix.
          const unit = doc.createElement('span');
          unit.textContent = readout?.textContent.trim().replace(/^[-+]?\d+(?:\.\d+)?\s*/,'') || '';
          readout?.classList.add('text-range-output');
          const value = doc.createElement('span');
          value.append(field,unit); row.append(value); numbers.set(el,field);
          for (const name of ['input','change']) field.addEventListener(name,() => {
            if (!Number.isFinite(field.valueAsNumber) || !field.validity.valid) return;
            el.value = field.value;
            el.dispatchEvent(new doc.defaultView.Event(name,{bubbles:true}));
          });
          field.addEventListener('blur',()=>{field.value = el.value;});
        }
      }
    }
    function sync() {
      for (const [original,field] of numbers) {
        if (!original.isConnected) {numbers.delete(original); continue;}
        if (doc.activeElement !== field) field.value = original.value;
        field.disabled = original.disabled;
      }
      for (const [original,caption] of colors) {
        if (!original.isConnected) {colors.delete(original); continue;}
        if (caption.textContent !== original.value.toUpperCase()) caption.textContent = original.value.toUpperCase();
      }
    }
    decorate(doc.body);
    const observer = new MutationObserver(records=>{
      for (const record of records) for (const node of record.addedNodes) decorate(node);
    });
    observer.observe(doc.body,{childList:true,subtree:true});
    const scheduleSync=()=>queueMicrotask(sync);
    for(const event of ['input','change','click']) doc.addEventListener(event,scheduleSync);
    return () => {
      observer.disconnect();
      for(const event of ['input','change','click']) doc.removeEventListener(event,scheduleSync);
      for(const field of numbers.values()) field.parentElement?.remove();
      for(const original of colors.keys()) original.closest('.text-color')?.replaceWith(original);
      doc.querySelectorAll('.text-control-label').forEach(el=>el.remove());
      doc.querySelectorAll('.text-range-original,.text-range-output').forEach(el=>el.classList.remove('text-range-original','text-range-output'));
      if(embedded) link.media='not all'; else link.remove();
    };
  }
  if(embedded) {
    let cleanup;
    function select(style) {
      if(style==='particles') {if(!cleanup) cleanup=apply(document);}
      else if(cleanup) {cleanup();cleanup=null;}
    }
    document.addEventListener('planet-base-style',e=>select(e.detail));
    select(document.body.dataset.baseStyle || 'particles');
    return;
  }
  document.addEventListener('moon-frame-ready',event=>apply(event.detail));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',()=>apply(document));
  else apply(document);
})();
