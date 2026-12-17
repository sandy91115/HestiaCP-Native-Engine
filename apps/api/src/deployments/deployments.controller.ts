import { Body, Controller, Get, MessageEvent, Param, Post, Query, Sse } from '@nestjs/common';
import type { Observable } from 'rxjs';
import { z } from 'zod';
import { AuthenticatedUser, CurrentUser } from '../common/decorators';
import { DeploymentLogsService } from './deployment-logs.service';
import { DeploymentsService } from './deployments.service';

const triggerDeploySchema = z.object({
  branch: z.string().min(1).max(120).optional(),
});

const rollbackSchema = z.object({
  targetDeploymentId: z.string().min(1),
});

@Controller()
export class DeploymentsController {
  constructor(
    private readonly deployments: DeploymentsService,
    private readonly logs: DeploymentLogsService,
  ) {}

  @Get('deployments')
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('projectId') projectId?: string,
    @Query('status') status?: string,
  ) {
    return this.deployments.listDeployments(user, { projectId, status });
  }

  @Get('deployments/:id')
  getOne(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.deployments.getDeployment(user, id);
  }

  @Get('deployments/:id/logs')
  async getLogs(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    await this.deployments.getDeployment(user, id);
    return this.logs.getPersistedLogs(id);
  }

  @Sse('deployments/:id/logs/stream')
  async streamLogs(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<Observable<MessageEvent>> {
    await this.deployments.getDeployment(user, id);
    return this.logs.streamLogs(id);
  }

  @Post('projects/:projectId/deploy')
  triggerDeploy(
    @CurrentUser() user: AuthenticatedUser,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    const parsed = triggerDeploySchema.parse(body ?? {});
    return this.deployments.enqueueDeploy({
      projectId,
      trigger: 'MANUAL',
      actor: user,
      branch: parsed.branch,
    });
  }

  @Post('projects/:projectId/rollback')
  rollback(
    @CurrentUser() user: AuthenticatedUser,
    @Param('projectId') projectId: string,
    @Body() body: unknown,
  ) {
    const parsed = rollbackSchema.parse(body);
    return this.deployments.enqueueRollback(user, projectId, parsed.targetDeploymentId);
  }
}
