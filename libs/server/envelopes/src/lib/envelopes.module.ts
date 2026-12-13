import { Module } from '@nestjs/common';
import { EnvelopesService } from './envelopes.service';

@Module({
  providers: [EnvelopesService],
  exports: [EnvelopesService],
})
export class EnvelopesModule {}
