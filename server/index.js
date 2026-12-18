import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import { randomBytes, createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();
const app = express();
const dist = join(process.cwd(), 'dist');
const sessionId = token => createHash('sha256').update(token).digest('hex');
const userView = user => user && ({ id: user.id, name: user.name, email: user.email });
const handler = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const requireUser = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Войдите в аккаунт' });
const eventDetails = (event, user) => {
  const { _count, registrations, ...fields } = event;
  return { ...fields, count: _count.registrations, registered: registrations.some(item => item.userId === user?.id) };
};
const eventInclude = { _count: { select: { registrations: true } }, registrations: { select: { userId: true } } };

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', credentials: true }));
app.use(handler(async (req, _res, next) => {
  const token = req.cookies.session;
  if (token) {
    const session = await db.session.findUnique({ where: { id: sessionId(token) }, include: { user: true } });
    if (session?.expiresAt > new Date()) req.user = session.user;
  }
  next();
}));

async function signIn(res, user) {
  const token = randomBytes(32).toString('hex');
  await db.session.create({ data: { id: sessionId(token), userId: user.id, expiresAt: new Date(Date.now() + 7 * 86400000) } });
  res.cookie('session', token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 7 * 86400000, path: '/' });
}

app.post('/api/register', handler(async (req, res) => {
  const name = String(req.body?.name ?? '').trim();
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (name.length < 2 || name.length > 100 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Укажите имя, корректную почту и пароль от 8 до 128 символов' });
  }
  try {
    const user = await db.user.create({ data: { name, email, passwordHash: await bcrypt.hash(password, 12) } });
    await signIn(res, user);
    res.status(201).json(userView(user));
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ error: 'Эта почта уже зарегистрирована' });
    throw error;
  }
}));
app.post('/api/login', handler(async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const user = await db.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(String(req.body?.password ?? ''), user.passwordHash))) {
    return res.status(401).json({ error: 'Неверная почта или пароль' });
  }
  await signIn(res, user);
  res.json(userView(user));
}));
app.post('/api/logout', handler(async (req, res) => {
  if (req.cookies.session) await db.session.deleteMany({ where: { id: sessionId(req.cookies.session) } });
  res.clearCookie('session', { path: '/' }).json({ ok: true });
}));
app.get('/api/me', (req, res) => res.json(userView(req.user) || null));

app.get('/api/events', handler(async (req, res) => {
  const search = String(req.query.q ?? '').trim().slice(0, 100);
  const events = await db.event.findMany({
    where: {
      canceled: false, startsAt: { gt: new Date() },
      ...(search ? { OR: [{ title: { contains: search } }, { location: { contains: search } }] } : {})
    },
    include: eventInclude, orderBy: { startsAt: 'asc' }
  });
  res.json(events.map(event => eventDetails(event, req.user)));
}));
app.get('/api/my-events', requireUser, handler(async (req, res) => {
  const events = await db.event.findMany({ where: { ownerId: req.user.id }, include: eventInclude, orderBy: { startsAt: 'asc' } });
  res.json(events.map(event => eventDetails(event, req.user)));
}));
app.get('/api/my-registrations', requireUser, handler(async (req, res) => {
  const rows = await db.registration.findMany({ where: { userId: req.user.id }, include: { event: { include: eventInclude } }, orderBy: { createdAt: 'desc' } });
  res.json(rows.map(row => eventDetails(row.event, req.user)));
}));

