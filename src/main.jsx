import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import './extra.css';

async function api(path, options = {}) {
  const response = await fetch('/api' + path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Ошибка запроса');
  return data;
}
const newEvent = () => ({ title: '', description: '', location: '', startsAt: '', capacity: 20 });
const localInputDate = date => {
  const value = new Date(date);
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const formatDate = date => new Date(date).toLocaleString('ru-RU', { dateStyle: 'long', timeStyle: 'short' });

function App() {
  const [user, setUser] = useState(null);
  const [events, setEvents] = useState([]);
  const [owned, setOwned] = useState([]);
  const [joined, setJoined] = useState([]);
  const [tab, setTab] = useState('catalog');
  const [authMode, setAuthMode] = useState('login');
  const [eventForm, setEventForm] = useState(newEvent);
  const [editing, setEditing] = useState(null);
  const [participants, setParticipants] = useState(null);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function refresh(query = search) {
    const [me, catalog] = await Promise.all([api('/me'), api('/events' + (query.trim() ? '?q=' + encodeURIComponent(query.trim()) : ''))]);
    setUser(me);
    setEvents(catalog);
    if (me) {
      const [myEvents, myRegistrations] = await Promise.all([api('/my-events'), api('/my-registrations')]);
      setOwned(myEvents);
      setJoined(myRegistrations);
    } else {
      setOwned([]);
      setJoined([]);
      if (tab === 'owned' || tab === 'joined') setTab('catalog');
    }
  }
  useEffect(() => { refresh('').catch(error => setNotice(error.message)); }, []);

  async function run(action) {
    setBusy(true);
    setNotice('');
    try { await action(); await refresh(); }
    catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }
  function sign(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    run(async () => {
      await api('/' + authMode, { method: 'POST', body: JSON.stringify(fields) });
      setTab('catalog');
    });
  }
  function save(event) {
    event.preventDefault();
    run(async () => {
      await api(editing ? '/events/' + editing : '/events', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({ ...eventForm, startsAt: new Date(eventForm.startsAt).toISOString() })
      });
      setEventForm(newEvent());
      setEditing(null);
      setTab('owned');
    });
  }
  function showParticipants(event) {
    run(async () => {
      const list = await api('/events/' + event.id + '/participants');
      setParticipants({ title: event.title, list });
    });
  }
  const visible = tab === 'owned' ? owned : tab === 'joined' ? joined : events;
  const heading = { catalog: 'Найдите событие для себя', joined: 'Мои регистрации', owned: 'Мои мероприятия', auth: 'Личный кабинет' };
  return <div className="app">
    <header className="site-header">
      <a className="brand" href="/" onClick={event => { event.preventDefault(); setTab('catalog'); }}>◉ <span>Место встречи</span></a>
      <nav aria-label="Основная навигация">
        <button className={tab === 'catalog' ? 'active' : ''} onClick={() => setTab('catalog')}>Афиша</button>
        {user && <>
          <button className={tab === 'joined' ? 'active' : ''} onClick={() => setTab('joined')}>Мои записи</button>
          <button className={tab === 'owned' ? 'active' : ''} onClick={() => setTab('owned')}>Организатору</button>
        </>}
      </nav>
      <div className="account">{user ? <>
        <span className="username">{user.name}</span>
        <button onClick={() => run(() => api('/logout', { method: 'POST' }))} disabled={busy}>Выйти</button>
      </> : <button onClick={() => setTab('auth')}>Войти</button>}</div>
    </header>
    <main>
      <section className="intro">
        <div className="eyebrow">Встречайтесь и открывайте новое</div>
        <h1>{heading[tab]}</h1>
        <p>Публикуйте встречи, приглашайте участников и записывайтесь на интересные события.</p>
        {tab === 'catalog' && user && <button className="primary" onClick={() => setTab('owned')}>Создать мероприятие</button>}
      </section>
      {notice && <div className="notice" role="alert">{notice}<button aria-label="Закрыть сообщение" onClick={() => setNotice('')}>×</button></div>}

      {tab === 'auth' && <section className="panel auth">
        <h2>{authMode === 'login' ? 'Вход' : 'Регистрация'}</h2>
        <form onSubmit={sign}>
          {authMode === 'register' && <label>Имя<input name="name" autoComplete="name" required minLength="2" maxLength="100" /></label>}
          <label>Почта<input name="email" type="email" autoComplete="email" required /></label>
          <label>Пароль<input name="password" type="password" autoComplete={authMode === 'login' ? 'current-password' : 'new-password'} minLength="8" maxLength="128" required /></label>
          <button className="primary" disabled={busy}>{authMode === 'login' ? 'Войти' : 'Создать аккаунт'}</button>
        </form>
        <button className="text" onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}>
          {authMode === 'login' ? 'Нет аккаунта? Зарегистрироваться' : 'Уже есть аккаунт? Войти'}
        </button>
      </section>}

      {tab === 'owned' && <section className="panel editor">
        <h2>{editing ? 'Редактировать мероприятие' : 'Новое мероприятие'}</h2>
        <form onSubmit={save}>
          <label>Название<input value={eventForm.title} onChange={event => setEventForm({ ...eventForm, title: event.target.value })} minLength="3" maxLength="120" required /></label>
          <label>Описание<textarea value={eventForm.description} onChange={event => setEventForm({ ...eventForm, description: event.target.value })} minLength="10" maxLength="5000" required /></label>
          <div className="grid">
            <label>Место<input value={eventForm.location} onChange={event => setEventForm({ ...eventForm, location: event.target.value })} maxLength="200" required /></label>
            <label>Дата и время<input type="datetime-local" value={eventForm.startsAt} min={localInputDate(new Date())} onChange={event => setEventForm({ ...eventForm, startsAt: event.target.value })} required /></label>
            <label>Количество мест<input type="number" min="1" max="100000" value={eventForm.capacity} onChange={event => setEventForm({ ...eventForm, capacity: Number(event.target.value) })} required /></label>
          </div>
          <div className="actions"><button className="primary" disabled={busy}>Сохранить</button>
            {editing && <button type="button" onClick={() => { setEditing(null); setEventForm(newEvent()); }}>Отменить редактирование</button>}
          </div>
        </form>
      </section>}

      {tab !== 'auth' && <>
        <div className="section-title"><h2>{tab === 'catalog' ? 'Ближайшие события' : tab === 'joined' ? 'Вы зарегистрированы' : 'Созданные вами'}</h2><span>{visible.length} событий</span></div>
        {tab === 'catalog' && <form className="search" onSubmit={event => { event.preventDefault(); run(() => refresh(search)); }}>
          <label className="sr-only" htmlFor="event-search">Поиск по названию или месту</label>
          <input id="event-search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Название или место" maxLength="100" />
          <button disabled={busy}>Найти</button>
          {search && <button type="button" onClick={() => { setSearch(''); run(() => refresh('')); }}>Сбросить</button>}
        </form>}
        <div className="cards">{visible.map(event => <article className="card" key={event.id}>
          <div className="date">{formatDate(event.startsAt)}</div>
          <h3>{event.title}</h3>
          <p>{event.description}</p>
          <div className="meta"><span>⌖ {event.location}</span><span>{event.count} / {event.capacity} мест</span></div>
          {event.canceled && <strong className="badge">Отменено</strong>}
          <div className="actions">
            {tab === 'catalog' && user && event.ownerId !== user.id && <button disabled={busy || (!event.registered && event.count >= event.capacity)}
              onClick={() => run(() => api('/events/' + event.id + '/register', { method: event.registered ? 'DELETE' : 'POST' }))}>
              {event.registered ? 'Отменить запись' : event.count >= event.capacity ? 'Мест нет' : 'Записаться'}
            </button>}
            {tab === 'catalog' && !user && <button onClick={() => setTab('auth')}>Войти для записи</button>}
            {tab === 'joined' && !event.canceled && new Date(event.startsAt) > new Date() && <button disabled={busy} onClick={() => run(() => api('/events/' + event.id + '/register', { method: 'DELETE' }))}>Отменить запись</button>}
            {tab === 'owned' && <>
              {!event.canceled && new Date(event.startsAt) > new Date() && <button onClick={() => {
                setEditing(event.id);
                setEventForm({ title: event.title, description: event.description, location: event.location, capacity: event.capacity, startsAt: localInputDate(event.startsAt) });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}>Изменить</button>}
              <button onClick={() => showParticipants(event)} disabled={busy}>Участники</button>
              {!event.canceled && <button onClick={() => run(() => api('/events/' + event.id + '/cancel', { method: 'POST' }))} disabled={busy}>Отменить событие</button>}
            </>}
          </div>
        </article>)}</div>
        {!visible.length && <div className="empty">Пока здесь нет мероприятий.</div>}
      </>}
      {participants && <div className="overlay" onClick={() => setParticipants(null)}>
        <section className="panel modal" role="dialog" aria-modal="true" aria-label={'Участники: ' + participants.title} onClick={event => event.stopPropagation()}>
          <button className="close" aria-label="Закрыть список участников" onClick={() => setParticipants(null)}>×</button>
          <h2>Участники: {participants.title}</h2>
          {participants.list.length ? <ul>{participants.list.map(person => <li key={person.id}>{person.name} · {person.email}</li>)}</ul> : <p>Пока никто не записался.</p>}
        </section>
      </div>}
    </main>
    <footer>Место встречи · учебный проект</footer>
  </div>;
}
createRoot(document.getElementById('root')).render(<App />);
