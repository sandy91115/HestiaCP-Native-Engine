import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { LARAVEL_MAINTENANCE_ACTIONS } from '@deploymgr/shared';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { DeploymentLogsService } from '../deployments/deployment-logs.service';
import { DeploymentsService } from '../deployments/deployments.service';
import { ProjectsService } from '../projects/projects.service';
import { ServersService } from '../servers/servers.service';
import type { VerifiedMcpAuth } from './mcp-tokens.service';

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface McpToolDef {
  name: string;
  description: string;
  requiredScope: 'read' | 'deploy';
  inputSchema: Record<string, unknown>;
}

const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'list_servers',
    description: 'List connected HestiaCP VPS servers, online status, and CPU/RAM/Disk telemetry.',
    requiredScope: 'read',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'list_projects',
    description:
      'List hosted domains/projects accessible to the token owner. Filter optionally by search text, stack, or status (READY, DEPLOYING, ACTIVE, FAILED, SUSPENDED).',
    requiredScope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', description: 'Domain or project name substring' },
        stack: { type: 'string', description: 'Stack filter e.g. LARAVEL, REACT_VITE, NESTJS' },
        status: { type: 'string', description: 'Project status filter e.g. FAILED, ACTIVE' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_project_details',
    description:
      'Get safe metadata for a domain or projectId (stack, branch, autoDeploy, activeReleaseId, env variable key names only — never secret values).',
    requiredScope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID (optional if domain provided)' },
        domain: { type: 'string', description: 'Domain name e.g. lyraengg.com' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_deployments',
    description: 'List recent deployments, optionally filtered by projectId/domain or status.',
    requiredScope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        domain: { type: 'string' },
        status: { type: 'string', description: 'QUEUED, RUNNING, SUCCESS, FAILED' },
        limit: { type: 'number', minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_deployment_logs',
    description: 'Read secret-redacted build and deployment log lines for a deploymentId.',
    requiredScope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        deploymentId: { type: 'string' },
      },
      required: ['deploymentId'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_runtime_logs',
    description:
      'Read live runtime and error logs for a domain (Apache/Nginx/Laravel logs for PHP, journald logs for Node/NestJS/Next SSR).',
    requiredScope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        domain: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'check_dns',
    description: 'Check live DNS A records for a domain and verify whether it points to the VPS.',
    requiredScope: 'read',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        domain: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'trigger_deploy',
    description:
      'Queue a new deployment for a connected domain/project (requires deploy scope and deploy RBAC permission).',
    requiredScope: 'deploy',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        domain: { type: 'string' },
        branch: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'run_laravel_action',
    description:
      'Run a strictly allowlisted Laravel artisan command (migrate, cache_clear, seed, storage_link) on the active release root (requires deploy scope).',
    requiredScope: 'deploy',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        domain: { type: 'string' },
        action: { type: 'string', enum: [...LARAVEL_MAINTENANCE_ACTIONS] },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
  {
    name: 'rollback_release',
    description:
      'Roll back a domain/project to a previous SUCCESS deployment ID (requires deploy scope).',
    requiredScope: 'deploy',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        domain: { type: 'string' },
        targetDeploymentId: { type: 'string' },
      },
      required: ['targetDeploymentId'],
      additionalProperties: false,
    },
  },
];

const listProjectsArgs = z.object({
  search: z.string().max(120).optional(),
  stack: z.string().max(40).optional(),
  status: z.string().max(40).optional(),
});

const projectRefArgs = z.object({
  projectId: z.string().min(1).max(64).optional(),
  domain: z.string().min(3).max(253).optional(),
});

