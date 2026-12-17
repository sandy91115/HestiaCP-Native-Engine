import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { CryptoService } from './crypto.service';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';

@Global()
@Module({
  providers: [PrismaService, RedisService, CryptoService, AuditService],
  exports: [PrismaService, RedisService, CryptoService, AuditService],
})
export class CommonModule {}
