param(
    [int]$Port = 3100
)

$ruleName = "SundayRoom Sing TCP $Port"
New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port -Profile Private -ErrorAction SilentlyContinue | Out-Null
Write-Output "Allowed TCP $Port for the Windows Private network profile."
