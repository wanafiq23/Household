$ErrorActionPreference = 'Stop'

# Run locally. Credentials are passed to Node through stdin, never command arguments.
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    if (!(Test-Path -LiteralPath '.env.local')) {
        throw 'Configure the project URL in .env.local first.'
    }
    $accountUid = (Read-Host 'User UID from Supabase > Authentication > Users').Trim()
    $parsedUid = [Guid]::Empty
    if (![Guid]::TryParse($accountUid, [ref]$parsedUid)) {
        throw 'Enter the user UID, not an email address.'
    }
    $accountEmail = (Read-Host 'Email address for that user').Trim()
    $adminKeySecure = Read-Host 'Supabase secret API key (hidden; not the publishable key)' -AsSecureString
    $newPasswordSecure = Read-Host 'New account password (12-128 characters; hidden)' -AsSecureString
    $confirmPasswordSecure = Read-Host 'Enter the new password again (hidden)' -AsSecureString
    $adminKeyValue = [System.Net.NetworkCredential]::new('', $adminKeySecure).Password
    $newPasswordValue = [System.Net.NetworkCredential]::new('', $newPasswordSecure).Password
    $confirmPasswordValue = [System.Net.NetworkCredential]::new('', $confirmPasswordSecure).Password
    if ($newPasswordValue.Length -lt 12 -or $newPasswordValue.Length -gt 128) {
        throw 'Use a password between 12 and 128 characters.'
    }
    if ($newPasswordValue -cne $confirmPasswordValue) {
        throw 'The passwords do not match. Run the command again.'
    }
    if (!$adminKeyValue -or $adminKeyValue.StartsWith('sb_publishable_')) {
        throw 'Use an administrator secret API key for this local reset command.'
    }
    $resetCode = @'
const { createClient } = require('@supabase/supabase-js');
const fs = require('node:fs');
(async () => {
  process.loadEnvFile('.env.local');
  const { uid, email, key, password } = JSON.parse(fs.readFileSync(0, 'utf8').replace(/^\uFEFF/, ''));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url || new URL(url).protocol !== 'https:') throw new Error('Invalid project URL');
  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(20000) }) },
  });
  const account = await client.auth.admin.getUserById(uid);
  if (account.error || !account.data.user) throw new Error('Could not verify account');
  if (account.data.user.email?.toLowerCase() !== email.toLowerCase()) throw new Error('UID and email do not match');
  const result = await client.auth.admin.updateUserById(uid, { password });
  if (result.error) throw new Error('Password update rejected');
  console.log('Password changed. Verifying sign-in with the website publishable key...');
  const verifier = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(20000) }) },
  });
  const login = await verifier.auth.signInWithPassword({ email: account.data.user.email, password });
  if (login.error || login.data.user?.id !== uid) {
    console.error('Password was updated, but sign-in verification failed.');
    console.error('Auth code:', login.error?.code ?? 'unknown', 'status:', login.error?.status ?? 0);
    process.exitCode = 1;
    return;
  }
  console.log('Password changed and sign-in verified successfully.');
  console.log('Use that exact email and new password in the website. Clear any saved browser password first.');
})().catch(() => {
  console.error('Reset failed. Check the project URL, secret API key, UID, email and password policy.');
  process.exitCode = 1;
});
'@
    $payload = @{ uid = $accountUid; email = $accountEmail; key = $adminKeyValue; password = $newPasswordValue } | ConvertTo-Json -Compress
    $previousEncoding = $OutputEncoding
    try {
        $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
        $payload | & node -e $resetCode
        if ($LASTEXITCODE -ne 0) { throw 'Reset or sign-in verification failed. Check the result above.' }
    } finally {
        $OutputEncoding = $previousEncoding
    }
} finally {
    $payload = $null
    $adminKeyValue = $null
    $newPasswordValue = $null
    $confirmPasswordValue = $null
    foreach ($secret in @($adminKeySecure, $newPasswordSecure, $confirmPasswordSecure)) {
        if ($null -ne $secret) { $secret.Dispose() }
    }
    Pop-Location
}
