import Link from "next/link";
export default function NotFound() {
  return (
    <section className="section"><div className="container prose">
      <h1 className="section__title">404</h1>
      <p className="lead">Không tìm thấy trang hoặc đôi giày này (có thể đã bán lâu rồi). / Page not found.</p>
      <Link className="btn btn--dark" href="/vi">Về trang chủ</Link>
    </div></section>
  );
}
