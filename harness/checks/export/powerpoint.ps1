param([string]$File,[string]$Out)
$ErrorActionPreference='Stop'
if ([IO.Path]::GetExtension($File) -ne '.pptx') { throw 'Expected .pptx' }
$powerpoint = New-Object -ComObject PowerPoint.Application
$presentation = $null
try {
    foreach ($existing in $powerpoint.Presentations) {
        if ($existing.FullName -eq $File) { throw 'Presentation is open in PowerPoint' }
    }
    $presentation = $powerpoint.Presentations.Open($File,-1,0,0)
    [IO.Directory]::CreateDirectory($Out) | Out-Null
    foreach ($slide in $presentation.Slides) {
        $slide.Export((Join-Path $Out ($slide.SlideIndex.ToString()+'.png')), 'PNG', 1280, 720)
    }
} finally {
    if ($null -ne $presentation) { $presentation.Close() }
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($powerpoint)
}
