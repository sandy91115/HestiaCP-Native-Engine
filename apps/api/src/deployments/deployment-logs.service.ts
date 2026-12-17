import { Injectable, MessageEvent } from '@nestjs/common';
import { Observable } from 'rxjs';
import { CryptoService } from '../common/crypto.service';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';

export interface LogChunkEvent {
  seq: number;
  stage: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  createdAt: string;
}

@Injectable()
export class DeploymentLogsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly crypto: CryptoService,
  ) {}

  private channelName(deploymentId: string): string {
    return `deploymgr:logs:${deploymentId}`;
  }

  async appendLog(
    deploymentId: string,
    seq: number,
    stage: string,
    level: 'info' | 'warn' | 'error',
    rawMessage: string,
    secretsToRedact: string[] = [],
  ): Promise<void> {
    const message = this.crypto.redactSecrets(rawMessage, secretsToRedact).slice(0, 4000);
    const created = await this.prisma.deploymentLog.create({
      data: { deploymentId, seq, stage, level, message },
    });

    const event: LogChunkEvent = {
      seq: created.seq,
      stage: created.stage,
      level: created.level as 'info' | 'warn' | 'error',
      message: created.message,
      createdAt: created.createdAt.toISOString(),
    };

    await this.redis.client.publish(
      this.channelName(deploymentId),
      JSON.stringify({ type: 'log', data: event }),
    );
  }

  async publishDone(deploymentId: string, status: string): Promise<void> {
    await this.redis.client.publish(
      this.channelName(deploymentId),
      JSON.stringify({ type: 'done', data: { status } }),
    );
  }

  async getPersistedLogs(deploymentId: string, afterSeq = 0): Promise<LogChunkEvent[]> {
    const rows = await this.prisma.deploymentLog.findMany({
      where: { deploymentId, seq: { gt: afterSeq } },
      orderBy: { seq: 'asc' },
      take: 2000,
    });
    return rows.map((r) => ({
      seq: r.seq,
      stage: r.stage,
      level: r.level as 'info' | 'warn' | 'error',
      message: r.message,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /**
   * Server-Sent Events (SSE) stream: replays persisted logs first, then streams real-time Redis Pub/Sub events.
   */
  streamLogs(deploymentId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const sub = this.redis.createSubscriber();
      const channel = this.channelName(deploymentId);
      let lastSentSeq = 0;
      let closed = false;

      const cleanup = () => {
        if (closed) return;
        closed = true;
        void sub.unsubscribe(channel).finally(() => sub.quit().catch(() => undefined));
      };

      void (async () => {
        try {
          // 1. Subscribe first so no live chunks are missed during replay
          await sub.subscribe(channel);
          const buffered: Array<{ type: string; data: unknown }> = [];
          let replayDone = false;

          sub.on('message', (_ch, msg) => {
            try {
              const parsed = JSON.parse(msg) as { type: string; data: unknown };
              if (!replayDone) {
                buffered.push(parsed);
                return;
              }
              if (parsed.type === 'log') {
                const entry = parsed.data as LogChunkEvent;
                if (entry.seq > lastSentSeq) {
                  lastSentSeq = entry.seq;
                  subscriber.next({ type: 'log', data: entry });
                }
              } else if (parsed.type === 'done') {
                subscriber.next({ type: 'done', data: parsed.data as object });
                cleanup();
                subscriber.complete();
              }
            } catch {
              // ignore malformed frame
            }
          });

          // 2. Replay persisted logs from PostgreSQL
          const existing = await this.getPersistedLogs(deploymentId);
          for (const entry of existing) {
            lastSentSeq = Math.max(lastSentSeq, entry.seq);
            subscriber.next({ type: 'log', data: entry });
          }

          // 3. Flush buffered events received during replay
          replayDone = true;
          for (const parsed of buffered) {
            if (parsed.type === 'log') {
              const entry = parsed.data as LogChunkEvent;
              if (entry.seq > lastSentSeq) {
                lastSentSeq = entry.seq;
                subscriber.next({ type: 'log', data: entry });
              }
            } else if (parsed.type === 'done') {
              subscriber.next({ type: 'done', data: parsed.data as object });
              cleanup();
              subscriber.complete();
              return;
            }
          }

          // 4. If deployment is already terminal, close stream cleanly
          const dep = await this.prisma.deployment.findUnique({
            where: { id: deploymentId },
            select: { status: true },
          });
          if (dep && !['QUEUED', 'RUNNING'].includes(dep.status)) {
            subscriber.next({ type: 'done', data: { status: dep.status } });
            cleanup();
            subscriber.complete();
          }
        } catch (err) {
          subscriber.error(err);
          cleanup();
        }
      })();

      return cleanup;
    });
  }
}
