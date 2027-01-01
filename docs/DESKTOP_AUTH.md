# Desktop sign-in (Phase 2.6.2)

## Trust boundaries

Device activation identifies a workspace. An offline license alone never signs a person in. Owner emails resolve to an active owner membership in the device company. Employee usernames resolve within the company and require an active assignment to the operating branch. The service projects active branches and current branch permissions. This screen does not grant business API access or implement branch switching.

The desktop main process submits validated requests to POST /api/v1/devices/user with the registered CLOUD device, to the lab Main Server over its private capability pipe, or to the LOCAL Main Server over a paired, pinned LAN connection. Only the enrolled Main Server can submit LOCAL grant checks to the cloud. Keep enrollment and hosted provisioning locked. The laptop lab does not advertise a LAN server.

Cloud sessions use the existing session table with device-specific token hashing. A LOCAL grant references a revocable cloud session by ID. The reference alone cannot authenticate a request. No reusable cloud user token is sent to the Main Server. The service stores an independently salted PBKDF2-SHA256 verifier (600,000 rounds), grant details and local token hashes in users.enc, sealed to the database identity with the service key. Do not copy this file between machines or include it in synchronization. The desktop stores its opaque session separately from registration using Electron safeStorage. No password goes in desktop persistence.

## Approved limits

- Online password sign-in provisions offline use only for a non-temporary account, on that installation. The earliest of seven days, cloud authorization expiry and applicable signed licenses wins. Offline use never extends the deadline. CLOUD always requires network access.
- Check connected sessions every minute and on reconnect. A known denial ends access. A disconnected server cannot discover a remote change until it reconnects or authorization expires.
- One user per installation. The same user can sign in on multiple authorized devices. Access lasts 15 minutes with renewal within seven days. Lock on OS lock, sleep or 15 minutes of inactivity. Short restarts can recover within the idle window.
- Issue and change passwords online only. A Super Admin or authorized owner can replace an employee credential. Deliver the displayed temporary password privately. It cannot be retrieved later. Require a new password before workspace access. If delivery is interrupted, issue another temporary password. For interrupted password changes, try the new password online first.
- Logout and switch remove the desktop session without clearing activation or the bounded offline verifier. Offline login still requires the password. Phase 3.1A replaces the verification screen with the desktop shell. Open the bottom-left profile menu for Account, Lock, Switch user, Change password and Sign out. No business caches or drafts exist in the preview pages.

## Windows verification

Run from the repository root with the same Windows account. Close the desktop normally and wait for Stopped between runs.

```powershell
.\scripts\local-lab.ps1 -Action verify -Build
.\scripts\local-lab.ps1 -Name mill -Action resume -Build
.\scripts\local-lab.ps1 -Name mill -Action resume
.\scripts\local-lab.ps1 -Name mill -Action logs
```

1. On mill verify the existing company and Sign in. Use the enrolled owner email and password privately. Verify role and branches. Close and resume within 15 minutes. Check Lock, Switch user and Sign out. Resume again and confirm registration survives logout.
2. Use a separate disposable company for employee tests. Assign an employee to the operating branch in Super Admin. Issue a temporary password. Use the company username and temporary password, change online and sign in again. Check another branch and incorrect credentials are refused.
3. Test force logout and password reset on disposable accounts. Wait for the next authorization check. Lock Windows, suspend, and leave idle separately. Verify the old workspace cannot be opened without a password.
4. A laptop lab hosts its own API. Turning off Wi-Fi does not simulate losing that API. Test disconnected authentication with an isolated transport fixture. For a physical LAN test use a controlled enrolled service and a paired workstation, disconnect only the upstream network, then reconnect and check revocation. Do not enable hosted provisioning for these checks.

## Company access administration

[Settings and user administration](USER_MANAGEMENT.md) uses the same company session, branch and device checks. The old standalone temporary password action is replaced by a checked directory mutation. Changes invalidate affected grants. Reconnect or expiry remains the enforcement boundary for disconnected servers.
