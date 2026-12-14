/**
 * Pure-JS Red Book CD+G (Compact Disc + Graphics) Decoder & Canvas Renderer
 * 300x216 indexed 16-color framebuffer, 24-byte subcode packets at 300 packets/sec.
 * Zero external dependencies — works in browsers and Node.js unit tests.
 */
(function (global) {
  'use strict';

  const CDG_WIDTH = 300;
  const CDG_HEIGHT = 216;
  const PACKET_SIZE = 24;
  const PACKETS_PER_SEC = 300;
  const CDG_MASK = 0x3f;
  const CDG_COMMAND = 0x09;

  class CdgPlayer {
    constructor(canvas = null) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.imageData = this.ctx ? this.ctx.createImageData(CDG_WIDTH, CDG_HEIGHT) : null;
      this.bytes = null;
      this.totalPackets = 0;
      this.packetIndex = 0;

      // Indexed 300x216 pixel buffer + 16-entry RGBA color table
      this.pixels = new Uint8Array(CDG_WIDTH * CDG_HEIGHT);
      this.palette = Array.from({ length: 16 }, () => [12, 14, 20, 255]);
      this.transparentColor = -1;
      this.hOffset = 0;
      this.vOffset = 0;
      this.dirty = false;
    }

    load(arrayBuffer) {
      this.bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
      this.totalPackets = Math.floor(this.bytes.length / PACKET_SIZE);
      this.reset();
    }

    reset() {
      this.packetIndex = 0;
      this.pixels.fill(0);
      this.palette = Array.from({ length: 16 }, () => [12, 14, 20, 255]);
      this.transparentColor = -1;
      this.hOffset = 0;
      this.vOffset = 0;
      this.dirty = true;
    }

    /**
     * Advances (or rewinds & replays) the CD+G framebuffer to `timeSec`.
     */
    renderToTime(timeSec) {
      if (!this.bytes || this.totalPackets === 0) return false;
      const targetPacket = Math.max(0, Math.min(this.totalPackets, Math.floor(timeSec * PACKETS_PER_SEC)));

      if (targetPacket < this.packetIndex) {
        this.reset();
      }
      while (this.packetIndex < targetPacket) {
        this._processPacket(this.packetIndex * PACKET_SIZE);
        this.packetIndex++;
      }

      if (this.dirty) {
        this._flushCanvas();
        this.dirty = false;
        return true;
      }
      return false;
    }

    _processPacket(off) {
      const cmd = this.bytes[off] & CDG_MASK;
      if (cmd !== CDG_COMMAND) return;
      const instr = this.bytes[off + 1] & CDG_MASK;
      const d = off + 4; // 16 data bytes start at offset +4

      switch (instr) {
        case 1: { // MEMORY_PRESET
          const color = this.bytes[d] & 0x0f;
          const repeat = this.bytes[d + 1] & 0x0f;
          if (repeat === 0) {
            this.pixels.fill(color);
            this.dirty = true;
          }
          break;
        }
        case 2: { // BORDER_PRESET
          const color = this.bytes[d] & 0x0f;
          for (let y = 0; y < CDG_HEIGHT; y++) {
            for (let x = 0; x < CDG_WIDTH; x++) {
              if (x < 6 || x >= CDG_WIDTH - 6 || y < 12 || y >= CDG_HEIGHT - 12) {
                this.pixels[y * CDG_WIDTH + x] = color;
              }
            }
          }
          this.dirty = true;
          break;
        }
        case 6:  // TILE_BLOCK (Normal)
        case 38: { // TILE_BLOCK_XOR
          const xor = instr === 38;
          const color0 = this.bytes[d] & 0x0f;
          const color1 = this.bytes[d + 1] & 0x0f;
          const row = this.bytes[d + 2] & 0x1f;
          const col = this.bytes[d + 3] & 0x3f;
          const startY = row * 12;
          const startX = col * 6;
          if (startY + 12 > CDG_HEIGHT || startX + 6 > CDG_WIDTH) break;

          for (let r = 0; r < 12; r++) {
            const byte = this.bytes[d + 4 + r] & 0x3f;
            const py = startY + r;
            for (let c = 0; c < 6; c++) {
              const bit = (byte >> (5 - c)) & 1;
              const pixColor = bit ? color1 : color0;
              const idx = py * CDG_WIDTH + (startX + c);
              this.pixels[idx] = xor ? (this.pixels[idx] ^ pixColor) : pixColor;
            }
          }
          this.dirty = true;
          break;
        }
        case 20: // SCROLL_PRESET
        case 24: { // SCROLL_COPY
          const copy = instr === 24;
          const color = this.bytes[d] & 0x0f;
          const hScroll = this.bytes[d + 1] & 0x3f;
          const vScroll = this.bytes[d + 2] & 0x3f;
          const hCmd = (hScroll >> 4) & 0x03;
          const vCmd = (vScroll >> 4) & 0x03;
          this.hOffset = Math.min(5, hScroll & 0x07);
          this.vOffset = Math.min(11, vScroll & 0x0f);

          const dx = hCmd === 1 ? -6 : hCmd === 2 ? 6 : 0;
          const dy = vCmd === 1 ? -12 : vCmd === 2 ? 12 : 0;
          if (dx !== 0 || dy !== 0) {
            const next = new Uint8Array(CDG_WIDTH * CDG_HEIGHT);
            next.fill(color);
            for (let y = 0; y < CDG_HEIGHT; y++) {
              for (let x = 0; x < CDG_WIDTH; x++) {
                let sx = x - dx;
                let sy = y - dy;
                if (copy) {
                  sx = (sx + CDG_WIDTH) % CDG_WIDTH;
                  sy = (sy + CDG_HEIGHT) % CDG_HEIGHT;
                }
                if (sx >= 0 && sx < CDG_WIDTH && sy >= 0 && sy < CDG_HEIGHT) {
                  next[y * CDG_WIDTH + x] = this.pixels[sy * CDG_WIDTH + sx];
                }
              }
            }
            this.pixels = next;
            this.dirty = true;
          }
          break;
        }
        case 28: { // DEFINE_TRANSPARENT_COLOR
          this.transparentColor = this.bytes[d] & 0x0f;
          this.dirty = true;
          break;
        }
        case 30: // LOAD_COLOR_TABLE_LOW (0..7)
        case 31: { // LOAD_COLOR_TABLE_HIGH (8..15)
          const base = instr === 30 ? 0 : 8;
          for (let i = 0; i < 8; i++) {
            const hi = this.bytes[d + i * 2] & 0x3f;
            const lo = this.bytes[d + i * 2 + 1] & 0x3f;
            const r4 = (hi >> 2) & 0x0f;
            const g4 = ((hi & 0x03) << 2) | ((lo >> 4) & 0x03);
            const b4 = lo & 0x0f;
            this.palette[base + i] = [r4 * 17, g4 * 17, b4 * 17, 255];
          }
          this.dirty = true;
          break;
        }
        default:
          break;
      }
    }

    _flushCanvas() {
      if (!this.ctx || !this.imageData) return;
      const out = this.imageData.data;
      for (let i = 0; i < this.pixels.length; i++) {
        const ci = this.pixels[i] & 0x0f;
        const rgba = this.palette[ci];
        const o = i * 4;
        out[o] = rgba[0];
        out[o + 1] = rgba[1];
        out[o + 2] = rgba[2];
        out[o + 3] = ci === this.transparentColor ? 0 : 255;
      }
      this.ctx.putImageData(this.imageData, 0, 0);
    }
  }

  global.CdgPlayer = CdgPlayer;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { CdgPlayer, CDG_WIDTH, CDG_HEIGHT, PACKET_SIZE };
  }
})(typeof window !== 'undefined' ? window : globalThis);
