$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ElectronExe = Join-Path $ProjectRoot "node_modules\electron\dist\electron.exe"
$IconPath = Join-Path $ProjectRoot "public\focus-icon.ico"

if (-not (Test-Path $ElectronExe)) {
  throw "Electron binary not found at $ElectronExe. Run 'npm install' first."
}

$WshShell = New-Object -ComObject WScript.Shell
$DesktopPaths = @(
  [Environment]::GetFolderPath("Desktop"),
  (Join-Path $HOME "Desktop")
) | Select-Object -Unique

foreach ($DesktopDir in $DesktopPaths) {
  if ($DesktopDir -and (Test-Path $DesktopDir)) {
    $ShortcutPath = Join-Path $DesktopDir "Focus.lnk"
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = $ElectronExe
    $Shortcut.Arguments = "."
    $Shortcut.WorkingDirectory = $ProjectRoot
    $Shortcut.Description = "Focus — Intentional Deep Work & Quest Workspace"
    if (Test-Path $IconPath) {
      $Shortcut.IconLocation = "$IconPath,0"
    }
    $Shortcut.Save()
    Write-Output "Updated shortcut: $ShortcutPath -> $ElectronExe ."
  }
}
