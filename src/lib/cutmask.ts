/**
 * Làm sạch mặt nạ tách nền (dùng chung cho máy chủ và /admin).
 * Tường nhám hay để lại vài đốm mờ quanh giày: vừa bẩn ảnh, vừa làm khung cắt rộng ra nên giày bị nhỏ và lơ lửng trên kệ.
 * - Chỉ giữ mảng lớn nhất (chiếc giày) và viền mềm sát quanh nó, xóa mọi đốm rời.
 * - Lấp các lỗ thủng nhỏ và mảng mờ nằm lọt trong thân giày.
 * Sửa thẳng vào `a` (độ đục 0..255, w×h). Trả về false nếu không thấy giày.
 */
const SOLID = 128; // từ mức này coi là giày
const EDGE = 4; // giữ viền mềm quanh giày, tính bằng điểm ảnh của mặt nạ
const HOLE_MAX = 0.06; // lỗ nhỏ hơn 6% diện tích giày thì lấp (mũi giày trắng trên nền sáng hay bị thủng)

export function cleanMask(a: Uint8Array | Uint8ClampedArray, w: number, h: number): boolean {
  const n = w * h;
  const label = new Int32Array(n);
  const queue = new Int32Array(n);
  let next = 0;

  /** Loang từ điểm `start` qua các điểm cùng loại (giày / không giày). Trả về số điểm, danh sách nằm ở đầu `queue`. */
  const flood = (start: number, solid: boolean, id: number) => {
    let head = 0, tail = 0;
    const visit = (j: number) => { if (!label[j] && a[j] >= SOLID === solid) { label[j] = id; queue[tail++] = j; } };
    visit(start);
    while (head < tail) {
      const i = queue[head++], x = i % w;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < n - w) visit(i + w);
    }
    return tail;
  };

  // 1) mảng lớn nhất = giày
  let shoe = 0, area = 0;
  for (let i = 0; i < n; i++) {
    if (label[i] || a[i] < SOLID) continue;
    const size = flood(i, true, ++next);
    if (size > area) { area = size; shoe = next; }
  }
  if (!shoe) return false;
  for (let i = 0; i < n; i++) if (label[i] && label[i] !== shoe) { label[i] = 0; a[i] = 0; }

  // 2) lỗ thủng nhỏ không thông ra mép ảnh → lấp
  for (let i = 0; i < n; i++) {
    if (label[i]) continue;
    const size = flood(i, false, ++next);
    if (size > area * HOLE_MAX) continue;
    let inside = true;
    for (let k = 0; k < size && inside; k++) {
      const x = queue[k] % w;
      inside = x > 0 && x < w - 1 && queue[k] >= w && queue[k] < n - w;
    }
    if (inside) for (let k = 0; k < size; k++) { a[queue[k]] = 255; label[queue[k]] = shoe; }
  }

  // 3) xóa mọi thứ cách giày quá EDGE điểm; phần nằm sâu trong giày thì đục hẳn (khỏi lộ nền ở gót, mũi giày)
  const nearShoe = grow((i) => label[i] === shoe, w, h, EDGE);
  const nearOutside = grow((i) => label[i] !== shoe, w, h, EDGE);
  for (let i = 0; i < n; i++) {
    if (!nearShoe[i]) a[i] = 0;
    else if (!nearOutside[i]) a[i] = 255;
  }
  return true;
}

/** Nở một vùng ra `r` điểm mỗi phía (theo hàng rồi theo cột). */
function grow(inside: (i: number) => boolean, w: number, h: number, r: number): Uint8Array {
  const row = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (!inside(i)) continue;
    const x = i % w;
    row.fill(1, i - Math.min(r, x), i + Math.min(r, w - 1 - x) + 1);
  }
  for (let i = 0; i < w * h; i++) {
    if (!row[i]) continue;
    const y = (i / w) | 0;
    for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) out[k * w + (i % w)] = 1;
  }
  return out;
}
