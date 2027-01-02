-- Chạy SAU khi tg-bot mới đã deploy: bỏ hàm cũ của PR 32.
drop function if exists public.tg_deposit(text, text, text, text, int, date, text, text);
