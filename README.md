# Sigma ERP

Textile Business Management System by Sigma Software. Phase 2.3 adds a separate online Super Admin portal to the Electron, Expo, branch service and cloud API foundation. Keep development services private. See [phase status](docs/PROJECT_PLAN.md), [design system](docs/DESIGN_SYSTEM.md) and [setup](docs/DEVELOPMENT.md).

## Staging

One Cloudflare Worker serves the admin SPA and Hono API on the same HTTPS origin. Use `pnpm staging:build` and `pnpm staging:smoke` to check the combined package without deploying. See [staging setup](docs/STAGING.md) for GitHub automation, dashboard settings and a separate Neon database.

## Windows quick start

Install Git, Node 24.14 or later in the 24 line and pnpm 11.22.0. Install the [Microsoft Visual C++ x64 Redistributable](https://aka.ms/vs/17/release/vc_redist.x64.exe) on x64 Windows for native modules. Run from the repository root.

```powershell
npm install --global pnpm@11.22.0
pnpm install --frozen-lockfile
```

Use separate terminals for the applications you need. See [Windows desktop activation](docs/DESKTOP_ACTIVATION.md) for code issuance and recovery. Health checks need no credentials. Cloud authentication requires a migrated development PostgreSQL database and Worker bindings.

| Application     | Command                               |
| --------------- | ------------------------------------- |
| Admin portal    | pnpm --filter @saree/admin dev        |
| Electron        | pnpm --filter @saree/desktop dev      |
| Expo            | pnpm --filter @saree/mobile dev       |
| Branch          | pnpm --filter @saree/local-server dev |
| Worker emulator | pnpm --filter @saree/cloud-api dev    |

Open http://localhost:3100/api/v1/health or http://localhost:8787/api/v1/health. Replace health with openapi.json to view the contract.

See [development](docs/DEVELOPMENT.md), [architecture](docs/ARCHITECTURE.md), [stack](docs/TECH_STACK.md), [plan](docs/PROJECT_PLAN.md), [database](docs/DATABASE.md), [sync](docs/SYNC_STRATEGY.md), [security](docs/SECURITY.md) and [decisions](docs/DECISIONS.md).

See [Phase 2.3 verification and migration prerequisites](docs/PHASE_2_3.md).

For Phase 2.4.2 follow the [licenses and devices walkthrough](docs/PHASE_2_4_2.md) and apply migration 0006 before deploying the backend.

For Phase 2.4.1 review [activation prerequisites and contracts](docs/ACTIVATION.md) before updating the cloud backend.

## Phase 2.5.1

See the [Windows local server guide](docs/LOCAL_SERVER.md) for isolated SQLite startup. Default local startup runs diagnostics only.

## Phase 2.5.2

Automatic setup is in development. Customer Main Server provisioning stays locked. See the [Main Server setup guide](docs/MAIN_SERVER_SETUP.md).

## Phase 2.5.4

Controlled cloud sync and company feature settings are available for disposable verification. Staging and customer enrollment stay disabled. See [sync policy and verification](docs/SYNC_STRATEGY.md).

## Phase 2.5.5

Automatic cloud recovery is limited to disposable verification. Staging and production provisioning remain locked. See [cloud restoration](docs/CLOUD_RESTORATION.md).

## Engineering reference

Use the [feature guide](docs/FEATURES.md) for operating examples and the [reliability standard](docs/ENGINEERING.md) for implementation and release checks.

For an isolated, encrypted LOCAL Main Server on a Windows development computer follow the [laptop provisioning guide](docs/LOCAL_LAB.md).
