/* Envio dos formulários do site (Fale conosco e Trabalhe conosco).
   Roda como função da Vercel e manda o e-mail pela API da Resend.
   Variáveis de ambiente (Vercel > Settings > Environment Variables):
     RESEND_API_KEY  chave da Resend (obrigatória)
     MAIL_TO         quem recebe o Fale conosco (padrão: comercial@regrhan.com)
     MAIL_TO_RH      quem recebe os currículos do Trabalhe conosco (ex.: rh@regrhan.com). Se faltar, usa MAIL_TO
     MAIL_FROM       remetente com domínio verificado na Resend (ex.: Site Regrhan <site@regrhan.com>)
   Sem a chave, a função responde 503 e o site abre o e-mail pronto como plano B. */

const TIPOS = {
  contato: { exige: ['Nome', 'Empresa', 'E-mail', 'Telefone'], assunto: 'Contato pelo site' },
  trabalhe: { exige: ['Nome', 'E-mail', 'Telefone'], assunto: 'Trabalhe conosco', anexo: true, destino: 'MAIL_TO_RH' },
};
const MAX_ANEXO = 3 * 1024 * 1024;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const limpa = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false }); }
  const key = process.env.RESEND_API_KEY;
  if (!key) return res.status(503).json({ ok: false, erro: 'envio não configurado' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = null; } }
  if (!body || typeof body !== 'object') return res.status(400).json({ ok: false });
  const def = TIPOS[body.tipo];
  if (!def) return res.status(400).json({ ok: false });

  const campos = {};
  Object.entries(body.campos || {}).slice(0, 20).forEach(([k, v]) => { campos[limpa(k, 40)] = limpa(v, k === 'Mensagem' || k === 'Sobre mim' ? 4000 : 300); });
  for (const k of def.exige) if (!campos[k]) return res.status(422).json({ ok: false, erro: 'campo obrigatório: ' + k });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(campos['E-mail'])) return res.status(422).json({ ok: false, erro: 'e-mail inválido' });

  const attachments = [];
  if (def.anexo) {
    const a = body.anexo;
    if (!a || !a.dados || !/\.(pdf|docx?)$/i.test(String(a.nome || ''))) return res.status(422).json({ ok: false, erro: 'currículo obrigatório' });
    if (Math.floor(String(a.dados).length * 3 / 4) > MAX_ANEXO) return res.status(413).json({ ok: false, erro: 'arquivo grande demais' });
    attachments.push({ filename: limpa(a.nome, 120).replace(/[\\/]/g, '_'), content: String(a.dados) });
  }

  const quem = campos.Empresa ? campos.Empresa : campos.Nome;
  const subject = `${def.assunto} · ${quem}`;
  const linhas = Object.entries(campos);
  const text = linhas.map(([k, v]) => `${k}: ${v}`).join('\n') + `\n\nPágina: ${limpa(body.pagina, 120)}`;
  const html = `<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:15px">${linhas.map(([k, v]) => `<tr><td valign="top"><b>${esc(k)}</b></td><td>${esc(v).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table><p style="color:#666;font-size:13px">Enviado pelo site, página ${esc(limpa(body.pagina, 120))}.</p>`;

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.MAIL_FROM || 'Site Regrhan <onboarding@resend.dev>',
        to: [(def.destino && process.env[def.destino]) || process.env.MAIL_TO || 'comercial@regrhan.com'],
        reply_to: campos['E-mail'],
        subject, text, html,
        ...(attachments.length ? { attachments } : {}),
      }),
    });
    if (!r.ok) return res.status(502).json({ ok: false });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ ok: false });
  }
};
