import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './auth/auth.module';
import { BrokerModule } from './broker/broker.module';
import { CommonModule } from './common/common.module';
import { DeploymentsModule } from './deployments/deployments.module';
import { GitHubModule } from './github/github.module';
import { HealthController } from './health.controller';
import { McpModule } from './mcp/mcp.module';
import { ProjectsModule } from './projects/projects.module';
import { ServersModule } from './servers/servers.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env', '/etc/deploymgr/deploymgr.env'],
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const rawUrl = config.get<string>('REDIS_URL') ?? 'redis://127.0.0.1:6379';
        const parsed = new URL(rawUrl);
        return {
          connection: {
            host: parsed.hostname,
            port: Number(parsed.port || 6379),
            password: parsed.password || undefined,
            maxRetriesPerRequest: null,
          },
        };
      },
    }),
    CommonModule,
    BrokerModule,
    AuthModule,
    ServersModule,
    ProjectsModule,
    GitHubModule,
    DeploymentsModule,
    McpModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
