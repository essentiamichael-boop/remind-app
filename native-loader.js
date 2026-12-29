if (window.Capacitor?.isNativePlatform?.()) {
  import('./native.js').catch(error => console.error('Could not load native notification support', error));
}
