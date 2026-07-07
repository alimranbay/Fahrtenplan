<#
.SYNOPSIS
    Wandelt die Fahrtenplaner-Excel-Datei (3 Register) in eine sektionierte
    CSV-Datei um, die der Fahrtenplaner über "Import CSV" einlesen kann.

.DESCRIPTION
    Erwartete Register (Reihenfolge, nicht die Namen zaehlen):
        1. Anreise : Datum | Name | Auto | Fahrer
        2. Abreise : Datum | Name | Auto | Fahrer
        3. Autos   : Name | Plaetze | Verfuegbar von | Verfuegbar bis | Kommentar 1 | Kommentar 2

    Die Register "Anreise" und "Abreise" werden pro Name zusammengefuehrt
    (Anreisedatum -> Anreise, Abreisedatum -> Abreise). Das Ergebnis ist
    eine Datei mit zwei Bereichen:

        #AUTOS
        Name;Plaetze;Verfuegbar von;Verfuegbar bis;Kommentar 1;Kommentar 2
        ...
        #PERSONEN
        Name;Anreise;Abreise;Auto;Fahrer
        ...

    Benoetigt ein installiertes Microsoft Excel (COM-Automation).

.PARAMETER InputPath
    Pfad zur .xlsx-Datei.

.PARAMETER OutputPath
    Zielpfad der CSV-Datei. Standard: gleicher Ordner, Endung .csv.

.PARAMETER HasHeader
    Setzen, falls die Register Anreise/Abreise eine Kopfzeile haben.
    Ohne diesen Schalter wird die Kopfzeile automatisch erkannt
    (erste Zelle ist kein Datum -> Kopfzeile).

.EXAMPLE
    .\tools\xlsx-to-csv.ps1 -InputPath .\plan.xlsx
#>

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string] $InputPath,

    [string] $OutputPath,

    [switch] $HasHeader
)

$ErrorActionPreference = "Stop"

# --- Pfade aufloesen -------------------------------------------------------
$resolvedInput = (Resolve-Path -LiteralPath $InputPath).Path
if (-not $OutputPath) {
    $OutputPath = [System.IO.Path]::ChangeExtension($resolvedInput, ".csv")
}

# --- Hilfsfunktionen -------------------------------------------------------

# CSV-Feld sauber quoten (Semikolon als Trenner).
function Format-CsvField([object] $value) {
    $text = if ($null -eq $value) { "" } else { [string] $value }
    $text = $text.Trim()
    if ($text -match '[";\r\n]') {
        return '"' + $text.Replace('"', '""') + '"'
    }
    return $text
}

# Excel-Zelle als ISO-Datum (YYYY-MM-DD) oder Rohtext zurueckgeben.
# WICHTIG: .Value2 liefert Datumszellen als fortlaufende Zahl (OLE-Automation-
# Datum, z.B. 46578 fuer 2027-07-xx). Solche Zahlen muessen ueber FromOADate
# in ein echtes Datum zurueckgerechnet werden – sonst gehen die Datumsangaben
# beim Import verloren.
function ConvertTo-IsoDate([object] $value) {
    if ($null -eq $value) { return "" }

    if ($value -is [double] -or $value -is [int] -or $value -is [long] -or $value -is [decimal]) {
        try {
            return ([datetime]::FromOADate([double] $value)).ToString("yyyy-MM-dd")
        } catch {
            return ""
        }
    }

    if ($value -is [datetime]) { return $value.ToString("yyyy-MM-dd") }

    $text = "$value".Trim()
    if ($text -eq "") { return "" }
    $parsed = $text -as [datetime]
    if ($parsed) { return $parsed.ToString("yyyy-MM-dd") }
    return $text
}

# Prueft, ob eine Zelle wie ein Datum aussieht (fuer die Kopfzeilen-Erkennung).
# Beruecksichtigt echte Datumswerte, plausible Excel-Datumsserials (ca. 1950
# bis 2119) und parsebare Datumstexte.
function Test-LooksLikeDate([object] $value) {
    if ($null -eq $value) { return $false }
    if ($value -is [datetime]) { return $true }
    if ($value -is [double] -or $value -is [int] -or $value -is [long] -or $value -is [decimal]) {
        $number = [double] $value
        return ($number -ge 18262 -and $number -le 80000)
    }
    return ("$value" -as [datetime]) -ne $null
}

# --- Excel oeffnen ---------------------------------------------------------
Write-Host "Oeffne Excel ..." -ForegroundColor Cyan
$excel = New-Object -ComObject Excel.Application
$excel.Visible = $false
$excel.DisplayAlerts = $false

