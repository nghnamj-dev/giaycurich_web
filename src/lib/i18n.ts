export const locales = ["vi", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "vi";
export const hasLocale = (l: string): l is Locale => (locales as readonly string[]).includes(l);

const vi = {
  meta: { title: "Giày Cũ Rích · Giày 2hand chính hãng, mỗi đôi chỉ một", desc: "Giày 2hand chính hãng tuyển chọn tại Thủ Đức, TP.HCM. Mỗi đôi chỉ có một, hàng mới lên mỗi tuần. Ship 25k toàn quốc." },
  nav: { shop: "Giày 2hand", japan: "Order Nhật", size: "Chọn size", about: "Câu chuyện", contact: "Liên hệ", menu: "Menu", more: "Thêm" },
  ticker: ["Mỗi đôi chỉ có một", "100% chính hãng", "Hàng mới mỗi tuần", "Ship đồng giá 25k toàn quốc", "Cọc 100k giữ giày đến 15 ngày"],
  hero: {
    eyebrow: "Giày 2hand chính hãng · Sài Gòn",
    title1: "Giày cũ.", title2: "Chất rích.", title3: "Mỗi đôi chỉ một.", title3u: "chỉ một",
    lead: "Từng đôi được chọn tận tay, kiểm tra kỹ và chụp ảnh thật. Thấy ưng thì chốt liền, vì hết là hết.",
    ctaSize: "Tìm theo size của bạn", ctaNew: "Xem hàng mới",
    stats: { available: "đôi đang có", newWeek: "đôi mới tuần này", sizes: "size từ" },
    sticker1: "chỉ 1", sticker2: "đôi mỗi mẫu",
  },
  newArrivals: { eyebrow: "Vừa lên kệ", title: "Hàng mới về", seeAll: "Xem tất cả" },
  shop: {
    eyebrow: "Tất cả giày 2hand", title: "Kho giày",
    bySize: "Size EU", byCm: "Chiều dài cm",
    filters: "Bộ lọc", gender: "Nam / Nữ", all: "Tất cả", men: "Nam", women: "Nữ",
    brand: "Hãng", price: "Giá", sort: "Sắp xếp",
    sortSize: "Size nhỏ → lớn", sortSizeDesc: "Size lớn → nhỏ", sortNew: "Mới lên kệ", sortPriceAsc: "Giá thấp → cao", sortPriceDesc: "Giá cao → thấp",
    hideSold: "Ẩn đôi đã bán", clear: "Xóa lọc", apply: "Xem {n} đôi",
    count: "{n} đôi · {a} còn hàng", empty: "Chưa có đôi nào khớp. Thử bỏ bớt lọc hoặc ghé lại tuần sau nhé!",
    priceRanges: ["Dưới 700k", "700k – 1 triệu", "1 – 1,5 triệu", "Trên 1,5 triệu"],
    tipCm: "Đo chiều dài bàn chân rồi chọn số cm lớn hơn khoảng 0.5 – 1 cm.",
  },
  finder: { title: "Không chắc size?", lead: "Mỗi hãng một form. Đo chiều dài bàn chân (cm) rồi nhập vào đây, web sẽ lọc ra những đôi có chiều dài vừa với bạn.", label: "Chiều dài bàn chân", go: "Lọc giày vừa", tip: "Mẹo: đứng lên tờ giấy, gót sát tường, đánh dấu ngón dài nhất rồi đo. Web chọn giày dài hơn chân 0.5 – 1.5 cm.", bad: "Nhập chiều dài từ 20 đến 32 cm nhé" },
  how: { eyebrow: "Đơn giản 3 bước", title: "Mua thế nào?", steps: [["Chọn đôi ưng ý", "Xem ảnh thật, size, chiều dài cm và độ mới của từng đôi."], ["Đặt hàng, chuyển khoản", "Cọc 100k hoặc thanh toán toàn bộ bằng mã QR. Muốn giữ giày thì giữ được tối đa 15 ngày."], ["Nhận giày", "Ship đồng giá 25k toàn quốc, hoặc ghé shop lấy và thử trực tiếp."]] },
  status: { available: "Còn hàng", locked: "Đang có người đặt", held: "Đang được giữ", sold: "Sold out" },
  badge: { new: "Mới", one: "Chỉ 1 đôi" },
  product: {
    size: "Size EU", length: "Chiều dài", condition: "Độ mới", code: "Mã giày", gender: "Dành cho",
    addCart: "Thêm vào giỏ", hold: "Giữ giày", soon: "Đặt hàng online sẽ mở ở giai đoạn 3. Tạm thời bạn nhắn shop nhé!",
    ask: "Nhắn shop về đôi này", sizeGuide: "Hướng dẫn chọn size", similar: "Cùng size, có thể bạn thích",
    lockedNote: "Đang có khách thanh toán đôi này. Nếu họ không chuyển khoản trong 5 phút, giày sẽ mở bán lại.",
    heldNote: "Đôi này đang được khách cọc giữ. Nhắn shop để được báo nếu giày mở bán lại.",
    soldNote: "Đôi này đã tìm được chủ mới. Xem những đôi cùng size bên dưới nhé.",
    tapZoom: "Chạm để phóng to", copy: "Sao chép", copied: "Đã sao chép",
    authentic: "Cam kết chính hãng 100%", ship: "Ship đồng giá 25k · Nhận tại shop miễn phí",
    back: "← Quay lại kho giày", notFound: "Không tìm thấy đôi giày này (có thể đã bán lâu rồi).",
  },
  gender: { nam: "Nam", nu: "Nữ", unisex: "Unisex" },
  japan: {
    eyebrow: "Giày mới chính hãng", title: "Order từ Nhật",
    lead: "Shop nhận order giày mới từ các store tại Nhật. Vì cần nhờ người bên Nhật kiểm tra size còn hay không, bạn nhắn shop để được tư vấn và báo giá nhé.",
    refPrice: "Giá tham khảo", contactPrice: "Liên hệ báo giá", sizes: "Size", ask: "Nhắn shop để order",
    steps: ["Chọn mẫu và nhắn shop size bạn cần", "Shop kiểm tra size tại store Nhật và báo giá", "Chốt đơn, chờ hàng về và nhận giày"],
  },
  contactFab: { title: "Nhắn shop", zalo: "Zalo", igMen: "Instagram giày nam", igWomen: "Instagram giày nữ", missing: "(chưa cài)" },
  footer: { tagline: "Giày 2hand chính hãng tuyển chọn. Mỗi đôi chỉ một.", pages: "Thông tin", follow: "Theo dõi shop", hours: "Giờ mở cửa" },
  pending: "Nội dung đang được cập nhật.",
};

type Dict = typeof vi;

const en: Dict = {
  meta: { title: "Giày Cũ Rích · Authentic pre-loved sneakers, one of a kind", desc: "Hand-picked authentic second-hand shoes in Thu Duc, Ho Chi Minh City. Every pair is one of a kind, new drops every week. 25k flat shipping nationwide." },
  nav: { shop: "Pre-loved", japan: "Japan order", size: "Size guide", about: "Our story", contact: "Contact", menu: "Menu", more: "More" },
  ticker: ["Every pair is one of a kind", "100% authentic", "New drops every week", "25k flat shipping nationwide", "Hold a pair for up to 15 days with a 100k deposit"],
  hero: {
    eyebrow: "Authentic pre-loved shoes · Saigon",
    title1: "Pre-loved.", title2: "Still rich.", title3: "Only one of each.", title3u: "one of each",
    lead: "Every pair is hand-picked, carefully checked and shot in real photos. Love it? Grab it, because once it's gone, it's gone.",
    ctaSize: "Shop by your size", ctaNew: "See new arrivals",
    stats: { available: "pairs in stock", newWeek: "new this week", sizes: "sizes from" },
    sticker1: "only 1", sticker2: "of each pair",
  },
  newArrivals: { eyebrow: "Just dropped", title: "New arrivals", seeAll: "See all" },
  shop: {
    eyebrow: "All pre-loved shoes", title: "The shop",
    bySize: "EU size", byCm: "Length (cm)",
    filters: "Filters", gender: "Men / Women", all: "All", men: "Men", women: "Women",
    brand: "Brand", price: "Price", sort: "Sort",
    sortSize: "Size: small → large", sortSizeDesc: "Size: large → small", sortNew: "Newest", sortPriceAsc: "Price: low → high", sortPriceDesc: "Price: high → low",
    hideSold: "Hide sold pairs", clear: "Clear", apply: "Show {n} pairs",
    count: "{n} pairs · {a} available", empty: "Nothing matches yet. Try fewer filters or come back next week!",
    priceRanges: ["Under 700k", "700k – 1M", "1M – 1.5M", "Over 1.5M"],
    tipCm: "Measure your foot, then pick a length about 0.5 – 1 cm longer.",
  },
  finder: { title: "Not sure about size?", lead: "Every brand fits differently. Measure your foot in cm and we'll show the pairs that fit.", label: "Foot length", go: "Find my fit", tip: "Tip: stand on paper with your heel against a wall, mark your longest toe and measure. We pick shoes 0.5 – 1.5 cm longer than your foot.", bad: "Please enter 20 to 32 cm" },
  how: { eyebrow: "3 simple steps", title: "How to buy", steps: [["Pick your pair", "Real photos, size, length in cm and condition for every pair."], ["Order & transfer", "Pay a 100k deposit or the full amount by QR. You can also hold a pair for up to 15 days."], ["Get your shoes", "25k flat shipping nationwide, or pick up and try them on in store."]] },
  status: { available: "Available", locked: "Someone is checking out", held: "On hold", sold: "Sold out" },
  badge: { new: "New", one: "Only 1" },
  product: {
    size: "EU size", length: "Length", condition: "Condition", code: "Code", gender: "For",
    addCart: "Add to cart", hold: "Hold this pair", soon: "Online checkout opens in phase 3. For now, please message us!",
    ask: "Ask about this pair", sizeGuide: "Size guide", similar: "Same size, you may like",
    lockedNote: "Someone is paying for this pair. If they don't pay within 5 minutes, it goes back on sale.",
    heldNote: "This pair is on hold for a customer. Message us to get notified if it's released.",
    soldNote: "This pair has found a new home. Check out others in the same size below.",
    tapZoom: "Tap to zoom", copy: "Copy", copied: "Copied",
    authentic: "100% authentic guaranteed", ship: "25k flat shipping · Free in-store pickup",
    back: "← Back to shop", notFound: "We couldn't find this pair (it may have sold a while ago).",
  },
  gender: { nam: "Men", nu: "Women", unisex: "Unisex" },
  japan: {
    eyebrow: "Brand-new & authentic", title: "Order from Japan",
    lead: "We take orders for brand-new shoes from stores in Japan. Since our partner needs to check size availability in store, please message us for advice and a quote.",
    refPrice: "Reference price", contactPrice: "Ask for a quote", sizes: "Sizes", ask: "Message us to order",
    steps: ["Pick a model and tell us your size", "We check the size in Japan and send a quote", "Confirm, wait for delivery, enjoy"],
  },
  contactFab: { title: "Message us", zalo: "Zalo", igMen: "Instagram (men)", igWomen: "Instagram (women)", missing: "(not set)" },
  footer: { tagline: "Hand-picked authentic pre-loved shoes. Only one of each.", pages: "Info", follow: "Follow us", hours: "Opening hours" },
  pending: "Content coming soon.",
};

const dicts = { vi, en };
export type { Dict };
export const getDict = (l: Locale): Dict => dicts[l];
export const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
