@echo off
reg delete "HKCU\Software\Classes\gcrcopy" /f
rmdir /s /q "%LOCALAPPDATA%\GCRCopy"
echo Da go chuong trinh copy anh GCR.
pause
