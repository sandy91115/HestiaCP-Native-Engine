import { Body, Controller, Delete, Get, Headers, Param, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedUser, CurrentUser, Public } from '../common/decorators';
import { MCP_SCOPES, McpTokensService } from './mcp-tokens.service';
import { type JsonRpcRequest, McpService } from './mcp.service';

const createTokenSchema = z.object({
  name: z.string().min(2).max(80),
  scopes: z.array(z.enum(MCP_SCOPES)).min(1).max(2).default(['read']),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});

@Controller()
export class McpController {
  constructor(
    private readonly tokens: McpTokensService,
    private readonly mcp: McpService,
  ) {}

  // ========================================================================
  // Session-authenticated Token Management Endpoints (Settings UI)
  // ========================================================================

  @Get('mcp/tokens')
  listTokens(@CurrentUser() user: AuthenticatedUser) {
    return this.tokens.listTokens(user.id);
  }

  @Post('mcp/tokens')
  createToken(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const parsed = createTokenSchema.parse(body);
    return this.tokens.createToken(user, parsed);
  }

  @Delete('mcp/tokens/:id')
  revokeToken(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.tokens.revokeToken(user, id);
  }

  // ========================================================================
  // Bearer-authenticated MCP Streamable HTTP Endpoint (Cursor / Antigravity / Claude)
  // ========================================================================

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('mcp')
  async handleMcpRequest(
    @Headers('authorization') authHeader: string | undefined,
    @Body() body: JsonRpcRequest,
    @Res() res: Response,
  ) {
    const auth = await this.tokens.verifyBearerToken(authHeader);
    const result = await this.mcp.handleRpc(auth, body ?? {});
    if (result.status === 202 || result.body === null) {
      res.status(202).end();
      return;
    }
    res.status(result.status).json(result.body);
  }
}
