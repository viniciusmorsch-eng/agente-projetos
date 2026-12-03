# =====================================================================
#  Servidor local da Elettra (portal + HUD) para testar layout e funcoes.
#
#  Uso (PowerShell, na pasta do projeto):
#     .\local\servidor.ps1            -> modo demonstracao (dados de exemplo, nada vai pro banco)
#     .\local\servidor.ps1 -Real      -> usa o banco real do Supabase (cuidado: grava de verdade)
#     .\local\servidor.ps1 -Porta 9000 -SemAbrir
#  Ou de dois cliques em local\iniciar.cmd
#
#  Serve a pasta docs/ (a mesma publicada no GitHub Pages) sem cache:
#  salve um arquivo e de F5 no navegador para ver a mudanca.
#  Para parar: Ctrl+C nesta janela.
# =====================================================================
param(
  [int]$Porta = 8080,
  [switch]$Real,
  [switch]$SemAbrir
)

$ErrorActionPreference = "Stop"
$raiz = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..\docs")).TrimEnd('\') + '\'

$tipos = @{
  ".html" = "text/html; charset=utf-8"; ".htm" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8";  ".js"  = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"; ".txt" = "text/plain; charset=utf-8"
  ".svg"  = "image/svg+xml"; ".png" = "image/png"; ".jpg" = "image/jpeg"; ".jpeg" = "image/jpeg"
  ".gif"  = "image/gif"; ".webp" = "image/webp"; ".ico" = "image/x-icon"
  ".woff" = "font/woff"; ".woff2" = "font/woff2"; ".pdf" = "application/pdf"
  ".mp4"  = "video/mp4"; ".webmanifest" = "application/manifest+json"
}

# No modo demonstracao o config.js e trocado por um vazio: a HUD abre com dados de exemplo
# guardados so no navegador, sem tocar no Supabase.
$configDemo = [Text.Encoding]::UTF8.GetBytes(
  "// Servidor local em MODO DEMONSTRACAO: dados de exemplo, nada e gravado no banco.`n" +
  "// Para usar o banco real: .\local\servidor.ps1 -Real`nwindow.HUD_CONFIG = {};`n")

# Procura uma porta livre a partir da pedida
$ouvinte = $null
for ($p = $Porta; $p -lt $Porta + 20; $p++) {
  $tentativa = [System.Net.HttpListener]::new()
  $tentativa.Prefixes.Add("http://localhost:$p/")
  try { $tentativa.Start(); $ouvinte = $tentativa; $Porta = $p; break }
  catch { $tentativa.Close() }
}
if (-not $ouvinte) { Write-Host "Nenhuma porta livre entre $Porta e $($Porta + 19)." -ForegroundColor Red; exit 1 }

$base = "http://localhost:$Porta"
Write-Host ""
Write-Host "  Elettra - servidor local" -ForegroundColor Green
Write-Host "  Pasta:   $raiz"
if ($Real) { Write-Host "  Modo:    BANCO REAL (o que voce criar ou apagar vale de verdade)" -ForegroundColor Yellow }
else       { Write-Host "  Modo:    demonstracao (dados de exemplo, so neste navegador)" -ForegroundColor Cyan }
Write-Host ""
Write-Host "  Portal:  $base/portal/"
Write-Host "  Site:    $base/site/"
Write-Host "  HUD:     $base/"
Write-Host ""
Write-Host "  Ctrl+C para parar." -ForegroundColor DarkGray
Write-Host ""

if (-not $SemAbrir) { Start-Process "$base/portal/" }

function Enviar($ctx, [int]$status, [byte[]]$corpo, [string]$tipo) {
  $r = $ctx.Response
  $r.StatusCode = $status
  $r.ContentType = $tipo
  $r.Headers.Add("Cache-Control", "no-store")
  $r.ContentLength64 = $corpo.Length
  if ($ctx.Request.HttpMethod -ne "HEAD") { $r.OutputStream.Write($corpo, 0, $corpo.Length) }
  $r.Close()
}

try {
  while ($ouvinte.IsListening) {
    # Espera em fatias curtas para o Ctrl+C funcionar
    $pendente = $ouvinte.BeginGetContext($null, $null)
    while (-not $pendente.AsyncWaitHandle.WaitOne(300)) { }
    $ctx = $ouvinte.EndGetContext($pendente)

    try {
      $caminho = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
      $rel = $caminho.TrimStart('/').Replace('/', '\')
      $arquivo = [IO.Path]::GetFullPath((Join-Path $raiz $rel))
      $status = 200

      # Pasta sem barra no fim -> redireciona (senao os caminhos relativos quebram)
      if ((Test-Path $arquivo -PathType Container) -and -not $caminho.EndsWith('/') -and $caminho -ne '') {
        $ctx.Response.Redirect("$caminho/"); $ctx.Response.Close()
        Write-Host ("  302  " + $caminho) -ForegroundColor DarkGray
        continue
      }
      if (Test-Path $arquivo -PathType Container) { $arquivo = Join-Path $arquivo "index.html" }

      if (-not $arquivo.StartsWith($raiz, [StringComparison]::OrdinalIgnoreCase)) {
        $status = 403; Enviar $ctx 403 ([Text.Encoding]::UTF8.GetBytes("Proibido")) "text/plain; charset=utf-8"
      }
      elseif (-not $Real -and $arquivo -ieq (Join-Path $raiz "config.js")) {
        Enviar $ctx 200 $configDemo $tipos[".js"]
      }
      elseif (Test-Path $arquivo -PathType Leaf) {
        $tipo = $tipos[[IO.Path]::GetExtension($arquivo).ToLower()]
        if (-not $tipo) { $tipo = "application/octet-stream" }
        Enviar $ctx 200 ([IO.File]::ReadAllBytes($arquivo)) $tipo
      }
      else {
        $status = 404
        Enviar $ctx 404 ([Text.Encoding]::UTF8.GetBytes("<h1>404</h1><p>Nao encontrado: $caminho</p>")) $tipos[".html"]
      }
      $cor = if ($status -eq 200) { "Gray" } else { "Yellow" }
      Write-Host ("  {0}  {1}" -f $status, $caminho) -ForegroundColor $cor
    }
    catch {
      Write-Host "  Erro em $($ctx.Request.Url): $_" -ForegroundColor Red
      try { $ctx.Response.StatusCode = 500; $ctx.Response.Close() } catch { }
    }
  }
}
finally {
  $ouvinte.Stop(); $ouvinte.Close()
  Write-Host "Servidor parado."
}
