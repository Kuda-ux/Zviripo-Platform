import { create } from 'qrcode/lib/core/qrcode';

export interface QrMatrix {
  size: number;
  data: Uint8Array;
}

/**
 * Generates a QR code matrix using the pure-JS core of `qrcode` — no canvas,
 * DOM or Node dependencies, so it bundles identically on native and web.
 */
export function qrMatrix(value: string): QrMatrix {
  const symbol = create(value, { errorCorrectionLevel: 'M' });
  return { size: symbol.modules.size, data: symbol.modules.data };
}
