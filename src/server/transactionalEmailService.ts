export type TransactionalEmailProvider = 'resend' | 'manual_link';

export interface TransactionalEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface TransactionalEmailResult {
  emailSent: boolean;
  emailProvider: TransactionalEmailProvider;
  messageId?: string;
  error?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isResendConfigured(): boolean {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  return Boolean(apiKey && !apiKey.includes('YOUR_') && apiKey.length >= 10);
}

export function getResendFromAddress(): string {
  const configured = process.env.EMAIL_FROM?.trim();
  if (configured && !configured.includes('YOUR_')) {
    return configured;
  }
  return 'Remote Support 365 <soporte@remotesupport365.com>';
}

/**
 * Envía correos transaccionales vía Resend API (https://api.resend.com/emails)
 * usando RESEND_API_KEY y EMAIL_FROM del servidor.
 * Si no existe API Key configurada, retorna fallback seguro `manual_link` sin fallar.
 */
export async function sendTransactionalEmail(
  input: TransactionalEmailInput
): Promise<TransactionalEmailResult> {
  if (!isResendConfigured()) {
    return {
      emailSent: false,
      emailProvider: 'manual_link',
    };
  }

  const apiKey = process.env.RESEND_API_KEY!.trim();
  const from = getResendFromAddress();

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      console.error(
        `[transactionalEmailService] Resend HTTP ${response.status}:`,
        errText.slice(0, 300)
      );
      return {
        emailSent: false,
        emailProvider: 'manual_link',
        error: `Resend respondió con código ${response.status}.`,
      };
    }

    const payload = (await response.json().catch(() => ({}))) as { id?: string };
    return {
      emailSent: true,
      emailProvider: 'resend',
      messageId: typeof payload.id === 'string' ? payload.id : undefined,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error de red hacia Resend';
    console.error('[transactionalEmailService] Error enviando correo Resend:', message);
    return {
      emailSent: false,
      emailProvider: 'manual_link',
      error: 'No se pudo contactar con Resend; enlace manual disponible.',
    };
  }
}

export function buildSessionRecoveryEmailPayload(input: {
  to: string;
  clientName: string;
  ticketCode: string;
  recoveryUrl: string;
  category?: string | null;
  diagnosticSummary?: string | null;
  recoveryWindowHours?: number;
}): TransactionalEmailInput {
  const windowHours = input.recoveryWindowHours ?? 24;
  const safeName = escapeHtml(input.clientName?.trim() || 'Cliente');
  const safeCode = escapeHtml(input.ticketCode);
  const safeUrl = escapeHtml(input.recoveryUrl);
  const safeCategory = escapeHtml(input.category?.trim() || 'Soporte Técnico Remoto');
  const safeSummary = input.diagnosticSummary?.trim()
    ? escapeHtml(input.diagnosticSummary.trim().slice(0, 320))
    : 'Tu diagnóstico y el historial completo de tu conversación permanecen respaldados en tu sala privada.';

  const subject = `Tu sesión de soporte #${input.ticketCode} sigue abierta — Remote Support 365`;

  const text = [
    `Hola ${input.clientName?.trim() || 'Cliente'},`,
    '',
    `Detectamos una interrupción en tu conexión a internet durante la atención de tu ticket #${input.ticketCode}.`,
    'Tu tranquilidad es primero: el avance del diagnóstico, el historial del chat y tu pre-autorización permanecen guardados sin cargos adicionales.',
    '',
    `Ticket activo: #${input.ticketCode}`,
    `Categoría: ${input.category?.trim() || 'Soporte Técnico Remoto'}`,
    '',
    `Cuando recuperes tu conexión (disponible por ${windowHours} horas), abre este enlace directo para retomar el chat y reconectarte con tu especialista:`,
    input.recoveryUrl,
    '',
    'Recuerda: ningún especialista puede acceder a tu equipo sin tu aprobación manual en pantalla.',
    'Equipo Remote Support 365',
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:24px;background-color:#F8FAFC;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0B1528;">
  <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
    <div style="background:#0B1528;padding:24px 28px;color:#FFFFFF;">
      <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#10B981;">Remote Support 365 · Recuperación Automática</p>
      <h1 style="margin:8px 0 0;font-size:20px;line-height:1.3;">Tu sesión #${safeCode} sigue abierta</h1>
    </div>
    <div style="padding:28px;font-size:14px;line-height:1.6;color:#334155;">
      <p style="margin-top:0;">Hola <strong>${safeName}</strong>,</p>
      <p>Detectamos una interrupción involuntaria en tu conexión a internet durante la sesión remota. <strong>No has perdido ningún avance:</strong> tu diagnóstico, historial del chat y tu pre-autorización están resguardados de forma segura (sin doble cobro).</p>
      <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:16px;margin:18px 0;font-size:13px;">
        <p style="margin:0 0 6px;"><strong>Ticket activo:</strong> <span style="font-family:monospace;font-weight:700;color:#0B1528;">#${safeCode}</span></p>
        <p style="margin:0 0 6px;"><strong>Servicio:</strong> ${safeCategory}</p>
        <p style="margin:0;color:#475569;"><strong>Respaldo guardado:</strong> ${safeSummary}</p>
      </div>
      <p>Cuando tu conexión se restablezca, haz clic en el siguiente botón para volver directamente a tu sala, restaurar el chat y avisar a tu especialista:</p>
      <div style="text-align:center;margin:24px 0;">
        <a href="${safeUrl}" style="display:inline-block;background:#2563EB;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:13px 26px;border-radius:10px;">Retomar mi sesión #${safeCode} →</a>
      </div>
      <p style="font-size:12px;color:#64748B;margin-bottom:8px;">Tu ventana de recuperación sin cargos adicionales permanece activa durante <strong>${windowHours} horas</strong>. Si el botón no abre, copia y pega este enlace:</p>
      <p style="font-size:11px;word-break:break-all;color:#1D4ED8;background:#EFF6FF;padding:10px;border-radius:8px;margin-top:0;">${safeUrl}</p>
      <hr style="border:none;border-top:1px solid #E2E8F0;margin:20px 0;" />
      <p style="font-size:11px;color:#64748B;margin:0;">Seguridad garantizada: ningún especialista puede reconectarse sin tu autorización manual en pantalla ni te solicitará contraseñas bancarias o códigos 2FA.</p>
    </div>
  </div>
</body>
</html>`;

  return {
    to: input.to,
    subject,
    html,
    text,
  };
}
