const FORMATS = ['code_39', 'code_128', 'ean_13', 'qr_code']

// The browser's own reader where it has one. Chrome and Edge on Windows do not,
// so ZXing is loaded there, only once the camera is first used.
export async function createDetector() {
  if ('BarcodeDetector' in window) {
    const supported = await window.BarcodeDetector.getSupportedFormats?.().catch(() => [])
    if (supported?.includes('code_39')) return new window.BarcodeDetector({ formats: FORMATS.filter(f => supported.includes(f)) })
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasm }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  // serve the decoder from this site; by default it would come from a CDN
  await prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasm : prefix + path) }, fireImmediately: true })
  return new BarcodeDetector({ formats: FORMATS })
}
