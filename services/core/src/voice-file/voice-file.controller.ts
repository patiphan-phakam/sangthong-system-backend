import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Res,
} from '@nestjs/common';
import { VoiceFileService } from './voice-file.service';
import { Response } from 'express';
import * as fs from 'fs';
import * as path from 'path';

@Controller('voice-file')
export class VoiceFileController {
  constructor(private readonly voiceFileService: VoiceFileService) {}

  @Get('mp3/success')
  async success(@Res() res: Response): Promise<void> {
    const filePath = path.join(
      process.cwd(),
      'src/voice-file/voices/correct-choice-43861.mp3',
    );
    if (!fs.existsSync(filePath)) {
      res.status(404).send('File not found');
      return;
    }

    const fileStream = fs.createReadStream(filePath);

    res.set({
      'Content-Type': 'audio/mpeg',
      'Content-Disposition': 'inline; filename="correct-choice-43861.mp3"',
    });

    fileStream.pipe(res);
  }

  @Get('mp3/fail')
  async fail(@Res() res: Response): Promise<void> {
    const filePath = path.join(
      process.cwd(),
      'src/voice-file/voices/wronganswer-37702.mp3',
    );
    if (!fs.existsSync(filePath)) {
      res.status(404).send('File not found');
      return;
    }

    const fileStream = fs.createReadStream(filePath);

    res.set({
      'Content-Type': 'audio/mpeg',
      'Content-Disposition': 'inline; filename="wronganswer-37702.mp3"',
    });

    fileStream.pipe(res);
  }
}