function parseEvent(body) {
  const title = String(body?.title ?? '').trim();
  const description = String(body?.description ?? '').trim();
  const location = String(body?.location ?? '').trim();
  const capacity = Number(body?.capacity);
  const startsAt = new Date(body?.startsAt);
  if (title.length < 3 || title.length > 120 || description.length < 10 || description.length > 5000 ||
      !location || location.length > 200 || !Number.isInteger(capacity) || capacity < 1 || capacity > 100000 ||
      !Number.isFinite(startsAt.getTime()) || startsAt <= new Date()) return null;
  return { title, description, location, capacity, startsAt };
}
app.post('/api/events', requireUser, handler(async (req, res) => {
  const event = parseEvent(req.body);
  if (!event) return res.status(400).json({ error: 'Проверьте название, описание, место, дату и число мест' });
  res.status(201).json(await db.event.create({ data: { ...event, ownerId: req.user.id } }));
}));
app.put('/api/events/:id', requireUser, handler(async (req, res) => {
  const current = await db.event.findUnique({ where: { id: req.params.id }, include: { _count: { select: { registrations: true } } } });
  if (!current || current.ownerId !== req.user.id) return res.status(404).json({ error: 'Мероприятие не найдено' });
  if (current.canceled || current.startsAt <= new Date()) return res.status(409).json({ error: 'Это мероприятие уже закрыто' });
  const event = parseEvent(req.body);
  if (!event || event.capacity < current._count.registrations) return res.status(400).json({ error: 'Проверьте поля и число занятых мест' });
  const updated = await db.event.updateMany({ where: { id: current.id, seatsTaken: { lte: event.capacity }, canceled: false }, data: event });
  if (!updated.count) return res.status(409).json({ error: 'Число занятых мест изменилось. Повторите попытку' });
  res.json(await db.event.findUnique({ where: { id: current.id } }));
}));
app.post('/api/events/:id/cancel', requireUser, handler(async (req, res) => {
  const current = await db.event.findUnique({ where: { id: req.params.id } });
  if (!current || current.ownerId !== req.user.id) return res.status(404).json({ error: 'Мероприятие не найдено' });
  res.json(await db.event.update({ where: { id: current.id }, data: { canceled: true } }));
}));
app.get('/api/events/:id/participants', requireUser, handler(async (req, res) => {
  const event = await db.event.findUnique({ where: { id: req.params.id } });
  if (!event || event.ownerId !== req.user.id) return res.status(404).json({ error: 'Мероприятие не найдено' });
  const rows = await db.registration.findMany({ where: { eventId: event.id }, include: { user: true }, orderBy: { createdAt: 'asc' } });
  res.json(rows.map(row => ({ ...userView(row.user), registeredAt: row.createdAt })));
}));
app.post('/api/events/:id/register', requireUser, handler(async (req, res) => {
  const event = await db.event.findUnique({ where: { id: req.params.id } });
  if (!event || event.canceled || event.startsAt <= new Date()) return res.status(404).json({ error: 'Недоступное мероприятие' });
  if (event.ownerId === req.user.id) return res.status(400).json({ error: 'Организатор не может записаться к себе' });
  try {
    const registration = await db.$transaction(async tx => {
      // SQLite serializes writes. This conditional update reserves exactly one seat.
      const reserved = await tx.$executeRaw`UPDATE "Event" SET "seatsTaken" = "seatsTaken" + 1
        WHERE "id" = ${event.id} AND "canceled" = 0 AND "seatsTaken" < "capacity"`;
      if (!reserved) throw Object.assign(new Error('Свободных мест нет'), { status: 409 });
      return tx.registration.create({ data: { eventId: event.id, userId: req.user.id } });
    });
    res.status(201).json(registration);
  } catch (error) {
    if (error.code === 'P2002') return res.status(409).json({ error: 'Вы уже зарегистрированы' });
    if (error.status === 409 || error.code === 'P2034') return res.status(409).json({ error: 'Мест нет или запись изменилась. Обновите страницу' });
    throw error;
  }
}));
app.delete('/api/events/:id/register', requireUser, handler(async (req, res) => {
  await db.$transaction(async tx => {
    const deleted = await tx.registration.deleteMany({ where: { eventId: req.params.id, userId: req.user.id } });
    if (deleted.count) await tx.event.update({ where: { id: req.params.id }, data: { seatsTaken: { decrement: 1 } } });
  });
  res.json({ ok: true });
}));

app.use(express.static(dist));
app.get(/^(?!\/api\/).*/, (_req, res) => {
  if (!existsSync(join(dist, 'index.html'))) return res.status(503).send('Build the frontend with npm run build');
  res.sendFile(join(dist, 'index.html'));
});
app.use((error, _req, res, _next) => {
  if (error instanceof SyntaxError && 'body' in error) return res.status(400).json({ error: 'Неверный формат JSON' });
  console.error(error);
  res.status(500).json({ error: 'Ошибка сервера' });
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  app.listen(Number(process.env.PORT) || 3001, () => console.log('API ready'));
}
export { app, db };
