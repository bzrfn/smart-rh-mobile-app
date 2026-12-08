const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync('src/modules/chatbot/max.transport.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const context = { exports: {} };
vm.runInNewContext(code, context);
const { maxHistoryStorageKey, verifiedMaxResponse, prepareMaxRequest, readMaxSessions, resolveMobileMaxTarget, redactMaxMessage } = context.exports;
test('mobile history is isolated by account, role and channel', () => {
  assert.equal(new Set([maxHistoryStorageKey(1, 'admin', 'mobile'), maxHistoryStorageKey(2, 'admin', 'mobile'), maxHistoryStorageKey(1, 'empleado', 'mobile'), maxHistoryStorageKey(1, 'admin', 'web')]).size, 4);
});
for (const intent of ['ticket_creado', 'ticket_consultado', 'ticket_existente']) test(`${intent} requires a server folio and valid status`, () => {
  assert.throws(() => verifiedMaxResponse({ ok: true, respuesta: { respuesta: 'Listo', intent } }), /folio/);
  assert.throws(() => verifiedMaxResponse({ ok: true, respuesta: { respuesta: 'Listo', intent }, ticket: { _id: '6ac3e3c9b0f9047825cd714a', estado: 'inventado' } }), /folio/);
  assert.equal(verifiedMaxResponse({ ok: true, respuesta: { respuesta: 'Confirmado', intent }, ticket: { _id: '6ac3e3c9b0f9047825cd714a', estado: 'abierto' } }).respuesta, 'Confirmado');
});
test('retry keeps the confirmation and request identifier', () => {
  let generated = 0;
  const first = prepareMaxRequest(null, 'chat', 'Sí, crear el ticket', true, () => `r${++generated}`);
  const retry = prepareMaxRequest(first, 'chat', 'Sí, crear el ticket', false, () => `r${++generated}`);
  assert.equal(retry.id, first.id); assert.equal(retry.confirmTicket, true); assert.equal(generated, 1);
  assert.notEqual(prepareMaxRequest(first, 'another', 'Sí, crear el ticket', true, () => `r${++generated}`).id, first.id);
});
test('only a ready draft offers a ticket confirmation', () => {
  assert.equal(verifiedMaxResponse({ ok: true, respuesta: { respuesta: 'Hola', intent: 'saludo', puede_crear_ticket: true } }).puede_crear_ticket, false);
  assert.equal(verifiedMaxResponse({ ok: true, respuesta: { respuesta: 'Revisa el borrador', intent: 'ticket_borrador_listo', puede_crear_ticket: true } }).puede_crear_ticket, true);
});
test('malformed or external actions cannot be navigated', () => {
  const r = verifiedMaxResponse({ ok: true, respuesta: { respuesta: 'Ayuda', pasos: 'corrupto', acciones: [{ label: 'Bad', target: '//other.invalid', scope: 'mobile' }] } });
  assert.equal(r.pasos.length, 0); assert.equal(r.acciones.length, 0);
});
test('history expires and malformed messages do not crash the chat', () => {
  const now = Date.now();
  const session = { id: 'chat', title: 'Demo', savedAt: now, messages: [null, { id: 'm', author: 'assistant', text: 'Ayuda', response: { respuesta: 'Ayuda', pasos: 'corrupto' } }] };
  const r = readMaxSessions({ sessions: [session, { ...session, savedAt: now - 8 * 86400000 }] }, now);
  assert.equal(r.length, 1); assert.equal(r[0].messages.length, 1); assert.equal(r[0].messages[0].response.pasos.length, 0);
});
test('navigation matches the native administrator and employee stacks', () => {
  assert.equal(resolveMobileMaxTarget('Asistencia', 'admin'), 'AdminAsistenciaPendientes');
  assert.equal(resolveMobileMaxTarget('Incapacidades', 'admin'), 'AdminIncapacidadesRevision');
  assert.equal(resolveMobileMaxTarget('Nomina', 'admin'), '');
  assert.equal(resolveMobileMaxTarget('Asistencia', 'empleado'), 'Asistencia');
  assert.equal(resolveMobileMaxTarget('AdminUsuarios', 'empleado'), '');
  assert.equal(resolveMobileMaxTarget('/portal/etl', 'admin'), '');
});
test('explicit credentials are not retained in the mobile transcript', () => {
  assert(!redactMaxMessage('password: "fixture-value-123"').includes('fixture-value-123'));
  assert.equal(redactMaxMessage('Mi contraseña es incorrecta'), 'Mi contraseña es incorrecta');
});
