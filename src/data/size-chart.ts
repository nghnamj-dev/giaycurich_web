/** Bảng size Onitsuka Tiger (chủ shop gửi 17/12/2026; thêm EU 40 = 25.25 cm và EU 44.5 = 28.5 cm ngày 19/12, chưa có US). [cm Nhật, US nam/unisex, US nữ, EU] */
export const sizeChart: [number, string, string, number][] = [
  [22.5, "4", "5 / 5.5", 36], [23, "4.5", "6", 37], [23.5, "5", "6.5", 37.5], [24, "5.5", "7", 38],
  [24.5, "6", "7.5", 39], [25, "6.5", "8", 39.5], [25.25, "", "", 40], [25.5, "7.5", "8.5 / 9", 40.5], [26, "8", "9.5", 41.5],
  [26.5, "8.5", "10", 42], [27, "9", "10.5", 42.5], [27.5, "9.5", "11", 43.5], [28, "10", "11.5", 44], [28.5, "", "", 44.5],
  [28.5, "11", "12 / 12.5", 45], [29, "11.5", "13", 46], [30, "12.5", "", 47], [31, "14", "", 48],
];
/** Đổi chiều dài cm sang size EU theo bảng (null nếu không có trong bảng). */
export const euFromCm = (cm: number) => sizeChart.find((r) => r[0] === cm && r[1])?.[3] ?? sizeChart.find((r) => r[0] === cm)?.[3] ?? null;
