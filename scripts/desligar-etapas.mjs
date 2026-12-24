// npm run desligar-etapas -- voce@seudominio.com   (perdeu o celular e os códigos de reserva)
import { um, roda } from '../server/db.mjs';
const u = um('SELECT id,email FROM usuarios WHERE email=?', String(process.argv[2] || '').toLowerCase()); if (!u) { console.error('Diga o e-mail de uma conta que existe: npm run desligar-etapas -- voce@seudominio.com'); process.exit(1); }
const n = roda('DELETE FROM etapas_login WHERE usuario_id=?', u.id).changes; roda('DELETE FROM sessoes WHERE usuario_id=?', u.id); console.log(n ? `Pronto. ${u.email} entra só com a senha. Ligue de novo em Ajustes, Minha conta.` : `${u.email} já entrava só com a senha.`); process.exit(0);
