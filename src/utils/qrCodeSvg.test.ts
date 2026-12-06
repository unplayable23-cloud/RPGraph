import { describe, expect, it } from 'vitest';
import { generateQrMatrix } from './qrCodeSvg';

describe('generateQrMatrix', () => {
  it('generates a valid square QR matrix with 7x7 finder patterns in the three corners', () => {
    const matrix = generateQrMatrix('http://192.168.1.10:3040/?token=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');
    expect(matrix.length).toBeGreaterThanOrEqual(21);
    expect(matrix[0].length).toBe(matrix.length);

    const size = matrix.length;
    // Top-left finder outer corner & center must be dark (true)
    expect(matrix[0][0]).toBe(true);
    expect(matrix[0][6]).toBe(true);
    expect(matrix[6][0]).toBe(true);
    expect(matrix[3][3]).toBe(true);
    // Top-left finder inner ring (1,1) must be light (false)
    expect(matrix[1][1]).toBe(false);

    // Top-right finder
    expect(matrix[0][size - 1]).toBe(true);
    expect(matrix[3][size - 4]).toBe(true);
    expect(matrix[1][size - 2]).toBe(false);

    // Bottom-left finder
    expect(matrix[size - 1][0]).toBe(true);
    expect(matrix[size - 4][3]).toBe(true);
    expect(matrix[size - 2][1]).toBe(false);
  });

  it('scales version automatically for short vs long URLs', () => {
    const shortMatrix = generateQrMatrix('http://localhost:3040');
    const longMatrix = generateQrMatrix('http://100.101.102.103:3040/?token=abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789');
    expect(shortMatrix.length).toBe(25); // Version 2 (25x25)
    expect(longMatrix.length).toBe(37); // Version 5 (37x37)
  });
});
