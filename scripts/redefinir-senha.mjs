// npm run redefinir-senha -- voce@seudominio.com   (gera uma senha nova e desconecta todo mundo dessa conta)
import crypto from 'node:crypto';
import { um, roda } from '../server/db.mjs';
import { cifraSenha } from '../server/seguranca.mjs';
const u = um('SELECT * FROM usuarios WHERE email=?', String(process.argv[2] || '').toLowerCase());
if (!u) { console.error('Diga o e-mail de uma conta que existe: npm run redefinir-senha -- voce@seudominio.com'); process.exit(1); }
const nova = crypto.randomBytes(9).toString('base64url'); roda('UPDATE usuarios SET senha=? WHERE id=?', await cifraSenha(nova), u.id); roda('DELETE FROM sessoes WHERE usuario_id=?', u.id);
console.log(`Senha nova de ${u.email}: ${nova}\nEntre e troque em Ajustes.`); process.exit(0);
