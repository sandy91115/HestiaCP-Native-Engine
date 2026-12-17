import { Global, Module } from '@nestjs/common';
import { BrokerClientService } from './broker-client.service';

@Global()
@Module({
  providers: [BrokerClientService],
  exports: [BrokerClientService],
})
export class BrokerModule {}
