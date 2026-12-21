# Terraform Visual Studio

**Design Infrastructure Visually. Generate Terraform. Deploy with Confidence.**

Terraform Visual Studio is a browser-based, enterprise-oriented Infrastructure-as-Code (IaC) IDE for visually designing AWS cloud topologies, authoring reusable Terraform component modules, composing multi-environment root modules, and exporting clean, ready-to-use Terraform HCL repositories.

---

## Table of Contents

- [Core Functionalities](#core-functionalities)
- [Generated Terraform Structure](#generated-terraform-structure)
- [Architecture & Tech Stack](#architecture--tech-stack)
- [Project Structure](#project-structure)
- [Backend API Endpoints](#backend-api-endpoints)
- [Environment Variables](#environment-variables)
- [Getting Started & Scripts](#getting-started--scripts)
- [Testing & Verification](#testing--verification)
- [Security Safeguards](#security-safeguards)
- [Current Scope & Limitations](#current-scope--limitations)

---

## Core Functionalities

### 1. Visual Infrastructure Designer
- Interactive **React Flow (`@xyflow/react`)** canvas with responsive resizing when the collapsible navigation sidebar expands or collapses.
- Drag-and-drop **AWS Resource Palette** supporting 11 core MVP resource definitions (`aws_vpc`, `aws_subnet`, `aws_internet_gateway`, `aws_nat_gateway`, `aws_route_table`, `aws_security_group`, `aws_instance`, `aws_s3_bucket`, `aws_iam_role`, `aws_lb`, `aws_db_instance`).
- Custom nodes (`CustomNodes.tsx`) for infrastructure resources, grouping boxes, and architecture annotations.
- **Bidirectional Edge Wiring**: Distinguishes architectural relationships from explicit Terraform `depends_on` edges, automatically binds resource references (e.g., VPC → Subnet), and rejects self-loops.
- **Resource Inspector** with real-time Zod schema validation, CIDR containment/overlap checks, dangling reference detection, and live graph-state updates.
- **Graph Utilities**: Auto-layout (`auto-layout.ts`), undo/redo history, local workspace save/reload, and JSON bundle import.

### 2. Resource-Driven Module Studio
A 4-panel IDE (`ResourceModuleBuilder.tsx`) built to manage cohesive, reusable infrastructure component modules rather than fragmented single-resource folders:
- **Left Panel — Component & Resource Catalog**: Unified search distinguishing:
  - **Component Templates**: `ec2-app` (hero template), `vpc-network`, `rds-db`, and `s3-storage` with optional resource toggles and network mode selection.
  - **Individual Resource Blocks**: Add standalone `aws_*` resources (including `aws_key_pair`, `aws_vpc_security_group_ingress_rule`, `aws_vpc_security_group_egress_rule`, `aws_eip`, `aws_route_table_association`, `aws_db_subnet_group`, and S3 hardening blocks) directly into the active module.
  - **Saved Modules**: Preserves all 7 seeded legacy modules (`vpc`, `ec2`, `security-group`, `rds`, `s3`, `subnet`, `alb`) alongside custom modules.
- **Center Panel — Module Builder**:
  - Toggle network mode on `ec2-app` between **Existing VPC** (`var.vpc_id` / `var.subnet_id`) and **Default VPC** (explicit `data "aws_vpc" "default"` and `data "aws_subnets" "default"` lookups).
  - Sub-tabs for **Resources** (with target `.tf` file tags), **Variables** (with `Sync from var.* refs`), **Outputs** (with `Auto-sync outputs`), and **Scripts** (editable `install-nginx.sh` bootstrap script).
  - Live validation and security warning banner.
- **Right Panel — Module Resource Inspector**:
  - Resource-specific forms with Terraform reference pickers and read-only `data` source notices.
  - One-click **`Make var.*`** button to promote literal fields into typed `variables.tf` inputs.
  - Inline error blocking for private SSH keys and warnings for SSH open to `0.0.0.0/0`.
- **Bottom Panel — Live Monaco HCL Editor**:
  - Tabbed `@monaco-editor/react` editor showing all generated module files (`main.tf`, `key_pair.tf`, `security_group.tf`, `ec2.tf`, `variables.tf`, `outputs.tf`, `versions.tf`, `install-nginx.sh`, `README.md`).
  - Preserves manual HCL edits with conflict detection (`Compare` / `Accept Generated`), copy, single-file download, and collapsible/resizable height.
- **Generate Module Folder Modal (`ModuleFolderPreviewModal.tsx`)**: Previews the complete `modules/<slug>/` directory tree, shows security readiness checks (no private keys, parameterized AMI, SSH CIDR status), downloads a standalone module ZIP, and jumps directly to environment composition.

### 3. Environment Composer & Multi-Environment Reuse
- Compose reusable modules inside isolated **DEV**, **STAGING**, and **PRODUCTION** environment root modules (`ModuleEnvironmentComposer.tsx`).
- Dynamically renders variable input forms by parsing each module's generated `variables.tf` (`parseVariablesTf`).
- Smart environment-scoped call names (`dev_infra_app`, `staging_infra_app`, `prod_infra_app`).
- **Cross-Module Output Wiring**: Dropdown wiring from upstream `outputs.tf` (with type compatibility checks and cycle detection), plus a one-click **Auto-Wire Outputs** banner for `vpc_id` and `subnet_id` when a VPC module is present.
- Environment switcher strip showing isolated state keys (`environments/<env>/terraform.tfstate`) and live root HCL previews (`main.tf`, `providers.tf`, `variables.tf`, `terraform.tfvars`, `outputs.tf`, `backend.tf`).

### 4. Terraform Code Studio & Project Tree Export
- Full-screen Monaco HCL viewer (`TerraformCodeView.tsx`) for the active environment's generated Terraform configuration, with search, copy, manual override conflict protection, and side-by-side comparison.
- **Project Tree** tab in Module Studio previews and exports the complete repository structure as a ZIP archive via `JSZip`.

### 5. Git Branch Safety, RBAC & GitHub OAuth Integration
- Local branch snapshot management with deterministic workspace content hashing (`git-manager.ts`) to detect uncommitted changes before switching branches (`BranchSwitchModal.tsx`).
- Environment-to-branch mapping alerts (e.g., warning when viewing `main` while editing `dev`).
- Role-based permission checks (`Viewer`, `Designer`, `Operator`, `Approver`, `Admin`) enforced across editing, approvals, and governance controls.
- Real **GitHub OAuth 2.0** backend integration (`server.ts`, `server/gitProvider.ts`, `server/oauthHelpers.ts`) with CSRF state nonces, `HttpOnly`/`SameSite=None` session cookies, repository listing, branch listing, and branch creation. Falls back cleanly to local demo mode when OAuth secrets are not configured.

### 6. Workspace Views & Staged Roadmap
- **Active Views**: Overview Dashboard, Projects & Environments management, Visual Designer, Module Studio, Resource Library, Terraform Code, and Settings (theme toggle, role switcher, workspace save/reload/reset).
- **Staged Phase 2–4 Placeholders (`RoadmapModulesView.tsx`)**: Cloud Connections, Infrastructure Discovery, Execution History, State Management, Drift Detection, Cost Estimation, Security & Policies, Team & Access, and Audit Logs are clearly labeled as staged and do not fabricate live cloud executions.

---

## Generated Terraform Structure

When building the **EC2 Application Component (`ec2-app`)** and reusing it across environments, the exported ZIP archive produces:

```text
terraform-project/
├── modules/
│   └── ec2-app/
│       ├── main.tf              # Overview or default VPC data lookups
│       ├── key_pair.tf          # aws_key_pair.my_key (public_key = var.public_key)
│       ├── security_group.tf    # aws_security_group + SSH/HTTP ingress & egress rules
│       ├── ec2.tf               # aws_instance.my_instance with count, root_block_device & user_data
│       ├── variables.tf         # Typed variables (no fake AMI ID or default 0.0.0.0/0 SSH)
│       ├── outputs.tf           # instance_ids, private_ips, security_group_id, key_pair_name
│       ├── versions.tf          # Terraform >= 1.9.0 and hashicorp/aws ~> 5.70
│       ├── install-nginx.sh     # Editable nginx bootstrap script
│       └── README.md            # Generated input/output documentation
├── environments/
│   ├── dev/
│   │   ├── main.tf              # module "dev_infra_app" { source = "../../modules/ec2-app" ... }
│   │   ├── providers.tf         # AWS provider & default_tags
│   │   ├── variables.tf         # Root inputs (including unresolved required/sensitive vars)
│   │   ├── terraform.tfvars     # Environment-specific values
│   │   ├── outputs.tf           # Aggregated module outputs
│   │   └── backend.tf           # Isolated state backend config
│   ├── staging/                 # module "staging_infra_app" ...
│   └── production/              # module "prod_infra_app" ...
└── README.md
```

---

## Architecture & Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons |
| **Visual Canvas** | `@xyflow/react` (React Flow) |
| **Code Editor** | `@monaco-editor/react` |
| **State Management** | Zustand with debounced `localStorage` persistence |
| **Validation** | Zod schemas + custom IPv4 CIDR, dependency-cycle, and security rules |
| **Export** | `JSZip` (client-side module and full-project ZIP generation) |
| **Backend Server** | Express 4 (`server.ts` via `tsx`) serving Vite middlewares in dev and GitHub OAuth/API proxy routes |
| **Testing** | Node.js built-in test runner (`node:test` + `node:assert/strict`) via `tsx` |

---

## Project Structure

```text
├── server.ts                          # Express entry point, Vite middleware, GitHub OAuth & Git API routes
├── server/
│   ├── gitProvider.ts                 # GitHub REST adapter for repos & branches
│   └── oauthHelpers.ts                # OAuth state/nonce management, session cookies, callback HTML
├── src/
│   ├── App.tsx                        # Main workspace shell and view routing
│   ├── index.css                      # Tailwind CSS v4 entry and theme variables
│   ├── store/
│   │   └── useStudioStore.ts          # Zustand store (projects, envs, canvas, modules, git, undo/redo)
│   ├── core/
│   │   ├── types.ts                   # Shared TypeScript domain interfaces
│   │   ├── aws-catalog.ts             # 11 MVP AWS canvas resource definitions & Zod validators
│   │   ├── auto-layout.ts             # Non-overlapping graph layout helper
│   │   ├── graph-validation.ts        # CIDR math, edge auto-wiring, cycle & reference validation
│   │   ├── hcl-generator.ts           # Visual canvas graph -> multi-file Terraform HCL generator
│   │   ├── component-templates.ts     # Component templates (ec2-app, vpc-network, rds-db, s3-storage) & search
│   │   ├── module-resource-schema.ts  # Module inspector fields, validation, and HCL resource renderer
│   │   ├── module-hcl.ts              # Split-file module/env HCL generators, parsers & export tree builder
│   │   ├── module-seed.ts             # 7 pre-seeded reusable legacy modules
│   │   ├── git-manager.ts             # Branch validation, content hashing, mapping checks & RBAC permissions
│   │   ├── network-resilience.ts      # Backoff and auth response helpers
│   │   ├── seed-data.ts               # Demo projects and AWS environments
│   │   └── *.test.ts                  # Unit test suites (32 tests)
│   └── components/
│       ├── common/ErrorBoundary.tsx   # Crash isolation boundary for canvas & Monaco editor
│       ├── designer/                  # VisualDesigner, CustomNodes, ResourcePalette, ResourceInspector
│       ├── icons/CloudIcons.tsx       # Cloud provider and AWS resource iconography
│       ├── layout/                    # Sidebar, TopBar, ProductionBanner, BranchSwitchModal
│       ├── modules/                   # ResourceModuleBuilder, ModuleResourceInspector,
│       │                              # ModuleFolderPreviewModal, ModuleEnvironmentComposer,
│       │                              # ModuleCreateDesigner, EnvironmentGovernancePanel
│       └── views/                     # OverviewDashboard, ProjectsView, ModuleStudioView,
│                                      # ResourceLibraryView, TerraformCodeView, SettingsView, RoadmapModulesView
├── .env.example                       # Environment variable template
├── metadata.json                      # Application metadata
└── package.json                       # Dependencies and npm scripts
```

---

## Backend API Endpoints

Defined in `server.ts`:

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/auth/url` | Generates GitHub OAuth authorization URL and sets CSRF state nonce cookie |
| `GET` | `/auth/callback` | Handles GitHub OAuth callback, validates state, exchanges code for token, stores `HttpOnly` session cookie |
| `GET` | `/api/auth/status` | Returns OAuth configuration status and current authenticated GitHub user summary |
| `POST` | `/api/auth/logout` | Clears the active OAuth session cookie |
| `GET` | `/api/git/repos` | Lists accessible GitHub repositories for the authenticated user |
| `GET` | `/api/git/branches` | Lists branches for a selected GitHub repository |
| `POST` | `/api/git/branches` | Creates a new branch in a selected GitHub repository |

---

## Environment Variables

Copy `.env.example` to `.env` for local configuration (never commit secrets):

```env
GEMINI_API_KEY="MY_GEMINI_API_KEY"
APP_URL="http://localhost:3000"

# Optional: Enable real GitHub repository & branch integration
GITHUB_CLIENT_ID=""
GITHUB_CLIENT_SECRET=""
```

---

## Getting Started & Scripts

```bash
# Install dependencies
npm install

# Start the development server (Express + Vite on port 3000)
npm run dev

# Run TypeScript type checking / lint
npm run lint

# Build the production frontend bundle
npm run build

# Run the production server
npm start
```

---

## Testing & Verification

Run all unit tests across `src/core/`:

```bash
npx tsx --test src/core/*.test.ts
```

Test suites cover:
- `component-templates.test.ts` — EC2 component template search, split-file folder generation, `existing_vpc` vs `default_vpc` switching, private key rejection, SSH `0.0.0.0/0` warning, variable/output auto-sync, and DEV/STAGING/PRODUCTION reuse.
- `module-hcl.test.ts` — Legacy 5-file module generation, `variables.tf` / `outputs.tf` parsing, environment backend isolation, circular dependency detection, branch validation, content hashing, and RBAC permissions.
- `module-resource-schema.test.ts` — Resource defaults, reference discovery, inspector sections, subnet CIDR validation, HCL rendering, and rename propagation.
- `hcl-generator.test.ts` — AWS catalog completeness, Zod validation, multi-file canvas HCL output, cycle detection, auto-layout, IPv4 CIDR helpers, and bidirectional edge wiring.
- `network-resilience.test.ts` — Exponential backoff calculation and auth status evaluation.

---

## Security Safeguards

- **No Private SSH Keys**: `aws_key_pair` blocks private key headers (`BEGIN ... PRIVATE KEY`) with validation errors and accepts only public key material or `var.public_key`.
- **No Hardcoded Fake AMI IDs**: The `ec2-app` component requires an explicit regional `var.ec2_ami_id` variable instead of shipping placeholder AMI literals.
- **No Silent Open SSH**: `ssh_allowed_cidrs` has no default value; setting port 22 ingress to `0.0.0.0/0` triggers a prominent warning in both the inspector and the module folder preview modal.
- **Protected OAuth Sessions**: GitHub OAuth tokens remain server-side behind `HttpOnly`, `Secure`, `SameSite=None` cookies with CSRF state validation and origin checks.
- **No Live Destructive Actions**: The app does not store cloud credentials or execute `terraform apply` / `terraform destroy`.

---

## Current Scope & Limitations

- **Local Persistence**: Workspace state (projects, environments, visual graphs, modules, and manual HCL overrides) is stored in browser `localStorage` as drafts unless exported as ZIP or connected to GitHub branches.
- **No Bundled Terraform CLI / Live AWS Execution**: The application generates, validates (client-side schema/reference checks), previews, and exports Terraform HCL. It does **not** run live `terraform fmt`, `terraform validate`, `terraform plan`, or `terraform apply` inside this container, and does not connect to live AWS accounts.
- **Provider Scope**: Visual designing and component module templates currently focus on AWS; Azure and GCP backend blocks are supported in `backend.tf` generation (`azurerm`, `gcs`), with full visual resource catalogs planned for later phases.
