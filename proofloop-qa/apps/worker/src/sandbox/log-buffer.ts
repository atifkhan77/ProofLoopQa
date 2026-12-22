import type { SecretMasker } from '../secrets';

/**
 * Keeps the first ~1/8 of `max` characters (runner setup: clone, image, install) and the last
 * ~7/8 (where the failures and summary are), dropping the middle.
 */
export class LogBuffer {
  private head = '';
  private chunks: string[] = [];
  private size = 0;
  private dropped = false;
  private readonly headMax: number;
  private readonly tailMax: number;

  constructor(max: number) {
    this.headMax = Math.floor(max / 8);
    this.tailMax = max - this.headMax;
  }

  write(text: string): void {
    if (this.head.length < this.headMax) {
      const room = this.headMax - this.head.length;
      this.head += text.slice(0, room);
      text = text.slice(room);
    }
    if (!text) return;
    if (text.length > this.tailMax * 2) {
      text = text.slice(-this.tailMax);
      this.dropped = true;
    }
    this.chunks.push(text);
    this.size += text.length;
    while (this.size > this.tailMax * 2 && this.chunks.length > 1) {
      this.size -= this.chunks.shift()!.length;
      this.dropped = true;
    }
  }

  line(text: string): void {
    this.write(`${text}\n`);
  }

  /** The log for storage: secrets masked, including parts of a secret left at the truncation. */
  render(masker: SecretMasker): string {
    const tail = this.chunks.join('');
    if (tail.length <= this.tailMax && !this.dropped) return masker.mask(this.head + tail);
    return `${masker.maskCutEnd(this.head)}\n[... output truncated ...]\n${masker.maskCutStart(tail.slice(-this.tailMax))}`;
  }
}
