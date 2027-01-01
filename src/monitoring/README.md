# Monitoring API

Set `MONITORING_API_TOKEN` in the backend environment to a randomly generated secret of at least 32 characters. Keep it on the server. If it is unset, monitoring requests are denied. Send it as `Authorization: Bearer <token>` over HTTPS. Do not put it in a browser bundle or a URL.

| Endpoint | Result |
| --- | --- |
| `GET /api/monitoring/health` | Server, PostgreSQL, Redis and OpenRouter checks. Returns 503 when a critical dependency is down. AI availability checks key/quota state without generating text. |
| `GET /api/monitoring/events?limit=50&level=warn` | Recent warning, error and fatal log metadata. Both parameters are optional. Limit is 1–200 and level is warn, error or fatal. |
| `GET /api/monitoring/alerts` | Current dependency failures and recent log-event alerts, with warning or critical severity. |

Health includes chat, insight and journal observations from actual AI requests in this process. A feature with no observation in the past 15 minutes is unknown. These observations do not run end-to-end feature tests and reset on restart.

Events read up to 512 KiB from each of the latest seven application log files. Raw messages, request bodies and stacks are not returned. File logging must be enabled and the files must be available on the instance. Alert evaluation uses up to 100 recent events within 15 minutes. These endpoints provide polling data; external notification delivery and centralized multi-instance aggregation require a monitoring platform.

The existing public `/api/health/db` and `/api/health/ai` routes remain available for compatibility.

## Local logging

Application code uses AppLogger from src/core/logging/app-logger. The shared structured sink writes to the console and daily local files. Errors and fatal events also go to error-YYYY-MM-DD.log. Monitoring APIs read local files and require MONITORING_API_TOKEN. Configure file retention separately.