const listDeploymentsArgs = z.object({
  projectId: z.string().min(1).max(64).optional(),
  domain: z.string().min(3).max(253).optional(),
  status: z.string().max(40).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

const deploymentLogArgs = z.object({
  deploymentId: z.string().min(1).max(64),
});

const triggerDeployArgs = projectRefArgs.extend({
  branch: z.string().min(1).max(120).optional(),
});

const laravelActionArgs = projectRefArgs.extend({
  action: z.enum(LARAVEL_MAINTENANCE_ACTIONS),
});

const rollbackArgs = projectRefArgs.extend({
  targetDeploymentId: z.string().min(1).max(64),
});

@Injectable()
export class McpService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly servers: ServersService,
    private readonly projects: ProjectsService,
    private readonly deployments: DeploymentsService,
    private readonly logs: DeploymentLogsService,
    private readonly audit: AuditService,
  ) {}

  private canDeploy(auth: VerifiedMcpAuth): boolean {
    return auth.scopes.includes('deploy') && auth.user.role !== 'VIEWER';
  }

  private getVisibleTools(auth: VerifiedMcpAuth): McpToolDef[] {
    const allowDeploy = this.canDeploy(auth);
    return MCP_TOOLS.filter((t) => t.requiredScope === 'read' || allowDeploy);
  }

  private async resolveProjectId(input: { projectId?: string; domain?: string }): Promise<string> {
    if (input.projectId) return input.projectId;
    if (!input.domain) {
      throw new Error('Provide either projectId or domain');
    }
    const cleanDomain = input.domain.trim().toLowerCase();
    const project = await this.prisma.project.findFirst({
      where: { domain: cleanDomain },
      select: { id: true },
    });
    if (!project) {
      throw new NotFoundException(`Domain "${cleanDomain}" not found`);
    }
    return project.id;
  }

  async handleRpc(auth: VerifiedMcpAuth, req: JsonRpcRequest) {
    const id = req.id ?? null;

    if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      return {
        status: 400,
        body: {
          jsonrpc: '2.0',
          id,
          error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' },
        },
      };
    }

    // Notifications have no response body
    if (req.method.startsWith('notifications/')) {
      return { status: 202, body: null };
    }

    switch (req.method) {
      case 'initialize':
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: '2025-03-26',
              capabilities: { tools: {} },
              serverInfo: {
                name: 'deploymanager-mcp',
                version: '1.0.0',
              },
            },
          },
        };

      case 'ping':
        return { status: 200, body: { jsonrpc: '2.0', id, result: {} } };

      case 'tools/list':
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id,
            result: {
              tools: this.getVisibleTools(auth).map(({ name, description, inputSchema }) => ({
                name,
                description,
                inputSchema,
              })),
            },
          },
        };

      case 'tools/call': {
        const params = req.params ?? {};
        const name = typeof params['name'] === 'string' ? params['name'] : '';
        const rawArgs = (params['arguments'] as Record<string, unknown> | undefined) ?? {};

        try {
          const data = await this.executeTool(auth, name, rawArgs);
          return {
            status: 200,
            body: {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              },
            },
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Tool execution failed';
          return {
            status: 200,
            body: {
              jsonrpc: '2.0',
              id,
              result: {
                isError: true,
                content: [{ type: 'text', text: msg }],
              },
            },
          };
        }
      }

      default:
        return {
          status: 200,
          body: {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Unsupported MCP method: ${req.method}` },
          },
        };
    }
  }

  private async executeTool(
    auth: VerifiedMcpAuth,
    name: string,
    rawArgs: Record<string, unknown>,
  ): Promise<unknown> {
    const def = MCP_TOOLS.find((t) => t.name === name);
    if (!def) {
      throw new ForbiddenException(`Tool "${name}" is not available on DeployManager MCP`);
    }
    if (def.requiredScope === 'deploy' && !this.canDeploy(auth)) {
      throw new ForbiddenException(
        `Tool "${name}" requires a token with "deploy" scope and a non-VIEWER account`,
      );
    }

    switch (name) {
      case 'list_servers':
        return this.servers.listServers();

      case 'list_projects': {
        const args = listProjectsArgs.parse(rawArgs);
        return this.projects.listProjects(auth.user, args);
      }

      case 'get_project_details': {
        const args = projectRefArgs.parse(rawArgs);
        const projectId = await this.resolveProjectId(args);
        const detail = await this.projects.getProjectDetail(auth.user, projectId);
        // Never include SSH public key noise or member emails unnecessarily — env keys only
        return {
          id: detail.id,
          domain: detail.domain,
          name: detail.name,
          hestiaUser: detail.hestiaUser,
          status: detail.status,
          stackType: detail.stackType,
          runtimeKind: detail.runtimeKind,
          branch: detail.branch,
          repoUrl: detail.repoUrl,
          autoDeploy: detail.autoDeploy,
          sslEnabled: detail.sslEnabled,
          assignedPort: detail.assignedPort,
          activeReleaseId: detail.activeReleaseId,
          lastDeployedAt: detail.lastDeployedAt,
          lastError: detail.lastError,
          envKeys: detail.envVariables.map((v) => v.key),
          recentDeployments: detail.deployments.slice(0, 10).map((d) => ({
            id: d.id,
            releaseId: d.releaseId,
            status: d.status,
            trigger: d.trigger,
            branch: d.branch,
            commitSha: d.commitSha,
            commitMessage: d.commitMessage,
            errorSummary: d.errorSummary,
            executionMs: d.executionMs,
            createdAt: d.createdAt,
          })),
        };
      }

      case 'list_deployments': {
        const args = listDeploymentsArgs.parse(rawArgs);
        const projectId =
          args.projectId || args.domain ? await this.resolveProjectId(args) : undefined;
        return this.deployments.listDeployments(auth.user, {
          projectId,
          status: args.status,
          take: args.limit ?? 20,
        });
      }

      case 'get_deployment_logs': {
        const args = deploymentLogArgs.parse(rawArgs);
        const dep = await this.deployments.getDeployment(auth.user, args.deploymentId);
        const logLines = await this.logs.getPersistedLogs(dep.id);
        return {
          deploymentId: dep.id,
          domain: dep.project.domain,
          status: dep.status,
          errorSummary: dep.errorSummary,
          logs: logLines,
        };
      }

      case 'get_runtime_logs': {
        const args = projectRefArgs.parse(rawArgs);
        const projectId = await this.resolveProjectId(args);
        return this.projects.getProjectRuntimeLogs(auth.user, projectId);
      }

      case 'check_dns': {
        const args = projectRefArgs.parse(rawArgs);
        const projectId = await this.resolveProjectId(args);
        return this.projects.checkDns(auth.user, projectId);
      }

      case 'trigger_deploy': {
        const args = triggerDeployArgs.parse(rawArgs);
        const projectId = await this.resolveProjectId(args);
        const dep = await this.deployments.enqueueDeploy({
          projectId,
          trigger: 'MANUAL',
          actor: auth.user,
          branch: args.branch,
        });
        await this.audit.log({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: 'mcp.trigger_deploy',
          resourceType: 'deployment',
          resourceId: dep.id,
          metadata: { mcpTokenId: auth.tokenId, mcpTokenName: auth.tokenName, projectId },
        });
        return dep;
      }

      case 'run_laravel_action': {
        const args = laravelActionArgs.parse(rawArgs);
        const projectId = await this.resolveProjectId(args);
        const res = await this.projects.runLaravelAction(auth.user, projectId, args.action);
        await this.audit.log({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: 'mcp.laravel_action',
          resourceType: 'project',
          resourceId: projectId,
          metadata: {
            mcpTokenId: auth.tokenId,
            mcpTokenName: auth.tokenName,
            action: args.action,
            exitCode: res.exitCode,
          },
        });
        return res;
      }

      case 'rollback_release': {
        const args = rollbackArgs.parse(rawArgs);
        const projectId = await this.resolveProjectId(args);
        const dep = await this.deployments.enqueueRollback(
          auth.user,
          projectId,
          args.targetDeploymentId,
        );
        await this.audit.log({
          actorId: auth.user.id,
          actorEmail: auth.user.email,
          action: 'mcp.rollback_release',
          resourceType: 'deployment',
          resourceId: dep.id,
          metadata: {
            mcpTokenId: auth.tokenId,
            mcpTokenName: auth.tokenName,
            targetDeploymentId: args.targetDeploymentId,
          },
        });
        return dep;
      }

      default:
        throw new ForbiddenException(`Tool "${name}" is not allowed`);
    }
  }
}
