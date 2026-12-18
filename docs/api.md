# HTTP API

Все ответы JSON. Сессия передаётся HttpOnly cookie `session`. Клиент отправляет `credentials: include`.

| Метод | Путь | Назначение |
| --- | --- | --- |
| POST | `/api/register` | Регистрация: `name`, `email`, `password` |
| POST | `/api/login` | Вход: `email`, `password` |
| POST | `/api/logout` | Выход |
| GET | `/api/me` | Текущий пользователь или `null` |
| GET | `/api/events?q=...` | Ближайшие события; поиск по названию и месту |
| GET | `/api/my-events` | События организатора |
| GET | `/api/my-registrations` | Записи пользователя |
| POST | `/api/events` | Создать событие |
| PUT | `/api/events/:id` | Изменить своё событие |
| POST | `/api/events/:id/cancel` | Отменить своё событие |
| GET | `/api/events/:id/participants` | Список участников своего события |
| POST | `/api/events/:id/register` | Записаться |
| DELETE | `/api/events/:id/register` | Отменить запись |

Поля события: `title` (3–120), `description` (10–5000), `location` (1–200), `startsAt` (дата в будущем, ISO 8601), `capacity` (целое 1–100000). Ответы афиши дополнены `count` и `registered`. Ошибки содержат `error` и статус 400/401/404/409; неожиданная ошибка — 500.

Вместимость хранится в `seatsTaken` и изменяется в транзакции одновременно с записью. Повторную запись останавливает уникальная пара `eventId, userId`. Доступ к управлению и списку участников проверяется на сервере по `ownerId`.
