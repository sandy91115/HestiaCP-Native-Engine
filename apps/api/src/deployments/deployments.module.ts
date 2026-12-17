import { BullModule } from '@nestjs/bullmq';
import { forwardRef, Module } from '@nestjs/common';
import { GitHubModule } from '../github/github.module';
import { ProjectsModule } from '../projects/projects.module';
import { DeploymentLogsService } from './deployment-logs.service';
import { DeploymentsController } from './deployments.controller';
import { DeploymentsProcessor } from './deployments.processor';
import { DEPLOYMENTS_QUEUE, DeploymentsService } from './deployments.service';

const runEmbeddedWorker = process.env['RUN_EMBEDDED_WORKER'] !== 'false';

@Module({
  imports: [
    BullModule.registerQueue({ name: DEPLOYMENTS_QUEUE }),
    ProjectsModule,
    forwardRef(() => GitHubModule),
  ],
  controllers: [DeploymentsController],
  providers: [
    DeploymentsService,
    DeploymentLogsService,
    ...(runEmbeddedWorker ? [DeploymentsProcessor] : []),
  ],
  exports: [DeploymentsService, DeploymentLogsService],
})
export class DeploymentsModule {}
