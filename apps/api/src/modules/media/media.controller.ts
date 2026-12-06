import type { Request, Response } from 'express';
import { MediaService } from './media.service';

export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  public uploadProductImages = async (req: Request, res: Response): Promise<void> => {
    const files = Array.isArray(req.files) ? req.files : [];
    const altText = typeof req.body?.altText === 'string' ? req.body.altText : undefined;
    const isPrimaryRaw = req.body?.isPrimary;
    const isPrimary = isPrimaryRaw === true || isPrimaryRaw === 'true';

    const images = await this.mediaService.uploadProductImages(
      req.user!.id,
      String(req.params.id),
      files.map((f) => ({ buffer: f.buffer })),
      { altText, isPrimary },
      req.ip,
    );

    res.status(201).json({
      success: true,
      data: { images },
    });
  };

  public setPrimaryImage = async (req: Request, res: Response): Promise<void> => {
    const image = await this.mediaService.setPrimaryImage(
      req.user!.id,
      String(req.params.id),
      String(req.params.imageId),
      req.ip,
    );

    res.status(200).json({
      success: true,
      data: { image },
    });
  };

  public updateImage = async (req: Request, res: Response): Promise<void> => {
    const image = await this.mediaService.updateImage(
      req.user!.id,
      String(req.params.id),
      String(req.params.imageId),
      req.body,
      req.ip,
    );

    res.status(200).json({
      success: true,
      data: { image },
    });
  };

  public deleteImage = async (req: Request, res: Response): Promise<void> => {
    await this.mediaService.deleteImage(
      req.user!.id,
      String(req.params.id),
      String(req.params.imageId),
      req.ip,
    );

    res.status(200).json({
      success: true,
      data: { deleted: true },
    });
  };
}
