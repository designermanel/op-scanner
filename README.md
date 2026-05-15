# OP Scanner — Backend

Servidor Node.js que hace scraping de Cardmarket y gestiona alertas.

## Deploy gratis en Railway (5 minutos)

1. Crea cuenta en https://railway.app
2. "New Project" → "Deploy from GitHub repo" (sube esta carpeta primero a un repo tuyo)
3. Railway detecta automáticamente el package.json y despliega

## Variables de entorno (opcionales)

- `RESEND_API_KEY` — para notificaciones por email (https://resend.com, plan gratuito 3000 emails/mes)
- `PORT` — Railway lo asigna automáticamente

## Endpoints

| Método | Ruta | Descripción |
|--------|------|-------------|
| GET | /api/health | Verificar que el servidor funciona |
| GET | /api/price?name=Zoro&code=OP01-001 | Precio de una carta en Cardmarket |
| POST | /api/alerts | Guardar alertas desde el frontend |
| GET | /api/alerts | Listar alertas guardadas |

## Desarrollo local

```bash
npm install
npm run dev
```

Servidor arranca en http://localhost:3000
