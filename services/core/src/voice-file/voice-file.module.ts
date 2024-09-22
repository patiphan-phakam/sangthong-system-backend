import { Module } from '@nestjs/common';
import { VoiceFileService } from './voice-file.service';
import { VoiceFileController } from './voice-file.controller';

@Module({
  controllers: [VoiceFileController],
  providers: [VoiceFileService]
})
export class VoiceFileModule {}
