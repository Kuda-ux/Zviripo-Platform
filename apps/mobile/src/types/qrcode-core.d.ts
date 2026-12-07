declare module 'qrcode/lib/core/qrcode' {
  export interface QrBitMatrix {
    size: number;
    data: Uint8Array;
  }
  export interface QrCodeSymbol {
    modules: QrBitMatrix;
  }
  export function create(
    data: string,
    options?: {
      errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' | 'low' | 'medium' | 'quartile' | 'high';
    },
  ): QrCodeSymbol;
}
