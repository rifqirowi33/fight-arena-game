class Sprite {
  constructor(image, cellSize, offset, frames = null) {
    this.image = image;
    this.cellSize = cellSize;
    this.offset = offset;
    this.frames = Array.isArray(frames) ? frames : null;
  }

  draw(context, x, y) {
    this.drawIndex(context, 0, x, y);
  }

  getFrameData(index) {
    const rawIndex = Number.isFinite(index) ? index : 0;

    if (!this.frames || this.frames.length === 0) {
      return {
        sx: this.cellSize.x * rawIndex,
        sy: 0,
        sw: this.cellSize.x,
        sh: this.cellSize.y,
        ox: this.offset.x,
        oy: this.offset.y,
      };
    }

    const safeIndex = Math.max(0, Math.min(rawIndex, this.frames.length - 1));
    const frame = this.frames[safeIndex] || {};

    return {
      sx: typeof frame.sx === "number" ? frame.sx : this.cellSize.x * safeIndex,
      sy: typeof frame.sy === "number" ? frame.sy : 0,
      sw: typeof frame.sw === "number" ? frame.sw : this.cellSize.x,
      sh: typeof frame.sh === "number" ? frame.sh : this.cellSize.y,
      ox: typeof frame.ox === "number" ? frame.ox : this.offset.x,
      oy: typeof frame.oy === "number" ? frame.oy : this.offset.y,
    };
  }

  drawIndex(context, index, x, y) {
    if (!this.image || !this.image.complete || this.image.naturalWidth === 0) {
      return;
    }

    const { sx, sy, sw, sh, ox, oy } = this.getFrameData(index);

    context.drawImage(
      this.image,
      sx,
      sy,
      sw,
      sh,
      x + ox,
      y + oy,
      sw,
      sh,
    );
  }
}

module.exports = Sprite;