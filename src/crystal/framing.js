// Both the film and the live camera use this viewport, including before the iframe loads.
(() => {
  const viewport = document.getElementById('crystalViewport');
  window.crystalFraming = (panelTop = Infinity) => {
    const box = viewport.getBoundingClientRect();
    const height = Math.max(140, Math.min(box.bottom, panelTop) - box.top);
    return {
      cx: box.left + box.width / 2,
      cy: box.top + height / 2,
      baseRadius: Math.max(60, Math.min(box.width * .455, height * .485))
    };
  };
})();
