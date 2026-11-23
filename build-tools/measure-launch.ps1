param(
  [string]$Exe = 'E:\Tools\API\api-playground\dist\SimpleAPI.exe',
  [int]$Runs = 3
)

$ErrorActionPreference = 'SilentlyContinue'

for ($run = 1; $run -le $Runs; $run++) {
  $existing = @(Get-Process -Name 'SimpleAPI' | ForEach-Object { $_.Id })
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $launcher = Start-Process -FilePath $Exe -PassThru
  $childMs = $null
  $winMs = $null
  $windowTitle = ''

  while ($sw.ElapsedMilliseconds -lt 120000) {
    $newProcs = @(Get-Process -Name 'SimpleAPI' | Where-Object { $existing -notcontains $_.Id })
    if ($null -eq $childMs) {
      $temp = @($newProcs | Where-Object { $_.Path -like '*\Temp\*' })
      if ($temp.Count -gt 0) { $childMs = $sw.ElapsedMilliseconds }
    }
    $win = @($newProcs | Where-Object { $_.MainWindowHandle -ne 0 })
    if ($win.Count -gt 0) {
      $winMs = $sw.ElapsedMilliseconds
      $windowTitle = $win[0].MainWindowTitle
      break
    }
    Start-Sleep -Milliseconds 50
  }
  $sw.Stop()

  "RUN=$run CHILD_EXTRACTED_MS=$childMs WINDOW_VISIBLE_MS=$winMs TITLE='$windowTitle'"
  Get-Process -Name 'SimpleAPI' | Where-Object { $existing -notcontains $_.Id } | Stop-Process -Force
  Start-Sleep -Milliseconds 1500
}
