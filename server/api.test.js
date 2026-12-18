import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app, db } from './index.js';

const server = app.listen(0);
const port = server.address().port;
after(async () => { await new Promise(resolve => server.close(resolve)); await db.$disconnect(); });
async function request(path, method = 'GET', body, session) {
  const response = await fetch('http://127.0.0.1:' + port + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(session ? { Cookie: session } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return {
    status: response.status,
    data: await response.json(),
    session: response.headers.get('set-cookie')?.split(';')[0]
  };
}
const future = () => new Date(Date.now() + 86400000).toISOString();
const eventBody = (capacity = 1) => ({
  title: 'Встреча сообщества', description: 'Обсуждаем проекты и делимся опытом',
  location: 'Аудитория 1', startsAt: future(), capacity
});

test('authentication, ownership, capacity and registration lifecycle', async () => {
  const unique = Date.now() + '-' + Math.random().toString(36).slice(2);
  const createUser = (role) => request('/register', 'POST', {
    name: role, email: role + unique + '@example.test', password: 'password123'
  });
  const owner = await createUser('owner');
  const guest = await createUser('guest');
  const other = await createUser('other');
  assert.equal(owner.status, 201);
  assert.equal(guest.status, 201);
  assert.equal(other.status, 201);
  assert.equal((await createUser('owner')).status, 409);
  assert.equal((await request('/events', 'POST', eventBody())).status, 401);

  const created = await request('/events', 'POST', eventBody(), owner.session);
  assert.equal(created.status, 201);
  const id = created.data.id;
  assert.equal((await request('/events/' + id, 'PUT', eventBody(), guest.session)).status, 404);
  assert.equal((await request('/events/' + id + '/participants', 'GET', undefined, guest.session)).status, 404);
  assert.equal((await request('/events/' + id + '/register', 'POST', undefined, owner.session)).status, 400);
  assert.equal((await request('/events?\u0071=Встреча')).data.some(event => event.id === id), true);

  const path = '/events/' + id + '/register';
  assert.equal((await request(path, 'POST', undefined, guest.session)).status, 201);
  assert.equal((await request(path, 'POST', undefined, guest.session)).status, 409);
  assert.equal((await request(path, 'POST', undefined, other.session)).status, 409);
  assert.equal((await request('/events/' + id, 'PUT', eventBody(2), owner.session)).status, 200);
  assert.equal((await request(path, 'POST', undefined, other.session)).status, 201);
  const participants = await request('/events/' + id + '/participants', 'GET', undefined, owner.session);
  assert.equal(participants.data.length, 2);
  assert.deepEqual(Object.keys(participants.data[0]).sort(), ['email', 'id', 'name', 'registeredAt']);
  assert.equal((await request('/events/' + id, 'PUT', eventBody(1), owner.session)).status, 400);
  assert.equal((await request(path, 'DELETE', undefined, guest.session)).status, 200);
  assert.equal((await request(path, 'DELETE', undefined, guest.session)).status, 200);
  const catalog = await request('/events');
  assert.equal(catalog.data.find(event => event.id === id).count, 1);
  assert.equal((await request('/my-registrations', 'GET', undefined, guest.session)).data.length, 0);

  assert.equal((await request('/events/' + id + '/cancel', 'POST', undefined, owner.session)).status, 200);
  assert.equal((await request(path, 'POST', undefined, guest.session)).status, 404);
  assert.equal((await request('/events')).data.some(event => event.id === id), false);
  assert.equal((await request('/my-events', 'GET', undefined, owner.session)).data.find(event => event.id === id).canceled, true);
  const simultaneous = await request('/events', 'POST', eventBody(1), owner.session);
  const simultaneousPath = '/events/' + simultaneous.data.id + '/register';
  const results = await Promise.all([
    request(simultaneousPath, 'POST', undefined, guest.session),
    request(simultaneousPath, 'POST', undefined, other.session)
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409]);
  assert.equal((await request('/events')).data.find(event => event.id === simultaneous.data.id).count, 1);
  assert.equal((await request('/logout', 'POST', undefined, guest.session)).status, 200);
  assert.equal((await request('/my-events', 'GET', undefined, guest.session)).status, 401);
});
