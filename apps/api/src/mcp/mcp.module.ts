import { Module } from '@nestjs/common';
import { DeploymentsModule } from '../deployments/deployments.module';
import { ProjectsModule } from '../projects/projects.module';
import { ServersModule } from '../servers/servers.module';
import { McpController } from './mcp.controller';
import { McpTokensService } from './mcp-tokens.service';
import { McpService } from './mcp.service';

@Module({
  imports: [ServersModule, ProjectsModule, DeploymentsModule],
  controllers: [McpController],
  providers: [McpTokensService, McpService],
  exports: [McpTokensService, McpService],
})
export class McpModule {}
