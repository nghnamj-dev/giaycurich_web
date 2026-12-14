/** Logo tạm thời. Khi chủ shop gửi logo "GCR", thay bằng <img src="/brand/logo.svg" />. */
export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className={`logo ${light ? "logo--light" : ""}`} aria-label="Giày Cũ Rích">
      <span className="logo__mark">GCR</span>
      <span className="logo__text">Giày Cũ Rích</span>
    </span>
  );
}
