# Cómo se está creando el servidor (DigitalOcean + Docker + Caddy)

Documentación del servidor real de `guia-local-agnostico`. **No contiene secretos**
(las claves viven solo en `.env.production` del servidor y en GitHub Secrets).

## 1. Droplet actual

| Dato | Valor |
|---|---|
| Nombre | `guia-local-agnostico` |
| Proveedor | DigitalOcean |
| Proyecto | `guia-local-agnostico` |
| Región | New York · NYC2 |
| Imagen | Ubuntu 24.04 LTS x86_64 |
| Plan | Bundled · Basic · Regular SSD |
| Recursos | 2 vCPU · 4 GB RAM · 80 GB disco · 4 TB transferencia |
| Costo | **$24 USD/mes** ($0.036/hora; se cobra por hora si se destruye antes) |
| IPv4 pública | `107.170.20.231` |
| URL temporal | **https://107.170.20.231.sslip.io** (HTTPS con Caddy vía `sslip.io`) |
| Acceso | `ssh root@107.170.20.231` con la SSH Key `mac-joseluis` |

> `sslip.io` resuelve `107.170.20.231.sslip.io` a la IP del Droplet sin comprar dominio.
> Cuando exista dominio propio: cambiar `DOMAIN` y `CORS_ORIGINS` en `.env.production`,
> apuntar el registro `A` a la IP y ejecutar `./scripts/deploy.sh`.

## 2. Estructura en el servidor

```text
/root/guia-local-agnostico/        # repo clonado de GitHub (rama main)
  docker-compose.prod.yml
  Caddyfile
  .env.production                  # secretos reales (chmod 600, no versionado)
  searxng/settings.yml             # secret_key aleatorio de producción
  scripts/deploy.sh
  scripts/backup.sh
  backups/                         # dumps de PostgreSQL
```

Contenedores que corren en producción:

```text
Internet :80 / :443
        │
        ▼
  caddy (caddy:2-alpine) ── HTTPS automático (Let's Encrypt) + SSE sin buffering
        │  red interna Docker
        ▼
  app (ghcr.io/jlmejia21/guia-local-agnostico:latest) :8000
        ├── db       (pgvector/pgvector:pg16) :5432   volumen pgdata
        ├── searxng  (searxng/searxng:latest) :8080
        └── api.deepseek.com (salida HTTPS)
```

Volúmenes: `pgdata`, `fastembed_cache`, `caddy_data`, `caddy_config`.
Solo **Caddy** publica puertos (`80`, `443`); `app`, `db` y `searxng` quedan en la red interna.

## 3. Pasos ejecutados en el Droplet

### 3.1 Paquetes y Docker

```bash
apt-get update
apt-get install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker
docker --version          # Docker 29.x
docker compose version    # Docker Compose v5.x
```

### 3.2 Firewall (UFW)

```bash
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable
```

Resultado: solo `22`, `80` y `443` abiertos.

### 3.3 Clonar el repo

```bash
git clone https://github.com/jlmejia21/guia-local-agnostico.git /root/guia-local-agnostico
cd /root/guia-local-agnostico
chmod +x scripts/*.sh
```

### 3.4 `.env.production` (creado en el servidor, `chmod 600`)

Variables definidas (valores sensibles omitidos):

```env
DOMAIN=107.170.20.231.sslip.io
PORT=8000
POSTGRES_USER=guia
POSTGRES_PASSWORD=<aleatorio>
POSTGRES_DB=guia_local
DATABASE_URL=postgresql+psycopg://guia:<aleatorio>@db:5432/guia_local
AUTH_SECRET=<aleatorio>
LLM_BASE_URL=https://api.deepseek.com
LLM_API_KEY=<tu API key de DeepSeek>
LLM_MODEL=deepseek-flash
LLM_TIMEOUT_SECONDS=120
AGENT_NAME=guia-local
SEARXNG_URL=http://searxng:8080
WEB_SEARCH_MAX_RESULTS=5
WEB_SEARCH_DDG_FALLBACK=true
EMBEDDINGS_MODEL=sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2
EMBEDDINGS_CACHE_DIR=/app/data/fastembed
RAG_TOP_K=6
CORS_ORIGINS=https://107.170.20.231.sslip.io
APP_IMAGE=ghcr.io/jlmejia21/guia-local-agnostico:latest
```

También se cambió `secret_key` en `searxng/settings.yml` por uno aleatorio.

### 3.5 Deploy

```bash
cd /root/guia-local-agnostico
./scripts/deploy.sh
```

`deploy.sh`:
1. Si `APP_IMAGE` está definido, hace `docker compose pull app` (imagen pública de GHCR).
   Si no, construye la imagen en el servidor con `docker compose build app`.
2. Levanta `db` y `searxng`.
3. Espera a que `guia-local-agnostico-db` esté `healthy`.
4. Aplica migraciones: `alembic upgrade head` (4 migraciones: users, conversations/messages,
   pgvector/documents, itineraries).
5. Levanta `app` y `caddy`.
6. Al arrancar, la app indexa `guia-local-lima.pdf` en segundo plano
   (7 páginas → 15 chunks; el modelo de embeddings se cachea en el volumen `fastembed_cache`).

## 4. CI/CD (GitHub Actions)

Workflows en `.github/workflows/`:

- `ci.yml`: frontend (lint + build), backend (pytest) y docker (config + build).
- `deploy.yml`: al hacer push a `main`:
  1. Corre CI.
  2. Construye la imagen y la publica en GHCR (`:latest` y `:<sha>`).
  3. Entra por SSH al Droplet, hace `git pull --ff-only` y ejecuta `./scripts/deploy.sh`.

