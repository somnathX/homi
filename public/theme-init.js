// Runs in <head> before first paint: set the dark class so there's no flash. (MV3 forbids inline scripts.)
(function () {
  let t = 'auto';
  try { t = JSON.parse(localStorage.getItem('homi-theme')) || 'auto'; } catch {}
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();
