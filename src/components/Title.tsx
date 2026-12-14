/** Tiêu đề kiểu bản đầu: chữ cuối viết bằng font tay, nền sage nghiêng. */
export function Title({ text, as: Tag = "h2", className = "" }: { text: string; as?: "h1" | "h2"; className?: string }) {
  const i = text.lastIndexOf(" ");
  const head = i > 0 ? text.slice(0, i) : "";
  const tail = i > 0 ? text.slice(i + 1) : text;
  return <Tag className={`section__title ${className}`}>{head} <span className="script">{tail}</span></Tag>;
}
