/** Đổi 1 ảnh sang JPEG đúng tỷ lệ Instagram nhận: dọc nhất 4:5, ngang nhất 1.91:1, rộng 1080px. */
import sharp from "sharp";

const W = 1080;

export async function toIgJpeg(input: Buffer): Promise<Buffer> {
  const img = sharp(input).rotate();
  const meta = await img.metadata();
  const w0 = meta.autoOrient?.width ?? meta.width ?? W, h0 = meta.autoOrient?.height ?? meta.height ?? W;
  const r = h0 / w0;
  // quá dọc (vd. ảnh điện thoại 3:4) → cắt giữa về 4:5; quá ngang → cắt về 1.91:1; còn lại giữ nguyên tỷ lệ
  const resized = r > 1.25 ? img.resize(W, Math.round(W * 1.25), { fit: "cover", position: "centre" })
    : r < 1 / 1.91 ? img.resize(W, Math.round(W / 1.91), { fit: "cover", position: "centre" })
    : img.resize({ width: W });
  return resized.flatten({ background: "#ffffff" }).jpeg({ quality: 90, mozjpeg: true }).toBuffer();
}
