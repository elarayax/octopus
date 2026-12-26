const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Ejecuta el hook real con sustitutos de React y del puente Wails.
const source = fs.readFileSync(path.join(__dirname, '../src/hooks/useChat.js'), 'utf8')
  .replace(/^import .*;\r?$/gm, '')
  .replace('export function useChat', 'function useChat');

function createHook() {
  const events = new Map();
  const effects = [];
  const states = [];
  const refs = [];
  const calls = [];
  const notices = [];
  let stateIndex = 0;
  let refIndex = 0;
  let mounted = false;
  const context = {
    useState(initial) {
      const index = stateIndex++;
      if (!(index in states)) states[index] = initial;
      return [states[index], (next) => {
        states[index] = typeof next === 'function' ? next(states[index]) : next;
      }];
    },
    useRef(initial) {
      const index = refIndex++;
      return refs[index] || (refs[index] = { current: initial });
    },
    useEffect(fn) { if (!mounted) effects.push(fn); },
    useCallback(fn) { return fn; },
    EventsOn(name, fn) { events.set(name, fn); return () => events.delete(name); },
    GetChatHistory: async () => [{ id: 'old', text: 'historial' }],
    GetCurrentChannelCode: async () => 'ROOM01',
    ReactToMessage: async () => 'OK',
    SendMessage: async (...args) => { calls.push(args); return 'Enviado'; },
    SendImageFromDialog: async () => 'Enviado',
    nowUtc: () => '2026-01-01T00:00:00Z',
    console,
  };
  const hook = vm.runInNewContext(source + '\nuseChat;', context);
  const incoming = [];
  function render() {
    stateIndex = 0;
    refIndex = 0;
    const result = hook({ notify: (...args) => notices.push(args), onIncoming: (msg) => incoming.push(msg) });
    if (!mounted) {
      mounted = true;
      effects.forEach((fn) => fn());
    }
    return result;
  }
  return { render, events, calls, notices, incoming, context };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

test('carga historial y recibe mensajes con fecha', async () => {
  const app = createHook();
  app.render();
  await settle();
  assert.equal(app.render().messages[0].id, 'old');
  app.events.get('receive_message')({ id: 'new', text: 'hola' });
  assert.equal(app.render().messages[1].time, '2026-01-01T00:00:00Z');
  assert.equal(app.incoming.length, 1);
});

test('envía texto y evita mensajes vacíos', async () => {
  const app = createHook();
  const hook = app.render();
  await hook.send('  ');
  await hook.send('hola');
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0][0], 'hola');
});

test('propaga errores del puente', async () => {
  const app = createHook();
  app.context.SendMessage = async () => { throw Error('fallo'); };
  await app.render().send('hola');
  assert.match(app.notices[0][0], /fallo/);
});

test('contrato de respuestas y reacciones de ChatPage', () => {
  const hook = createHook().render();
  assert.equal(typeof hook.setReplyTo, 'function');
  assert.equal(typeof hook.react, 'function');
});

test('envía la referencia de respuesta al puente Go', async () => {
  const app = createHook();
  await app.render().send('hola', 'msg-123');
  assert.equal(app.calls[0][1], 'msg-123');
});

test('ignora mensajes de otros canales y conserva el historial del seleccionado', async () => {
  const app = createHook();
  app.render();
  await settle();
  app.events.get('receive_message')({ id: 'other', channelCode: 'ROOM02', text: 'otro' });
  app.events.get('receive_message')({ id: 'new', channelCode: 'ROOM01', text: 'hola' });
  assert.equal(app.render().messages.length, 2);
  assert.equal(app.render().messages[1].id, 'new');
  assert.equal(app.incoming.length, 1);
});

test('una carga antigua no reemplaza el historial después de cambiar de canal', async () => {
  const app = createHook();
  let finishOld;
  app.context.GetChatHistory = () => new Promise((resolve) => { finishOld = resolve; });
  app.render();
  await settle();
  app.context.GetChatHistory = async () => [{ id: 'two', channelCode: 'ROOM02', text: 'dos' }];
  app.events.get('channel_switched')('ROOM02');
  await settle();
  finishOld([{ id: 'one', channelCode: 'ROOM01', text: 'uno' }]);
  await settle();
  assert.equal(app.render().messages.length, 1);
  assert.equal(app.render().messages[0].id, 'two');
});
