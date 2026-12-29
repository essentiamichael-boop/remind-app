const isCapacitorHost = location.hostname === 'localhost' || location.protocol === 'capacitor:';
if (isCapacitorHost) {
  import('./native.js').catch(error => console.error('Could not load native notification support', error));
}
