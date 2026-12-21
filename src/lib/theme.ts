/** Đoạn script chạy trước khi trang hiện ra: đọc lựa chọn sáng/tối đã lưu để trang không bị nháy. */
export const themeInitScript = `try{var t=localStorage.getItem("theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t;if(/[?&]ke=sang(&|$)/.test(location.search))document.documentElement.dataset.shelf="light";}catch(e){}`;
