import * as fs from 'node:fs';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { Express, NextFunction, Request, Response } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ZodExceptionFilter } from './common/zod-exception.filter';

async function bootstrap() {
  const logger = new Logger('DeployManagerAPI');
  const app = await NestFactory.create(AppModule, {
    rawBody: true,
  });

  const config = app.get(ConfigService);
  const port = Number(config.get<string>('API_PORT') ?? 4000);
  const host = config.get<string>('API_HOST') ?? '127.0.0.1';
  const appOrigin = config.get<string>('APP_ORIGIN') ?? 'http://localhost:5173';
  const isProd = config.get<string>('NODE_ENV') === 'production';

  const httpAdapter = app.getHttpAdapter().getInstance() as Express;
  httpAdapter.set('trust proxy', 1);

  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ZodExceptionFilter());

  app.use(
    helmet({
      contentSecurityPolicy: isProd
        ? {
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'"],
              styleSrc: ["'self'", "'unsafe-inline'"],
              fontSrc: ["'self'"],
              imgSrc: ["'self'", 'data:'],
              connectSrc: ["'self'"],
              frameAncestors: ["'none'"],
              objectSrc: ["'none'"],
              baseUri: ["'none'"],
            },
          }
        : false,
      frameguard: { action: 'deny' },
    }),
  );

  // Skip gzip compression on Server-Sent Events streams so live log chunks flush immediately
  app.use(
    compression({
      filter: (req, res) => {
        if (req.headers.accept === 'text/event-stream' || req.path.endsWith('/stream')) {
          return false;
        }
        return compression.filter(req, res);
      },
    }),
  );

  app.use(cookieParser());
  app.enableCors({
    origin: appOrigin,
    credentials: true,
  });

  // In production, serve compiled React dashboard directly from NestJS on the same origin
  const webDistDir = path.resolve(
    __dirname,
    config.get<string>('WEB_DIST_DIR') ?? '../../web/dist',
  );
  if (fs.existsSync(path.join(webDistDir, 'index.html'))) {
    httpAdapter.use(express.static(webDistDir, { maxAge: '7d', index: false }));
    httpAdapter.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        res.sendFile(path.join(webDistDir, 'index.html'));
        return;
      }
      next();
    });
    logger.log(`Serving production dashboard bundle from ${webDistDir}`);
  }

  await app.listen(port, host);
  logger.log(`DeployManager API running on http://${host}:${port}/api`);
}

void bootstrap();
