# DSHM 的 DevEco CLI 引导入口（Windows）。只负责找到一个 node，然后把参数交给
# tools/deveco.mjs；候选顺序与 POSIX 引导保持一致（门禁 check-deveco-cli 对齐）。
$ErrorActionPreference = 'Stop'
$SelfDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Find-Node {
    if ($env:DEVECO_NODE -and (Test-Path $env:DEVECO_NODE)) { return $env:DEVECO_NODE }
    if ($env:DEVECO_HOME) {
        foreach ($c in @("$env:DEVECO_HOME\node\node.exe", "$env:DEVECO_HOME\tools\node\node.exe")) {
            if (Test-Path $c) { return $c }
        }
    }
    foreach ($base in @("$env:ProgramFiles\Huawei\DevEco Studio", "${env:ProgramFiles(x86)}\Huawei\DevEco Studio")) {
        if (-not $base) { continue }
        foreach ($c in @("$base\node\node.exe", "$base\tools\node\node.exe")) {
            if (Test-Path $c) { return $c }
        }
    }
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
    return $null
}

$Node = Find-Node
if (-not $Node) {
    [Console]::Error.WriteLine('[deveco] 找不到可用的 node。')
    [Console]::Error.WriteLine('  修法：$env:DEVECO_NODE = "C:\path\to\node.exe"（或安装 DevEco Studio / 把 node 加进 PATH）')
    exit 3
}

& $Node (Join-Path $SelfDir 'deveco.mjs') @args
exit $LASTEXITCODE
