import { Controller, Get, Param, Post } from '@nestjs/common';
import { AuthenticatedUser, CurrentUser, Roles } from '../common/decorators';
import { ServersService } from './servers.service';

@Controller('servers')
export class ServersController {
  constructor(private readonly servers: ServersService) {}

  @Get()
  listServers() {
    return this.servers.listServers();
  }

  @Get(':id')
  getServer(@Param('id') id: string) {
    return this.servers.getServer(id);
  }

  @Roles('ADMIN', 'OPERATOR')
  @Post(':id/sync')
  syncServer(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.servers.syncServer(id, actor);
  }
}
