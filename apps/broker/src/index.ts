import * as fs from 'node:fs/promises';
import * as net from 'node:net';
import * as path from 'node:path';
import type { BrokerRequest } from '@deploymgr/shared';
import { dispatchBrokerRequest } from './handlers';

const SOCKET_PATH = process.env['BROKER_SOCKET_PATH'] || '/run/deploymgr/broker.sock';
const SOCKET_GROUP = process.env['BROKER_SOCKET_GROUP'] || 'deploymgr';

async function startBrokerServer(): Promise<void> {
  const socketDir = path.dirname(SOCKET_PATH);
  await fs.mkdir(socketDir, { recursive: true, mode: 0o750 });
  await fs.unlink(SOCKET_PATH).catch(() => undefined);

  const server = net.createServer((socket) => {
    let buffer = '';

    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let nlIndex = buffer.indexOf('\n');
      while (nlIndex !== -1) {
        const rawLine = buffer.slice(0, nlIndex).trim();
        buffer = buffer.slice(nlIndex + 1);
        nlIndex = buffer.indexOf('\n');

        if (!rawLine) continue;

        void (async () => {
          try {
            const req = JSON.parse(rawLine) as BrokerRequest;
            const res = await dispatchBrokerRequest(req);
            socket.write(`${JSON.stringify(res)}\n`);
          } catch (err) {
            socket.write(
              `${JSON.stringify({
                id: 'parse-error',
                ok: false,
                code: 'INVALID_JSON',
                error: err instanceof Error ? err.message : 'Malformed JSON frame',
              })}\n`,
            );
          }
        })();
      }
    });

    socket.on('error', () => {
      // client disconnected
    });
  });

  server.listen(SOCKET_PATH, async () => {
    await fs.chmod(SOCKET_PATH, 0o660).catch(() => undefined);
    // Group ownership is set by systemd RuntimeDirectory / install.sh; log startup cleanly
    console.log(`[deploymgr-broker] Listening on ${SOCKET_PATH} (group: ${SOCKET_GROUP})`);
  });

  const shutdown = () => {
    server.close(() => {
      void fs.unlink(SOCKET_PATH).finally(() => process.exit(0));
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void startBrokerServer();
