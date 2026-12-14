import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Giữ cấu hình đơn giản để chạy tốt trên Cloudflare (OpenNext).
  poweredByHeader: false,
};

export default nextConfig;
