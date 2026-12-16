/**
 * Trang nội dung. Giai đoạn 2 sẽ sửa được trong admin (cả tiếng Việt và tiếng Anh).
 * Phần có "[Chờ chủ shop cập nhật]" là chỗ trống, KHÔNG phải nội dung thật.
 */
export type PageKind = "text" | "gallery" | "contact" | "size";
export interface ContentPage {
  slug: string;
  kind: PageKind;
  title: { vi: string; en: string };
  intro: { vi: string; en: string };
  body: { vi: string[]; en: string[] };
}

export const pages: ContentPage[] = [
  { slug: "gioi-thieu", kind: "text",
    title: { vi: "Câu chuyện Giày Cũ Rích", en: "Our story" },
    intro: { vi: "Thành lập từ năm 2021 tại Thủ Đức. Từng đôi giày được lựa chọn tận tay.", en: "Founded in 2021 in Thu Duc. Every pair is hand-picked." },
    body: { vi: ["[Chờ chủ shop cập nhật câu chuyện cửa hàng]"], en: ["[Story coming soon]"] } },
  { slug: "chinh-hang", kind: "text",
    title: { vi: "Cam kết chính hãng 100%", en: "100% authentic guarantee" },
    intro: { vi: "Giày Cũ Rích chỉ bán giày chính hãng.", en: "Giày Cũ Rích only sells authentic shoes." },
    body: { vi: ["[Chờ chủ shop cập nhật nội dung cam kết và cách kiểm tra]"], en: ["[Details coming soon]"] } },
  { slug: "doi-tra", kind: "text",
    title: { vi: "Chính sách mua hàng / đổi trả", en: "Ordering & return policy" },
    intro: { vi: "", en: "" },
    body: { vi: ["[Chờ chủ shop tải lên chính sách mua hàng và đổi trả]"], en: ["[Ordering & return policy coming soon]"] } },
  { slug: "chon-size", kind: "size",
    title: { vi: "Hướng dẫn chọn size", en: "Size guide" },
    intro: { vi: "Giày 2hand mỗi hãng một form. Đo chân theo cm là cách chính xác nhất.", en: "Every brand fits differently. Measuring your foot in cm is the most reliable way." },
    body: {
      vi: ["Đặt tờ giấy sát tường, đứng lên với gót chạm tường, đánh dấu đầu ngón chân dài nhất rồi đo khoảng cách.", "Chọn giày có chiều dài lớn hơn chân khoảng 0.5 – 1 cm.", "Onitsuka Tiger form ôm chân, nên tăng 0.5 size so với size chân thật.", "Bảng dưới là bảng size Onitsuka Tiger. Size EU của giày trên web được ghi theo bảng này, tra theo chiều dài cm."],
      en: ["Put a sheet of paper against a wall, stand with your heel on the wall, mark your longest toe and measure.", "Pick a shoe about 0.5 – 1 cm longer than your foot.", "Onitsuka Tiger runs narrow, so go up 0.5 size from your usual size.", "The table below is the Onitsuka Tiger size chart. EU sizes on this site follow it, matched by length in cm."] } },
  { slug: "review", kind: "gallery",
    title: { vi: "Review từ khách", en: "Customer reviews" },
    intro: { vi: "Ảnh và cảm nhận thật từ khách của shop.", en: "Real photos and feedback from our customers." },
    body: { vi: [], en: [] } },
  { slug: "outfit", kind: "gallery",
    title: { vi: "Outfit inspo", en: "Outfit inspo" },
    intro: { vi: "Gợi ý phối đồ cùng những đôi giày của shop.", en: "Styling ideas with our shoes." },
    body: { vi: [], en: [] } },
  { slug: "lien-he", kind: "contact",
    title: { vi: "Liên hệ", en: "Contact" },
    intro: { vi: "Ghé shop thử giày hoặc nhắn tin cho shop bất cứ lúc nào.", en: "Drop by to try shoes on, or message us anytime." },
    body: { vi: [], en: [] } },
];

export const getPage = (slug: string) => pages.find((p) => p.slug === slug) ?? null;
