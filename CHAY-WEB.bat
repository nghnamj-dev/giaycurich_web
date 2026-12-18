@echo off
title Giay Cu Rich - web server
cd /d "%~dp0"
echo.
echo   Dang bat web Giay Cu Rich... doi khoang 10 giay.
echo   May tinh:   http://localhost:3000/vi
echo   Dien thoai (cung Wi-Fi): 192.168.1.2:3000/vi
echo   GIU CUA SO NAY MO. Tat cua so = tat web.
echo.
npm run dev
pause
