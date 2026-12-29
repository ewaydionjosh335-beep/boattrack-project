// Leaflet ES Module wrapper - loads local /js/lib/leaflet.js via <script> (no eval, CSP-safe)
if (!window.L) {
  await new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-boattrack-leaflet]');
    if (existing) {
      if (window.L) return resolve();
      existing.addEventListener('load', resolve, { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Leaflet')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = '/js/lib/leaflet.js';
    script.dataset.boattrackLeaflet = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Leaflet'));
    document.head.appendChild(script);
  });
}
export default window.L;
