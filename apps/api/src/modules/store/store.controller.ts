import type { Request, Response } from 'express';
import { StoreService } from './store.service';

export class StoreController {
  constructor(private readonly storeService = new StoreService()) {}

  public getPublicConfig = async (_req: Request, res: Response): Promise<void> => {
    const config = await this.storeService.getPublicConfig();
    res.status(200).json({ success: true, data: { config } });
  };
}
