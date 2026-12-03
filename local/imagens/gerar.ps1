# Gera as imagens "renderizadas" do site a partir de local\imagens\cena.html (Edge sem janela).
# Uso:  .\local\imagens\gerar.ps1                 -> todas as vistas, 1920x1080, em docs\site\img\render-<vista>.png
#       .\local\imagens\gerar.ps1 -Vistas dia -L 2560 -A 1440
param(
  [string[]]$Vistas = @("entardecer", "dia", "noite", "detalhe"),
  [int]$L = 1920,
  [int]$A = 1080,
  [string]$Saida = (Join-Path $PSScriptRoot "..\..\docs\site\img")
)
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
          "$env:ProgramFiles\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $edge) { Write-Host "Edge ou Chrome nao encontrado." -ForegroundColor Red; exit 1 }
$cena = "file:///" + ((Resolve-Path (Join-Path $PSScriptRoot "cena.html")).Path -replace '\\', '/')
$perfil = Join-Path $env:TEMP "elettra-render-perfil"
New-Item -ItemType Directory -Force $Saida | Out-Null
foreach ($v in $Vistas) {
  $arq = Join-Path (Resolve-Path $Saida) "render-$v.png"
  Write-Host "Gerando $v ..."
  Start-Process $edge -Wait -ArgumentList @(
    "--headless=new", "--hide-scrollbars", "--user-data-dir=$perfil", "--force-device-scale-factor=1",
    "--enable-gpu", "--ignore-gpu-blocklist", "--use-angle=d3d11", "--enable-unsafe-swiftshader",
    "--virtual-time-budget=30000", "--window-size=$L,$A", "--screenshot=$arq", "$cena`?w=$L&h=$A#$v")
  if (Test-Path $arq) { Write-Host "  ok: $arq" -ForegroundColor Green } else { Write-Host "  falhou: $v" -ForegroundColor Red }
}
