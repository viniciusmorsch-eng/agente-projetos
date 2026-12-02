@echo off
rem Dois cliques aqui abrem o servidor local da Elettra em modo demonstracao.
rem Para o banco real, use "iniciar-real.cmd".
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0servidor.ps1" %*
pause
