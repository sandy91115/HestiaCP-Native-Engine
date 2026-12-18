import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import {
  domainSchema,
  envKeySchema,
  GIT_AUTH_MODES,
  gitBranchSchema,
  gitRepoUrlSchema,
  healthPathSchema,
  hestiaUserSchema,
  LARAVEL_MAINTENANCE_ACTIONS,
  phpVersionSchema,
  rootDirectorySchema,
  STACK_TYPES,
} from '@deploymgr/shared';
import { AuthenticatedUser, CurrentUser, Roles } from '../common/decorators';
import { ProjectsService } from './projects.service';

const createProjectSchema = z.object({
  serverId: z.string().min(1),
  name: z.string().min(2).max(120),
  domain: domainSchema,
  hestiaUser: hestiaUserSchema,
  provisionInHestia: z.boolean().default(false),
  enableSsl: z.boolean().default(true),
  stackType: z.enum(STACK_TYPES),
  phpVersion: phpVersionSchema.nullable().optional(),
  gitAuthMode: z.enum(GIT_AUTH_MODES).default('GITHUB_APP'),
  repoUrl: gitRepoUrlSchema.nullable().optional(),
  githubRepoFullName: z.string().max(200).nullable().optional(),
  branch: gitBranchSchema.default('main'),
  rootDirectory: rootDirectorySchema.default(''),
  autoDeploy: z.boolean().default(true),
  installCommand: z.string().max(1000).nullable().optional(),
  buildCommand: z.string().max(1000).nullable().optional(),
  startCommand: z.string().max(1000).nullable().optional(),
  outputDirectory: z.string().max(200).nullable().optional(),
  healthCheckPath: healthPathSchema.optional(),
  runLaravelMigrations: z.boolean().optional(),
  httpsToken: z.string().max(4096).optional(),
});

const updateProjectSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  stackType: z.enum(STACK_TYPES).optional(),
  phpVersion: phpVersionSchema.nullable().optional(),
  gitAuthMode: z.enum(GIT_AUTH_MODES).optional(),
  repoUrl: gitRepoUrlSchema.nullable().optional(),
  githubRepoFullName: z.string().max(200).nullable().optional(),
  branch: gitBranchSchema.optional(),
  rootDirectory: rootDirectorySchema.optional(),
  autoDeploy: z.boolean().optional(),
  installCommand: z.string().max(1000).nullable().optional(),
  buildCommand: z.string().max(1000).nullable().optional(),
  startCommand: z.string().max(1000).nullable().optional(),
  outputDirectory: z.string().max(200).nullable().optional(),
  sharedPaths: z.array(z.string().max(200)).max(20).optional(),
  healthCheckPath: healthPathSchema.optional(),
  healthCheckTimeout: z.number().int().min(5).max(180).optional(),
  runLaravelMigrations: z.boolean().optional(),
  httpsToken: z.string().max(4096).nullable().optional(),
});

const upsertEnvSchema = z.object({
  variables: z
    .array(
      z.object({
        key: envKeySchema,
        value: z.string().max(16384),
        isSecret: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(200),
});

const membersSchema = z.object({
  members: z.array(
    z.object({
      userId: z.string().min(1),
      canDeploy: z.boolean().default(true),
      canEditEnv: z.boolean().default(false),
    }),
  ),
});

const laravelActionSchema = z.object({
  action: z.enum(LARAVEL_MAINTENANCE_ACTIONS),
});

@Controller()
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get('dashboard/summary')
  getDashboardSummary(@CurrentUser() user: AuthenticatedUser) {
    return this.projects.getDashboardSummary(user);
  }

  @Get('projects')
  listProjects(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
    @Query('stack') stack?: string,
    @Query('status') status?: string,
    @Query('serverId') serverId?: string,
  ) {
    return this.projects.listProjects(user, { search, stack, status, serverId });
  }

  @Get('projects/:id')
  getProject(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.projects.getProjectDetail(user, id);
  }

  @Roles('ADMIN', 'OPERATOR')
  @Post('projects')
  createProject(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = createProjectSchema.parse(body);
    return this.projects.createProject(user, parsed);
  }

  @Roles('ADMIN', 'OPERATOR')
  @Patch('projects/:id')
  updateProject(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = updateProjectSchema.parse(body);
    return this.projects.updateProject(user, id, parsed);
  }

  @Roles('ADMIN')
  @Delete('projects/:id')
  deleteProject(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.projects.deleteProject(user, id);
  }

  @Roles('ADMIN', 'OPERATOR')
  @Post('projects/:id/ssh-key')
  generateSshKey(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.projects.generateSshKey(user, id);
  }

  @Roles('ADMIN', 'OPERATOR')
  @Post('projects/:id/webhook-secret')
  rotateWebhookSecret(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.projects.rotateWebhookSecret(user, id);
  }

  @Roles('ADMIN', 'OPERATOR')
  @Post('projects/:id/ssl')
  enableSsl(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.projects.enableSsl(user, id);
  }

  @Get('projects/:id/dns')
  checkDns(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.projects.checkDns(user, id);
  }

  @Put('projects/:id/env')
  upsertEnv(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = upsertEnvSchema.parse(body);
    return this.projects.upsertEnvVariables(user, id, parsed.variables);
  }

  @Delete('projects/:id/env/:key')
  deleteEnv(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('key') key: string,
  ) {
    return this.projects.deleteEnvVariable(user, id, key);
  }

  @Roles('ADMIN', 'OPERATOR')
  @Put('projects/:id/members')
  setMembers(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = membersSchema.parse(body);
    return this.projects.setProjectMembers(user, id, parsed.members);
  }

  @Post('projects/:id/restart')
  restartApp(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.projects.restartProjectApp(user, id);
  }

  @Get('projects/:id/runtime-logs')
  runtimeLogs(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.projects.getProjectRuntimeLogs(user, id);
  }

  @Post('projects/:id/laravel-action')
  runLaravelAction(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    const parsed = laravelActionSchema.parse(body);
    return this.projects.runLaravelAction(user, id, parsed.action);
  }
}
