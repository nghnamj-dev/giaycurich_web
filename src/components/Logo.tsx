/** Logo chữ viết tay "giàycũrích" của shop (ảnh trong suốt, bản đen và bản trắng). */
export function Logo({ light = false }: { light?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="logo" src={light ? "/brand/logo-white.png" : "/brand/logo-black.png"} alt="Giày Cũ Rích" width={480} height={170} />
  );
}
