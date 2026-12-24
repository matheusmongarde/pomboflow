// Junta anexos num .zip sem depender de pacote de fora. Guarda sem comprimir: foto e PDF já vêm comprimidos.
import zlib from 'node:zlib';
export function zip(arquivos) {
  const partes = []; const indice = []; let pos = 0; const usados = new Set();
  for (const { nome, dados } of arquivos) {
    const limpo = String(nome).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_') || 'arquivo'; let n = limpo; for (let i = 2; usados.has(n.toLowerCase()); i++) n = limpo.replace(/(\.[^.]*)?$/, (x) => ` (${i})${x}`); usados.add(n.toLowerCase());
    const b = Buffer.from(n, 'utf8'); const meio = Buffer.alloc(26); meio.writeUInt16LE(20, 0); meio.writeUInt16LE(0x0800, 2); meio.writeUInt16LE(0x21, 8); meio.writeUInt32LE(zlib.crc32(dados), 10); meio.writeUInt32LE(dados.length, 14); meio.writeUInt32LE(dados.length, 18); meio.writeUInt16LE(b.length, 22);
    partes.push(Buffer.from('504b0304', 'hex'), meio, b, dados); const fim = Buffer.alloc(14); fim.writeUInt32LE(pos, 10); indice.push(Buffer.from('504b01021400', 'hex'), meio, fim, b); pos += 30 + b.length + dados.length;
  }
  const i = Buffer.concat(indice); const f = Buffer.alloc(22); f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(arquivos.length, 8); f.writeUInt16LE(arquivos.length, 10); f.writeUInt32LE(i.length, 12); f.writeUInt32LE(pos, 16); return Buffer.concat([...partes, i, f]);
}
