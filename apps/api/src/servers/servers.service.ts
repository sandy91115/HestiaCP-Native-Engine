import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BrokerClientService } from '../broker/broker-client.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';

@Injectable()
export class ServersService implements OnModuleInit {
  private readonly logger = new Logger(ServersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly broker: BrokerClientService,
    private readonly audit: AuditService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Ensure primary server exists and perform non-blocking initial telemetry sync
    try {
      const primary = await this.prisma.server.upsert({
        where: { slug: 'local-primary' },
        update: {},
        create: {
          slug: 'local-primary',
          name: 'Primary HestiaCP VPS',
          hostname: 'localhost',
          connectorType: 'local-unix',
          status: 'ONLINE',
        },
      });
      if (!primary.lastSyncedAt) {
        void this.syncServer(primary.id).catch((err) =>
          this.logger.warn(
            `Initial server sync deferred: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      }
    } catch (err) {
      this.logger.warn(
        `Server bootstrap skipped until DB ready: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Instant (<10ms) cached server fleet query from PostgreSQL.
   */
  async listServers() {
    const servers = await this.prisma.server.findMany({
      orderBy: { createdAt: 'asc' },
      include: {
        _count: {
          select: { projects: true },
        },
      },
    });
    return servers.map((s) => ({
      ...s,
      brokerMode: this.broker.getMode(),
    }));
  }

  async getServer(id: string) {
    const server = await this.prisma.server.findUnique({
      where: { id },
      include: {
        _count: { select: { projects: true } },
      },
    });
    if (!server) throw new NotFoundException('Server not found');
    return { ...server, brokerMode: this.broker.getMode() };
  }

  /**
   * Synchronizes HestiaCP telemetry, Linux users, and web domain inventory into PostgreSQL cache.
   * Never overwrites existing Git/build configuration on already connected projects.
   */
  async syncServer(serverId: string, actor?: { id: string; email: string }) {
    const server = await this.prisma.server.findUnique({ where: { id: serverId } });
    if (!server) throw new NotFoundException('Server not found');

    await this.prisma.server.update({
      where: { id: serverId },
      data: { status: 'SYNCING' },
    });

    try {
      const [telemetry, hestiaUsers, domains] = await Promise.all([
        this.broker.getTelemetry(),
        this.broker.listHestiaUsers(),
        this.broker.listDomains(),
      ]);

      // Upsert discovered HestiaCP domains without clobbering user-configured repo/build fields
      let discoveredCount = 0;
      for (const dom of domains) {
        await this.prisma.project.upsert({
          where: { serverId_domain: { serverId, domain: dom.domain } },
          update: {
            hestiaUser: dom.hestiaUser,
            sslEnabled: dom.sslEnabled,
            ...(dom.suspended ? { status: 'SUSPENDED' } : {}),
          },
          create: {
            serverId,
            name: dom.domain,
            domain: dom.domain,
            hestiaUser: dom.hestiaUser,
            sslEnabled: dom.sslEnabled,
            status: dom.suspended ? 'SUSPENDED' : 'READY',
            stackType: 'STATIC_HTML',
            runtimeKind: 'static',
            hestiaTemplate: 'deploymgr-static',
          },
        });
        discoveredCount++;
      }

      const updated = await this.prisma.server.update({
        where: { id: serverId },
        data: {
          hostname: telemetry.hostname,
          osName: telemetry.osName,
          hestiaVersion: telemetry.hestiaVersion,
          hestiaUsers,
          telemetryJson: telemetry as unknown as Prisma.InputJsonValue,
          status: 'ONLINE',
          lastSyncedAt: new Date(),
        },
        include: { _count: { select: { projects: true } } },
      });

      if (actor) {
        await this.audit.log({
          actorId: actor.id,
          actorEmail: actor.email,
          action: 'server.synced',
          resourceType: 'server',
          resourceId: serverId,
          metadata: { discoveredDomains: discoveredCount, hestiaUsers: hestiaUsers.length },
        });
      }

      return { server: updated, syncedDomains: discoveredCount };
    } catch (err) {
      await this.prisma.server.update({
        where: { id: serverId },
        data: { status: 'DEGRADED' },
      });
      throw err;
    }
  }
}
