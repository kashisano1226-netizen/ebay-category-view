$ErrorActionPreference = 'Stop'
# Duplicate checking and domestic price searching do not require eBay credentials.
# Set EBAY_ENV_FILE only when the legacy v1 eBay API endpoints are needed.
if (-not $env:EBAY_ENV_FILE) {
  Write-Host 'EBAY_ENV_FILE is not set. Legacy eBay API endpoints are unavailable; domestic price search is available.'
}
node "$PSScriptRoot\proxy\server.mjs"