GitHub Secrets configurados en `jlmejia21/guia-local-agnostico`:

| Secret | Valor conceptual |
|---|---|
| `VPS_HOST` | IP del Droplet (`107.170.20.231`) |
| `VPS_USER` | `root` |
| `VPS_APP_DIR` | `/root/guia-local-agnostico` |
| `VPS_PORT` | `22` |
| `VPS_SSH_KEY` | clave privada SSH correspondiente a `mac-joseluis` |

El paquete GHCR `ghcr.io/jlmejia21/guia-local-agnostico` es público (el `docker pull` funciona
sin login desde el Droplet).

## 5. Backups

- `scripts/backup.sh` hace `pg_dump` comprimido en `backups/guia_local_<fecha>.sql.gz`
  y conserva 14 días.
- Cron diario a las 03:00 (hora del servidor):

```cron
0 3 * * * cd /root/guia-local-agnostico && ./scripts/backup.sh >> backups/backup.log 2>&1
```

- Restaurar un backup:

```bash
cd /root/guia-local-agnostico
gunzip -c backups/guia_local_AAAAAMMDD_HHMMSS.sql.gz | \
  docker compose --env-file .env.production -f docker-compose.prod.yml exec -T db \
  psql -U guia -d guia_local
```

## 6. Operación diaria

```bash
cd /root/guia-local-agnostico
COMPOSE="docker compose --env-file .env.production -f docker-compose.prod.yml"

$COMPOSE ps                       # estado de contenedores
$COMPOSE logs -f app caddy        # logs en vivo
$COMPOSE pull app && $COMPOSE up -d app   # actualizar solo la app
$COMPOSE run --rm app alembic upgrade head   # migraciones manuales
./scripts/backup.sh               # backup manual
curl https://107.170.20.231.sslip.io/api/health
```

## 7. Verificación realizada

- `https://107.170.20.231.sslip.io/api/health` →
  `{"status":"ok","database":"ok","step":"tools","agent":"guia-local","llmModel":"deepseek-flash","llmProvider":"DeepSeek","documents":1}`
- `https://107.170.20.231.sslip.io/` → `200 text/html` (SPA servida por Caddy → app).
- Contenedores: `app`, `caddy`, `db (healthy)`, `searxng` arriba.
- Backup manual probado: `backups/guia_local_20261222_145142.sql.gz` (~40 KB).
- Workflow **Deploy (GHCR + VPS)** ejecutado de punta a punta en verde.

## 8. Seguridad

- `backend/.env` y `.env.production` están en `.gitignore`; nunca se versionan.
- `.env.production` en el servidor con permisos `600`.
- Firewall: solo 22/80/443; PostgreSQL y SearXNG no tienen puertos publicados.
- Contraseña de Postgres y `AUTH_SECRET` generados aleatoriamente en el servidor.
- La API key de DeepSeek solo existe en `backend/.env` (local) y `.env.production` (servidor)
  y en el secreto cifrado de GitHub si se usa en CI. Si se filtra, rotarla en DeepSeek y
  actualizar `.env.production` + `./scripts/deploy.sh`.
- HTTPS automático con Caddy (Let's Encrypt).


## 9. Variables de entorno de producción (`.env.production`)

Ubicación en el Droplet: `/root/guia-local-agnostico/.env.production` (chmod 600, fuera de git).
Los secretos nunca se muestran en la UI ni en logs.

| Grupo | Variables | Significado |
|---|---|---|
| Red | `DOMAIN`, `PORT=8000`, `APP_IMAGE`, `CORS_ORIGINS` | Dominio para Caddy/HTTPS, puerto interno de FastAPI, imagen GHCR a desplegar y orígenes CORS permitidos |
| Base de datos | `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL` | Credenciales del contenedor `db` (pgvector) y cadena de conexión SQLAlchemy usando el host interno `db:5432` |
| Auth | `AUTH_SECRET`, `AUTH_TOKEN_TTL_HOURS=168` | Firma de JWT HS256 (scrypt para contraseñas) y duración de sesión (7 días) |
| Modelo | `LLM_BASE_URL=https://api.deepseek.com`, `LLM_API_KEY`, `LLM_MODEL=deepseek-flash`, `LLM_TIMEOUT_SECONDS=120`, `AGENT_NAME` | Endpoint OpenAI-compatible, API key de DeepSeek, modelo, timeout y nombre del agente |
| Búsqueda web / RAG | `SEARXNG_URL=http://searxng:8080`, `WEB_SEARCH_MAX_RESULTS=5`, `WEB_SEARCH_DDG_FALLBACK=true`, `EMBEDDINGS_MODEL`, `EMBEDDINGS_CACHE_DIR=/app/data/fastembed`, `RAG_TOP_K=6`, `RAG_CHUNK_CHARS=900`, `RAG_CHUNK_OVERLAP=150` | SearXNG interno y respaldo DuckDuckGo; modelo/caché de embeddings ONNX y parámetros de chunks |
| Guardrails | `MAX_TOKENS_*`, `MAX_HISTORY_CHARS=16000`, `MAX_OUTPUT_CHARS=8000`, `MAX_TOOL_RESULT_CHARS=3500`, `RATE_LIMIT_CHAT_PER_MINUTE=12`, `RATE_LIMIT_AUTH_PER_MINUTE=10`, `RATE_LIMIT_BACKEND=postgres`, `GUARDRAIL_METRICS_BACKEND=postgres` | Límites por agente/contexto/tools, rate limit por usuario/IP y persistencia en PostgreSQL (`rate_limit_hits`, `guardrail_counters`, migración 0006) |

GitHub Actions guarda aparte sus secrets (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_APP_DIR`, `VPS_PORT`).
