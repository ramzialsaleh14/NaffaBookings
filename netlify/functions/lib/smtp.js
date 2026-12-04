/* Minimal SMTP client: enough to submit one message over STARTTLS.
   Netlify Functions have no build step here, so the alternative would be
   bundling nodemailer; this keeps the function dependency-free. */

'use strict';

const net = require('node:net');
const tls = require('node:tls');

function reply(socket) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split('\r\n').filter(Boolean);
      if (!lines.length) return;
      const last = lines[lines.length - 1];
      if (!/^\d{3} /.test(last)) return;
      socket.removeListener('data', onData);
      socket.removeListener('error', onError);
      resolve({ code: Number(last.slice(0, 3)), text: lines.join('\n') });
    };
    const onError = (err) => {
      socket.removeListener('data', onData);
      reject(err);
    };
    socket.on('data', onData);
    socket.on('error', onError);
  });
}

function command(socket, line, expect) {
  socket.write(line + '\r\n');
  return reply(socket).then((res) => {
    if (expect && res.code !== expect) {
      throw new Error('SMTP ' + line.split(' ')[0] + ' -> ' + res.code + ' ' + res.text);
    }
    return res;
  });
}

function connect(options) {
  return new Promise((resolve, reject) => {
    const socket = options.tls
      ? tls.connect({ host: options.host, port: options.port, servername: options.host })
      : net.connect({ host: options.host, port: options.port });
    socket.setTimeout(20000, () => {
      socket.destroy();
      reject(new Error('SMTP timeout'));
    });
    socket.once('error', reject);
    socket.once(options.tls ? 'secureConnect' : 'connect', () => {
      socket.removeListener('error', reject);
      resolve(socket);
    });
  });
}

function upgrade(socket, host) {
  return new Promise((resolve, reject) => {
    const secure = tls.connect({ socket, servername: host }, () => resolve(secure));
    secure.once('error', reject);
  });
}

/* Header lines are written as plain text, so a value that contains CR or LF
   could otherwise start a new header (inject a Bcc, for example). Collapse
   any whitespace/newline into a single space before a value reaches DATA. */
function headerValue(value) {
  return String(value == null ? '' : value).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function address(value) {
  const clean = headerValue(value);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) {
    throw new Error('Invalid email address');
  }
  return clean;
}

async function sendMail(settings, message) {
  const from = address(settings.from);
  const to = address(message.to);
  const fromName = headerValue(message.fromName);
  const subject = headerValue(message.subject);

  const port = Number(settings.port || 587);
  let socket = await connect({ host: settings.host, port, tls: false });
  try {
    const greeting = await reply(socket);
    if (greeting.code !== 220) throw new Error('SMTP greeting ' + greeting.text);

    await command(socket, 'EHLO naffatennisacademy.netlify.app', 250);
    await command(socket, 'STARTTLS', 220);
    socket = await upgrade(socket, settings.host);
    await command(socket, 'EHLO naffatennisacademy.netlify.app', 250);

    await command(socket, 'AUTH LOGIN', 334);
    await command(socket, Buffer.from(settings.user, 'utf8').toString('base64'), 334);
    await command(socket, Buffer.from(settings.pass, 'utf8').toString('base64'), 235);

    await command(socket, 'MAIL FROM:<' + from + '>', 250);
    await command(socket, 'RCPT TO:<' + to + '>', 250);
    await command(socket, 'DATA', 354);

    const body = [
      'From: ' + fromName + ' <' + from + '>',
      'To: ' + to,
      'Subject: ' + subject,
      'Date: ' + new Date().toUTCString(),
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=utf-8',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from(message.html, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n')
    ].join('\r\n');

    const dotStuffed = body.replace(/\r\n\./g, '\r\n..');
    socket.write(dotStuffed + '\r\n.\r\n');
    const done = await reply(socket);
    if (done.code !== 250) throw new Error('SMTP DATA -> ' + done.code + ' ' + done.text);

    socket.write('QUIT\r\n');
    return true;
  } finally {
    socket.destroy();
  }
}

module.exports = { sendMail };
