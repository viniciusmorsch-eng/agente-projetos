@echo off
rem Servidor local usando o BANCO REAL do Supabase: o que for criado ou apagado vale de verdade.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor.ps1" -Real %*
pause
