# Variables de entorno — dónde vive cada una

Regla: **ningún valor en el repo, en logs, en prompts ni en memorias de agentes**. `.env.example` sólo lista nombres. En local se usa `.env` (ignorado por git). Los valores los carga el Dueño en cada plataforma (OWNER_TODO); nunca se pegan en el chat.

Columnas: **S** = staging, **P** = producción. "Secreto" = sí → sólo en el gestor de secretos de la plataforma indicada.

| Variable | Secreto | Usada por | Dónde vive (S/P) | Notas |
|---|---|---|---|---|
| `NODE_ENV` | no | todos | lo fija cada plataforma | |
| `APP_ENV` | no | todos | Vercel / Railway / Trigger.dev env vars | `local` \| `staging` \| `production` |
| `LOG_LEVEL` | no | ops-api, worker | Railway / Trigger.dev | default `info` |
| `SENTRY_DSN` | no* | ops-api, worker, storefront, dashboard (server) | Railway / Trigger.dev / Vercel | *No es secreto pero no se commitea |
| `NEXT_PUBLIC_SENTRY_DSN` | no | storefront, dashboard (navegador) | Vercel | |
| `SUPABASE_URL` | no | storefront, dashboard, ops-api, worker | Vercel / Railway / Trigger.dev | |
| `SUPABASE_ANON_KEY` | no* | storefront (lecturas públicas) | Vercel | Protegido por RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **sí** | ops-api, worker, rutas server del storefront | Railway / Trigger.dev / Vercel (sin prefijo `NEXT_PUBLIC_`) | Bypassa RLS: nunca al navegador |
| `DATABASE_URL` | **sí** | ops-api, worker, migraciones CI | Railway / Trigger.dev / GitHub Actions (env `staging`/`production`) | Pooler de Supabase para apps; conexión directa para migraciones |
| `DATABASE_POOL_MAX` | no | ops-api, worker | Railway / Trigger.dev | default 5 |
| `TEST_DATABASE_URL` | no | tests de `@autonoma/db` | local / CI (service container) | Nunca apunta a staging ni prod |
| `ANTHROPIC_API_KEY` | **sí** | worker (AgentRunner), scripts de `ant apply` en CI | Trigger.dev / GitHub Actions | Una por workspace (staging/prod) |
| `AUTONOMA_ENV` | no | worker, scripts `@autonoma/agents` | Trigger.dev / local | `staging` \| `production`; prefijo de los recursos de Managed Agents (ADR-0006) |
| `AGENT_RUNTIME` | no | worker | Trigger.dev | `managed` \| `sdk` |
| `ANTHROPIC_WORKSPACE_ID` | no | worker, CI | Trigger.dev / GitHub Actions | |
| `ANTHROPIC_WEBHOOK_SIGNING_KEY` | **sí** | ops-api | Railway | ADR-0002 D2/D6 (el SDK la lee con este nombre) |
| `OPS_API_URL` | no | worker (runtime sdk), `agents:render`/`agents:provision` | Trigger.dev / local | URL base https de la Ops API; los agentes usan `<url>/mcp` |
| `OPS_API_TOKEN_SALT` | **sí** | ops-api; worker sólo con `AGENT_RUNTIME=sdk` (tokens efímeros); script `agents:provision` | Railway / Trigger.dev | Hash de tokens de agentes (≥ 32 caracteres) |
| `PORT` | no | ops-api | Railway la inyecta | |
| `MP_ACCESS_TOKEN` | **sí** | storefront (server), ops-api, worker | Vercel / Railway / Trigger.dev | Credenciales de prueba en S |
| `MP_WEBHOOK_SECRET` | **sí** | storefront (endpoint webhook) | Vercel | ADR-0003 M1 |
| `MP_PUBLIC_KEY` | no | storefront | Vercel | |
| `META_API_VERSION` | no | ops-api, worker | Railway / Trigger.dev | `v26.0` (ADR-0003 M2) |
| `META_SYSTEM_USER_TOKEN` | **sí** | ops-api, worker | Railway / Trigger.dev | |
| `META_AD_ACCOUNT_ID` | no | ops-api, worker | Railway / Trigger.dev | |
| `META_APP_ID` | no | ops-api | Railway | |
| `META_APP_SECRET` | **sí** | ops-api | Railway | appsecret_proof |
| `META_CAPI_TOKEN` | **sí** | storefront (server), worker | Vercel / Trigger.dev | |
| `RESEND_API_KEY` | **sí** | worker, storefront (server) | Trigger.dev / Vercel | |
| `RESEND_WEBHOOK_SECRET` | **sí** | storefront o ops-api (receptor) | Vercel / Railway | Firma Svix |
| `ARCA_CUIT` | no | worker | Trigger.dev | |
| `ARCA_CERT_PEM` / `ARCA_KEY_PEM` | **sí** | worker | Trigger.dev | Certificado WSAA; vencimiento vigilado por `token-health` |
| `ARCA_POINT_OF_SALE` | no | worker | Trigger.dev | |
| `ARCA_ENV` | no | worker | Trigger.dev | `homologacion` \| `produccion` |
| `GEMINI_API_KEY`, `OPENAI_API_KEY`, `FAL_KEY`, `HIGGSFIELD_KEY_ID`, `HIGGSFIELD_KEY_SECRET`, `ELEVENLABS_API_KEY` | **sí** | worker (render de medios) | Trigger.dev | Sólo los proveedores ✅ verificados se activan |
| `SERPAPI_KEY`, `GOOGLE_TRENDS_API_KEY`, `MELI_CLIENT_ID`, `MELI_CLIENT_SECRET` | **sí** | worker / ops-api (research) | Trigger.dev / Railway | Trends: ADR-0003 M11 |
| `TELEGRAM_BOT_TOKEN` | **sí** | worker, ops-api | Trigger.dev / Railway | Opcional |
| `TELEGRAM_CHAT_ID`, `OWNER_EMAIL` | no* | worker | Trigger.dev | Dato personal: no se loguea |
| `TRIGGER_SECRET_KEY` | **sí** | ops-api (webhook → `agent-session-finalize`), storefront (disparar tareas), CI deploy | Railway / Vercel / GitHub Actions | Clave distinta por entorno; en ops-api, una clave con nombre de acceso **Trigger only** |
| `TRIGGER_PROJECT_REF` | no | worker (`trigger.config.ts`), CI | GitHub Actions / local | |
| `WORKER_HEARTBEAT_URL` | no* | worker | Trigger.dev | Push URL del monitor de uptime |
| `VERCEL_TOKEN` | **sí** | CI (deploy) | GitHub Actions | |
| `VERCEL_GIT_COMMIT_SHA`, `VERCEL_ENV`, `RAILWAY_GIT_COMMIT_SHA` | no | `/health` | las inyecta la plataforma | |
