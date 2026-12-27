import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // cho phép mở bản chạy thử (npm run dev) từ điện thoại trong cùng mạng wifi
  allowedDevOrigins: ["192.168.*.*"],
  // Tách nền trên máy chủ: không gói onnxruntime-web vào bundle (để nó tự tìm file .wasm),
  // và đóng gói kèm file model + wasm cho các hàm cần tách nền.
  serverExternalPackages: ["onnxruntime-web", "@napi-rs/canvas"],
  outputFileTracingIncludes: {
    "/api/khung/[ma]/[ban]": ["./assets/khung/*", "./public/khung/*"],
    "/api/telegram": ["./public/models/isnet-u8.onnx", "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.{wasm,mjs}", "./node_modules/onnxruntime-web/dist/ort.node.min.js"],
    "/api/cutout": ["./public/models/isnet-u8.onnx", "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.{wasm,mjs}", "./node_modules/onnxruntime-web/dist/ort.node.min.js"],
    "/api/telegram/batch": ["./public/models/isnet-u8.onnx", "./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.{wasm,mjs}", "./node_modules/onnxruntime-web/dist/ort.node.min.js"],
  },
};

export default nextConfig;
