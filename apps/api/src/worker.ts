import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';

// Force embedded worker registration when running dedicated worker entrypoint
process.env['RUN_EMBEDDED_WORKER'] = 'true';

async function bootstrapWorker() {
  const { AppModule } = await import('./app.module');
  const logger = new Logger('DeployManagerWorker');
  const app = await NestFactory.createApplicationContext(AppModule);
  app.enableShutdownHooks();
  logger.log('DeployManager BullMQ Deployment Worker started and listening for jobs');
}

void bootstrapWorker();
