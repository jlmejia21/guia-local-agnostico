# Guía Local — proyecto agnóstico

Proyecto nuevo y separado de `guia-local` (la versión con Azure Foundry/Entra).
Lo construimos **paso a paso**.

## Paso actual: login y crear cuenta ✅

En este paso hay **solo autenticación propia**:

- PostgreSQL con la tabla `users`.
- Backend FastAPI con `POST /api/auth/register`, `POST /api/auth/login` y `GET /api/me`.
- Contraseñas guardadas como hash **scrypt + sal aleatoria** (nunca en claro).
- Sesión con **JWT HS256** firmado con `AUTH_SECRET` y enviado como `Authorization: Bearer`.
- Frontend conectado: pantalla de **crear cuenta** e **iniciar sesión**, y cierre de sesión.

Todavía no hay conversaciones, agente ni tools (en los siguientes pasos).

> Puertos: el proyecto original `guia-local` puede estar usando 5173/8000.
> Este proyecto usa **5174** (Vite) y **8010** (FastAPI) para no chocar.

## Cómo levantarlo

Requisitos: Python 3.13 + `uv`, Node 22 + `pnpm`, Docker.

```bash
# 1) Dependencias (backend en .venv, frontend con pnpm)
make setup

# 2) Configuración del backend
cp backend/.env.example backend/.env
#    y cambia AUTH_SECRET por un secreto largo:
#    python3 -c "import secrets; print(secrets.token_urlsafe(48))"

# 3) PostgreSQL local en el puerto 5433
make db-up

# 4) Crear la tabla users
make migrate

# 5) Backend (terminal 1) -> http://127.0.0.1:8010
make backend

# 6) Frontend (terminal 2) -> http://localhost:5174
make frontend
```

Abre **http://localhost:5174**. Con el backend activo verás la pantalla de login:
crea una cuenta («Crea tu cuenta») y entra. Al recargar la página la sesión se mantiene
(el JWT está en `localStorage`); con «Cerrar sesión» se borra.

## Qué pasa por dentro

### Crear cuenta (`POST /api/auth/register`)

1. Se normaliza el email (minúsculas) y se valida su formato.
2. Si el email ya existe → `409`.
3. `hash_password` genera una sal aleatoria de 16 bytes y calcula `scrypt(password, salt)`.
   Se guarda `scrypt$n$r$p$sal$hash`, nunca la contraseña.
4. Se inserta el usuario en `users` y se devuelve `{ token, user }`.

### Iniciar sesión (`POST /api/auth/login`)

1. Se busca el usuario por email.
2. `verify_password` recalcula scrypt con la sal guardada y compara en tiempo constante.
3. Si no coincide → `401` con mensaje genérico (no revela si el email existe).
4. Si coincide, se actualiza `last_login_at` y se devuelve `{ token, user }`.

### Sesión (`GET /api/me`)

El frontend manda `Authorization: Bearer <token>`. FastAPI valida firma HS256, `exp`, `iat`
y `sub`; carga el usuario y lo devuelve. Sin token, caducado o manipulado → `401`.

### JWT

```
header:  {"alg": "HS256", "typ": "JWT"}
payload: {"sub": "<uuid del usuario>", "email": "...", "iat": ..., "exp": ...}
firma:   HMAC-SHA256(header.payload, AUTH_SECRET)
```

## Endpoints de este paso

| Método | Ruta | Body | Respuesta |
|---|---|---|---|
| `GET` | `/api/health` | — | `{"status":"ok","database":"ok","step":"auth"}` |
| `POST` | `/api/auth/register` | `{ email, password, displayName? }` | `201 { token, user }` |
| `POST` | `/api/auth/login` | `{ email, password }` | `200 { token, user }` |
| `GET` | `/api/me` | — (Bearer) | `200 user` · `401` |
| `GET` | `/api/conversations` | — (Bearer) | `[]` (placeholder del siguiente paso) |

Códigos esperados: `409` email repetido, `422` email inválido o contraseña < 8 caracteres,
`401` credenciales incorrectas o token inválido.

### Probar con curl

```bash
curl -X POST http://127.0.0.1:8010/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@guialocal.test","password":"secreto123","displayName":"Demo"}'

curl -X POST http://127.0.0.1:8010/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"demo@guialocal.test","password":"secreto123"}'

curl http://127.0.0.1:8010/api/me -H "Authorization: Bearer <token>"
```

## Estructura de este paso

```text
backend/
  app/
    config.py     # variables de entorno
    db.py         # engine + sesión SQLAlchemy
    models.py     # tabla users (por ahora solo User)
    auth.py       # scrypt, JWT y dependencia get_current_user
    main.py       # FastAPI: health, register, login, me
  migrations/     # Alembic (0001_users)
  requirements.txt
  .env.example
frontend/
  src/auth/auth.ts      # login/register/logout + token en localStorage
  src/pages/Chat.tsx    # pantalla de login/registro y manejo de sesión
docker-compose.yml      # PostgreSQL 16 (puerto 5433)
Makefile
```

## Siguientes pasos

1. ~~Frontend (interfaces)~~ ✅
2. ~~Backend: login y crear cuenta~~ ✅
3. Conversaciones + historial en PostgreSQL y SSE del chat
4. Agente agnóstico: loop de tool calling con API compatible con OpenAI
5. `file_search` (guía PDF con pgvector) y `web_search` (SearXNG)
6. Despliegue con Docker Compose
