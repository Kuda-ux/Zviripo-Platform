import { colors } from '@comodities/ui';
import { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { qrMatrix, type QrMatrix } from '../lib/qr';

const QUIET_ZONE = 4;

interface CanvasLike {
  width: number;
  height: number;
  getContext: (kind: '2d') => {
    fillStyle: string;
    fillRect: (x: number, y: number, w: number, h: number) => void;
  } | null;
  toDataURL: (type: string) => string;
}

function canvasDataUrl(matrix: QrMatrix, pixelSize: number): string | null {
  const doc = (globalThis as { document?: { createElement: (tag: string) => CanvasLike } })
    .document;
  if (Platform.OS !== 'web' || !doc) return null;
  const total = matrix.size + QUIET_ZONE * 2;
  const scale = Math.max(1, Math.floor(pixelSize / total));
  const canvas = doc.createElement('canvas');
  canvas.width = total * scale;
  canvas.height = total * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000000';
  for (let row = 0; row < matrix.size; row += 1) {
    for (let col = 0; col < matrix.size; col += 1) {
      if (matrix.data[row * matrix.size + col]) {
        ctx.fillRect((col + QUIET_ZONE) * scale, (row + QUIET_ZONE) * scale, scale, scale);
      }
    }
  }
  return canvas.toDataURL('image/png');
}

/**
 * Cross-platform QR renderer.
 * - Web: draws the module matrix to a canvas and shows a PNG (crisp, cheap).
 * - Native: renders dark modules as Views inside a quiet-zone frame.
 */
export function QrCode({ value, size = 168 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [matrix, setMatrix] = useState<QrMatrix | null>(null);

  useEffect(() => {
    const m = qrMatrix(value);
    if (Platform.OS === 'web') setDataUrl(canvasDataUrl(m, size));
    else setMatrix(m);
  }, [value, size]);

  if (Platform.OS === 'web') {
    if (!dataUrl) return <View style={{ width: size, height: size, backgroundColor: '#fff' }} />;
    return (
      <Image
        accessibilityLabel="QR code"
        source={{ uri: dataUrl }}
        style={{ width: size, height: size }}
      />
    );
  }

  if (!matrix) return <View style={{ width: size, height: size }} />;

  const cell = Math.max(2, Math.floor(size / (matrix.size + QUIET_ZONE * 2)));
  const modules: React.ReactNode[] = [];
  for (let row = 0; row < matrix.size; row += 1) {
    for (let col = 0; col < matrix.size; col += 1) {
      if (matrix.data[row * matrix.size + col]) {
        modules.push(
          <View
            key={`${row}-${col}`}
            style={{
              position: 'absolute',
              left: (col + QUIET_ZONE) * cell,
              top: (row + QUIET_ZONE) * cell,
              width: cell,
              height: cell,
              backgroundColor: colors.ink,
            }}
          />,
        );
      }
    }
  }

  const box = (matrix.size + QUIET_ZONE * 2) * cell;
  return <View style={[styles.matrix, { width: box, height: box }]}>{modules}</View>;
}

const styles = StyleSheet.create({
  matrix: { backgroundColor: '#ffffff' },
});
