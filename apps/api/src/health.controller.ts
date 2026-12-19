import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { BrokerClientService } from './broker/broker-client.service';
import { Public } from './common/decorators';
import { PrismaService } from './common/prisma.service';
import { RedisService } from './common/redis.service';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly broker: BrokerClientService,
  ) {}

  @Public()
  @SkipThrottle()
  @Get()
  async check() {
    const [dbOk, redisOk, brokerOk] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
      this.redis.client
        .ping()
        .then((r) => r === 'PONG')
        .catch(() => false),
      this.broker
        .ping()
        .then((r) => r.pong)
        .catch(() => false),
    ]);

    return {
      status: dbOk && redisOk ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      brokerMode: this.broker.getMode(),
      checks: {
        postgres: dbOk ? 'up' : 'down',
        redis: redisOk ? 'up' : 'down',
        broker: brokerOk ? 'up' : 'down',
      },
    };
  }
}
