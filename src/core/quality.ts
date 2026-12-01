export type QualityLabel = '4K' | 'FHD' | 'HD' | 'SD';

/**
 * The picture's quality from its size (spec .ai/specs/quality-and-tracks.md). Width or height counts, so a
 * cropped film (1920×800) is still FHD and a 4:3 or portrait one is judged by its height. Null while unknown.
 */
export function qualityLabel(width: number, height: number): QualityLabel | null {
  const w = Number.isFinite(width) ? width : 0;
  const h = Number.isFinite(height) ? height : 0;
  if (w <= 0 && h <= 0) return null;
  if (w >= 3200 || h >= 1800) return '4K';
  if (w >= 1600 || h >= 900) return 'FHD';
  if (w >= 1100 || h >= 650) return 'HD';
  return 'SD';
}
