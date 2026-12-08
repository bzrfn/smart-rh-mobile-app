export function maxHistoryStorageKey(userId: number, role: string, channel: 'web' | 'mobile' = 'web') {
  return `smart-rh:max:${channel === 'web' ? 'portal' : 'mobile'}-sessions:v2:${userId}:${role}`;
}

export const MAX_WEB_TARGETS = new Set([
  '/portal', '/portal/usuarios', '/portal/asistencia', '/portal/calendario', '/portal/documentacion',
  '/portal/contratos', '/portal/nomina', '/portal/vacaciones', '/portal/incapacidades', '/portal/soporte',
  '/portal/etl', '/portal/dashboard-analitico', '/portal/analisis-supervisado', '/portal/analisis-kmeans',
  '/terminal', '/admin/destino', '/expo/index.html',
]);
const NAMED_TARGETS = new Set(['Asistencia', 'CalendarioLaboral', 'Vacaciones', 'Incapacidades', 'Documentos',
  'Contratos', 'Nomina', 'Soporte', 'AdminUsuarios', 'AdminAsistenciaPendientes', 'AdminIncapacidadesRevision',
  'VerificarCredencial', 'Credencial', 'Notificaciones']);
const list = (value: unknown, limit: number) => Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && Boolean(v.trim())).slice(0, limit).map(v => v.slice(0, 1800)) : [];

export function verifiedMaxResponse(data: any) {
  if (data?.ok !== true || typeof data?.respuesta?.respuesta !== 'string' || !data.respuesta.respuesta.trim()) {
    throw new Error('Max no devolvió una respuesta verificable. Reintenta el mensaje.');
  }
  if (['ticket_creado', 'ticket_consultado', 'ticket_existente'].includes(data.respuesta.intent) &&
      (!/^[a-f\d]{24}$/i.test(String(data.ticket?._id || '')) || !['abierto', 'en_revision', 'resuelto', 'cerrado'].includes(data.ticket?.estado))) {
    throw new Error('No pude verificar el folio y estado del ticket. Consulta Soporte antes de repetir la creación.');
  }
  const r = data.respuesta;
  return {
    asistente: 'Max', categoria: typeof r.categoria === 'string' ? r.categoria.slice(0, 120) : 'Ayuda',
    titulo: typeof r.titulo === 'string' ? r.titulo.slice(0, 180) : 'Respuesta de Max',
    intent: typeof r.intent === 'string' ? r.intent.slice(0, 100) : 'orientacion',
    confianza: ['alta', 'media', 'baja'].includes(r.confianza) ? r.confianza : 'media',
    respuesta: r.respuesta.slice(0, 12000),
    pasos: list(r.pasos, 20), preguntas_seguimiento: list(r.preguntas_seguimiento, 4), sugerencias: list(r.sugerencias, 5),
    acciones: (Array.isArray(r.acciones) ? r.acciones : []).filter((a: any) => a && typeof a.label === 'string' && a.label.trim() &&
      (MAX_WEB_TARGETS.has(a.target) || NAMED_TARGETS.has(a.target)) && ['web', 'mobile', 'both'].includes(a.scope)).slice(0, 6).map((a: any) => ({ label: a.label.slice(0, 100), target: a.target, scope: a.scope })),
    puede_crear_ticket: r.puede_crear_ticket === true && r.intent === 'ticket_borrador_listo',
    requiere_escalamiento: r.requiere_escalamiento === true,
  };
}

export type MaxPendingRequest = { conversationId: string; message: string; confirmTicket: boolean; id: string };
export function prepareMaxRequest(previous: MaxPendingRequest | null, conversationId: string, message: string, confirmTicket: boolean, createId: () => string): MaxPendingRequest {
  return previous?.conversationId === conversationId && previous.message === message
    ? previous : { conversationId, message, confirmTicket, id: createId() };
}

export function readMaxSessions(payload: any, now = Date.now()) {
  if (!Array.isArray(payload?.sessions)) return [];
  return payload.sessions.filter((s: any) => s && /^[a-zA-Z0-9_-]{1,100}$/.test(s.id) &&
    typeof s.savedAt === 'number' && s.savedAt <= now + 60000 && now - s.savedAt <= 7 * 86400000 &&
    typeof s.title === 'string' && Array.isArray(s.messages)).slice(0, 12).map((s: any) => ({ id: s.id, savedAt: s.savedAt, title: redactMaxMessage(s.title.slice(0, 100)),
      messages: s.messages.filter((m: any) => m && ['user', 'assistant'].includes(m.author) && typeof m.id === 'string' && typeof m.text === 'string').slice(-60).map((m: any) => {
        let response;
        try { if (m.response) response = verifiedMaxResponse({ ok: true, respuesta: m.response }); } catch { /* Historical ticket claims are not new confirmations. */ }
        return { id: m.id, author: m.author, text: redactMaxMessage(m.text.slice(0, 12000)), ...(response ? { response } : {}) };
      }),
    }));
}

export function redactMaxMessage(value: string) {
  return value
    .replace(/\b(?:Bearer\s+)?eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/gi, '[credencial omitida]')
    .replace(/\b(password|contrase[nñ]a|AWS_SECRET_ACCESS_KEY|api[_ -]?key|clave privada|c[oó]digo (?:de acceso|de verificaci[oó]n|2fa))\s*(?::|=|\bes\b)\s*("[^"\n]+"|'[^'\n]+'|[^\s,;]+)/gi,
      (match, label, value) => /^(?:no|incorrect[oa]|inv[aá]lid[oa]|vencid[oa]|olvidad[oa]|requerid[oa]|nuev[oa])$/i.test(value) ? match : `${label}: [dato omitido]`);
}

export function resolveMobileMaxTarget(target: string, role: string) {
  const admin: Record<string, string> = { Asistencia: 'AdminAsistenciaPendientes', Incapacidades: 'AdminIncapacidadesRevision',
    AdminUsuarios: 'AdminUsuarios', AdminAsistenciaPendientes: 'AdminAsistenciaPendientes', AdminIncapacidadesRevision: 'AdminIncapacidadesRevision',
    VerificarCredencial: 'VerificarCredencial', CalendarioLaboral: 'CalendarioLaboral', Soporte: 'Soporte', Notificaciones: 'Notificaciones' };
  const employee = new Set(['Asistencia', 'CalendarioLaboral', 'Vacaciones', 'Incapacidades', 'Documentos', 'Contratos', 'Nomina', 'Soporte', 'Notificaciones', 'Credencial']);
  return role === 'admin' ? admin[target] || '' : employee.has(target) ? target : '';
}
