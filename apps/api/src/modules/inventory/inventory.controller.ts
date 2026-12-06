import type { Request, Response } from 'express';
import type { BatchStatus, InventoryMovementType, InventoryReferenceType } from '@prisma/client';
import { InventoryService } from './inventory.service';

export class InventoryController {
  constructor(private readonly inventoryService = new InventoryService()) {}

  public receiveBatch = async (req: Request, res: Response): Promise<void> => {
    const batch = await this.inventoryService.receiveBatch(req.user!.id, req.body, req.ip);
    res.status(201).json({ success: true, data: { batch } });
  };

  public adjustInventory = async (req: Request, res: Response): Promise<void> => {
    const movement = await this.inventoryService.adjustInventory(req.user!.id, req.body, req.ip);
    res.status(200).json({ success: true, data: { movement } });
  };

  public updateBatchStatus = async (req: Request, res: Response): Promise<void> => {
    const batch = await this.inventoryService.updateBatchStatus(
      req.user!.id,
      String(req.params.batchId),
      req.body,
      req.ip,
    );
    res.status(200).json({ success: true, data: { batch } });
  };

  public sweepExpiredBatches = async (req: Request, res: Response): Promise<void> => {
    const result = await this.inventoryService.sweepExpiredBatches(req.user!.id, req.ip);
    res.status(200).json({ success: true, data: result });
  };

  public listBatches = async (req: Request, res: Response): Promise<void> => {
    const q = req.validatedQuery as {
      page: number;
      limit: number;
      productId?: string;
      status?: BatchStatus;
      expiringWithinDays?: number;
    };
    const result = await this.inventoryService.listBatches(q);
    res.status(200).json({ success: true, data: result.items, meta: result.meta });
  };

  public getAlerts = async (_req: Request, res: Response): Promise<void> => {
    const alerts = await this.inventoryService.getInventoryAlerts();
    res.status(200).json({ success: true, data: alerts });
  };

  public listMovements = async (req: Request, res: Response): Promise<void> => {
    const q = req.validatedQuery as {
      page: number;
      limit: number;
      productId?: string;
      batchId?: string;
      movementType?: InventoryMovementType;
      referenceType?: InventoryReferenceType;
    };
    const result = await this.inventoryService.listMovements(q);
    res.status(200).json({ success: true, data: result.items, meta: result.meta });
  };
}

