$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$path = Join-Path $PSScriptRoot '..\backend\.env'
$form = New-Object System.Windows.Forms.Form
$form.Text = 'HDMarket | Connect OpenAI'
$form.StartPosition = 'CenterScreen'
$form.ClientSize = '490,190'
$form.TopMost = $true
$label = New-Object System.Windows.Forms.Label
$label.SetBounds(18,15,455,48)
$label.Text = "Paste your OpenAI API key below. Save writes it to HDMarket's local backend\.env in plain text. Keep this file private."
$field = New-Object System.Windows.Forms.TextBox
$field.SetBounds(18,66,450,28)
$field.UseSystemPasswordChar = $true
$status = New-Object System.Windows.Forms.Label
$status.SetBounds(18,99,455,40)
$save = New-Object System.Windows.Forms.Button
$save.SetBounds(350,143,118,32)
$save.Text = 'Save locally'
$cancel = New-Object System.Windows.Forms.Button
$cancel.SetBounds(230,143,110,32)
$cancel.Text = 'Cancel'
$cancel.DialogResult = 'Cancel'
$form.Controls.AddRange(@($label,$field,$status,$save,$cancel))
$form.AcceptButton = $save
$form.CancelButton = $cancel
$save.Add_Click({
    try {
        $key = $field.Text.Trim()
        if ($key -cnotmatch '^sk-[A-Za-z0-9_-]{20,}$') {
            $status.Text = 'Check the key. Enter only the API key starting with sk-.'
            return
        }
        $content = [IO.File]::ReadAllText($path)
        if ($content -match '(?m)^\s*(?:export\s+)?OPENAI_API_KEY\s*[:=]') {
            $status.Text = 'OPENAI_API_KEY already exists. No changes made.'
            return
        }
        [IO.File]::AppendAllText($path, "`r`nOPENAI_API_KEY=$key`r`n")
        $form.DialogResult = 'OK'
    } catch {
        $status.Text = 'Could not save the key. Check backend\.env file permissions.'
    }
})
try { [void]$form.ShowDialog() } finally { $field.Clear(); $form.Dispose() }
