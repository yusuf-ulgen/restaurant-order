import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';

/**
 * Prova için SMTP sunucusu. Üretimdeki gibi STARTTLS ve parola ister; gelen iletiyi günlüğüne tek satır JSON yazar.
 * Yalnızca prova ağında çalışır, hiçbir iletiyi dışarıya göndermez.
 */
const context = tls.createSecureContext({ cert: fs.readFileSync('/sink/mail.crt'), key: fs.readFileSync('/sink/mail.key') });

net.createServer((plain) => {
  let socket = plain;
  let secure = false;
  let authenticated = false;
  let login = 0;
  let data = null;
  let buffer = '';
  const reply = (line) => socket.write(`${line}\r\n`);

  const handle = (line) => {
    if (data !== null) {
      if (line !== '.') { data.push(line.startsWith('..') ? line.slice(1) : line); return; }
      console.log(JSON.stringify({ mail: data.join('\n') }));
      data = null;
      reply('250 accepted');
      return;
    }
    if (login > 0) { login--; if (login === 0) { authenticated = true; reply('235 ok'); } else reply('334 UGFzc3dvcmQ6'); return; }
    const verb = line.split(' ')[0].toUpperCase();
    if (verb === 'EHLO') { reply('250-rehearsal'); reply(secure ? '250 AUTH LOGIN' : '250 STARTTLS'); } else if (verb === 'HELO' || verb === 'RSET' || verb === 'NOOP') reply('250 ok');
    else if (verb === 'STARTTLS') {
      reply('220 ready');
      plain.removeAllListeners('data');
      socket = new tls.TLSSocket(plain, { isServer: true, secureContext: context });
      secure = true;
      listen();
    } else if (verb === 'AUTH' && secure) { login = line.split(' ').length > 2 ? 1 : 2; reply(login === 1 ? '334 UGFzc3dvcmQ6' : '334 VXNlcm5hbWU6'); } else if (verb === 'MAIL' || verb === 'RCPT') reply(authenticated ? '250 ok' : '530 authentication required');
    else if (verb === 'DATA') { data = []; reply('354 go ahead'); } else if (verb === 'QUIT') { reply('221 bye'); socket.end(); } else reply('502 not implemented');
  };

  function listen() {
    buffer = '';
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (let at; (at = buffer.indexOf('\r\n')) >= 0;) { const line = buffer.slice(0, at); buffer = buffer.slice(at + 2); handle(line); }
    });
  }
  listen();
  reply('220 rehearsal');
}).listen(587, () => console.log(JSON.stringify({ ready: true })));