$workbook = $null
try {
    $workbook = $excel.Workbooks.Open($resolvedInput, [Type]::Missing, $true) # ReadOnly

    if ($workbook.Sheets.Count -lt 3) {
        throw "Erwarte mindestens 3 Register (Anreise, Abreise, Autos), gefunden: $($workbook.Sheets.Count)."
    }

    # Register nach Position (1-basiert in Excel).
    $anreiseSheet = $workbook.Sheets.Item(1)
    $abreiseSheet = $workbook.Sheets.Item(2)
    $autoSheet    = $workbook.Sheets.Item(3)

    # Liest ein Register als 2D-Array [Zeile][Spalte] ein.
    function Read-Sheet($sheet) {
        $used = $sheet.UsedRange
        $values = $used.Value2  # object[,] (1-basiert)
        if ($null -eq $values) { return @() }
        $rowCount = $used.Rows.Count
        $colCount = $used.Columns.Count
        $rows = New-Object System.Collections.Generic.List[object]
        for ($r = 1; $r -le $rowCount; $r++) {
            $cols = New-Object System.Collections.Generic.List[object]
            for ($c = 1; $c -le $colCount; $c++) {
                $cols.Add($values.GetValue($r, $c))
            }
            $rows.Add($cols)
        }
        return $rows
    }

    $anreiseRows = Read-Sheet $anreiseSheet
    $abreiseRows = Read-Sheet $abreiseSheet
    $autoRows    = Read-Sheet $autoSheet

    # --- Personen aus Anreise/Abreise zusammenfuehren ----------------------
    # Reihenfolge der Namen merken (erste Nennung gewinnt).
    $order  = New-Object System.Collections.Generic.List[string]
    $people = @{}  # nameKey -> @{ Name; Anreise; Abreise; Auto; Fahrer }

    function Get-DataStartIndex($rows) {
        if ($rows.Count -eq 0) { return 0 }
        if ($HasHeader.IsPresent) { return 1 }
        # Automatische Kopfzeilen-Erkennung: erste Zelle kein Datum -> Kopf.
        if (-not (Test-LooksLikeDate $rows[0][0])) { return 1 }
        return 0
    }

    function Add-TripRows($rows, [string] $dateField) {
        $start = Get-DataStartIndex $rows
        for ($i = $start; $i -lt $rows.Count; $i++) {
            $row = $rows[$i]
            $name = if ($row.Count -gt 1) { "$($row[1])".Trim() } else { "" }
            if (-not $name) { continue }
            $key = $name.ToLower()
            if (-not $people.ContainsKey($key)) {
                $order.Add($key)
                $people[$key] = @{ Name = $name; Anreise = ""; Abreise = ""; Auto = ""; Fahrer = "" }
            }
            $entry = $people[$key]
            $entry[$dateField] = ConvertTo-IsoDate $row[0]
            if ($row.Count -gt 2 -and "$($row[2])".Trim()) { $entry.Auto   = "$($row[2])".Trim() }
            if ($row.Count -gt 3 -and "$($row[3])".Trim()) { $entry.Fahrer = "$($row[3])".Trim() }
        }
    }

    Add-TripRows $anreiseRows "Anreise"
    Add-TripRows $abreiseRows "Abreise"

    # --- Autos -------------------------------------------------------------
    # Erste Zeile des Auto-Registers ist Kopf, wenn 2. Spalte keine Zahl ist.
    $autoStart = 0
    if ($autoRows.Count -ge 1) {
        $secondCell = if ($autoRows[0].Count -gt 1) { $autoRows[0][1] } else { $null }
        if (($secondCell -as [double]) -eq $null) { $autoStart = 1 }
    }

    # --- CSV schreiben -----------------------------------------------------
    $sb = New-Object System.Text.StringBuilder
    [void]$sb.AppendLine("#AUTOS")
    [void]$sb.AppendLine("Name;Plaetze;Verfuegbar von;Verfuegbar bis;Kommentar 1;Kommentar 2")
    $autoCount = 0
    for ($i = $autoStart; $i -lt $autoRows.Count; $i++) {
        $row = $autoRows[$i]
        $name = if ($row.Count -gt 0) { "$($row[0])".Trim() } else { "" }
        if (-not $name) { continue }
        $fields = @(
            (Format-CsvField $name),
            (Format-CsvField $(if ($row.Count -gt 1) { $row[1] } else { "" })),
            (Format-CsvField (ConvertTo-IsoDate $(if ($row.Count -gt 2) { $row[2] } else { "" }))),
            (Format-CsvField (ConvertTo-IsoDate $(if ($row.Count -gt 3) { $row[3] } else { "" }))),
            (Format-CsvField $(if ($row.Count -gt 4) { $row[4] } else { "" })),
            (Format-CsvField $(if ($row.Count -gt 5) { $row[5] } else { "" }))
        )
        [void]$sb.AppendLine(($fields -join ";"))
        $autoCount++
    }

    [void]$sb.AppendLine("#PERSONEN")
    [void]$sb.AppendLine("Name;Anreise;Abreise;Auto;Fahrer")
    foreach ($key in $order) {
        $p = $people[$key]
        $fields = @(
            (Format-CsvField $p.Name),
            (Format-CsvField $p.Anreise),
            (Format-CsvField $p.Abreise),
            (Format-CsvField $p.Auto),
            (Format-CsvField $p.Fahrer)
        )
        [void]$sb.AppendLine(($fields -join ";"))
    }

    # UTF-8 mit BOM, damit Umlaute ueberall korrekt ankommen.
    $utf8Bom = New-Object System.Text.UTF8Encoding($true)
    [System.IO.File]::WriteAllText($OutputPath, $sb.ToString(), $utf8Bom)

    Write-Host "Fertig." -ForegroundColor Green
    Write-Host ("  Autos:    {0}" -f $autoCount)
    Write-Host ("  Personen: {0}" -f $order.Count)
    Write-Host ("  Datei:    {0}" -f $OutputPath)
    Write-Host 'Im Fahrtenplaner ueber "Import CSV" laden.'
}
finally {
    if ($workbook) { $workbook.Close($false) }
    $excel.Quit()
    [System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) | Out-Null
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
}
