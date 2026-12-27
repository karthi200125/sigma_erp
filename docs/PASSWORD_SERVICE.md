# Free staging password service

The staging SPA and API stay on the same Cloudflare Worker. Neon stays with the Worker. The [hosted PBKDF2 limit](https://github.com/cloudflare/workerd/issues/1346) rejected the existing 600,000 iterations. Local Wrangler accepts them. A software implementation took seconds locally and cannot be budgeted within [Workers Free's 10 ms CPU allowance](https://developers.cloudflare.com/workers/platform/limits/). Waiting for a network response consumes wall time. The rest of the Worker still has to fit that CPU allowance.

## One-time setup

1. In a trusted password manager create a new 32-byte cryptographically random value in standard Base64 (44 characters ending in one =). Keep it private. This is a separate service key. Never copy a database URL, login password or MFA key to Render.
2. In Render select **New → Web Service**, connect the GitHub repository `karthi200125/sigma_erp` and enter the settings below. Use a free workspace with no payment method. Stop if billing or a paid plan is required.
3. Wait for the deployment. Copy its assigned HTTPS origin. Open `/health` on it and expect HTTP 200 with `pbkdf2-sha256-600000-ok`. The server checks an existing-format synthetic Unicode password vector before it listens.
4. In Cloudflare **Workers & Pages → sigma-erp-staging → Settings → Variables and Secrets**, add two **Secret** bindings together. Set `PASSWORD_SERVICE_ORIGIN` to the assigned `https://<service>.onrender.com` without a path or trailing slash. Set `PASSWORD_SERVICE_KEY` to the same private Base64 value. Save and deploy the bindings. Keep all four existing secrets unchanged. No build-time variables, frontend changes, migrations, bootstrap or MFA enrollment are needed.
5. Warm the service with `/health`. Test the hosted Worker using a normal authorized staging sign-in, complete MFA, verify the dashboard and sign out. This operator action produces normal authentication records. For a check without database access use the synthetic probe below. Never submit a real password to the Node endpoint.

| Render setting    | Value                                                    |
| ----------------- | -------------------------------------------------------- |
| Name              | `sigma-erp-password-staging` or another available name   |
| Branch            | `main`                                                   |
| Region            | Singapore if available, otherwise near your test users   |
| Root directory    | `apps/password-service`                                  |
| Language          | Node                                                     |
| Build command     | `node --check server.mjs`                                |
| Start command     | `node server.mjs`                                        |
| Instance          | Free                                                     |
| Health check path | `/health`                                                |
| Environment       | `NODE_VERSION=24` and `PASSWORD_SERVICE_KEY` from step 1 |
| Auto-deploy       | On commit                                                |

Render supplies `PORT`. This service uses only Node built-ins. Consult [Render web services](https://render.com/docs/web-services), [Node version settings](https://render.com/docs/node-version) and [free limits](https://render.com/docs/free). Free services sleep after 15 idle minutes and may take about a minute to start. A workspace shares 750 monthly free instance hours plus limited bandwidth and build minutes. Quota exhaustion can suspend service. Do not enable paid overages or automated keep-alives.

## Verification without accounts

From `apps/cloud-api`, `node tests/password-service.mjs` starts isolated local Node and workerd instances using synthetic data. To exercise the hosted Node service from local workerd, run the following in a private PowerShell terminal from the repository root. It checks existing hashes, invalid credentials, unknown users and new password creation. It does not contact Neon or authenticate a real user.

```powershell
Push-Location apps/cloud-api
try {
  $env:PASSWORD_SERVICE_ORIGIN = Read-Host 'Render HTTPS origin'
  $secret = Read-Host 'Dedicated password service key' -AsSecureString
  $env:PASSWORD_SERVICE_KEY = [System.Net.NetworkCredential]::new('', $secret).Password
  node tests/password-service.mjs --hosted
  if ($LASTEXITCODE) { throw 'Hosted Node check failed' }
} finally {
  Remove-Item Env:PASSWORD_SERVICE_ORIGIN,Env:PASSWORD_SERVICE_KEY -ErrorAction SilentlyContinue
  Remove-Variable secret -ErrorAction SilentlyContinue
  Pop-Location
}
```

A successful probe checks the Node host. Only the deployed Worker can confirm live bindings and CPU usage. Check Observability after operator sign-in. For `password_binding` check both secret formats. For `password_service` check HTTPS origin, matching keys, service health and capacity. For `password_timeout` warm Render before retrying. Requests have a 15-second timeout to bound database transaction time. A cold start may exceed this. For `pbkdf2_limit` verify the bindings were installed on the serving Worker version. For 1102 check the remaining Worker CPU budget. Share only safe diagnostic categories and incident IDs.

## Security and retirement

The Worker sends password, salt and timestamp via HTTPS with AES-256-GCM authenticated encryption. Node processes plaintext transiently. The response is authenticated against the request nonce. The service rejects invalid envelopes, requests outside a 90-second time window and replays within the current process. Restarting clears the in-memory replay cache. Up to four computations run concurrently. Render receives no user identifiers, stored verifiers, authorization data or session tokens. The Worker retains comparison, MFA, RBAC, CSRF, rate limits and session decisions. Failures never enable a lower work factor. Local Web Crypto remains the default when both optional secrets are absent.

A future Workers Paid move requires verifying the hosted native limit or supplying a tested compatible in-process implementation of `PasswordDerivation`. Measure both login and password change CPU. A plan upgrade alone does not guarantee the native call will work. Verify the replacement before removing both bindings, then retire the Node service and its key. Existing password records require no conversion.
