import type { Request, Response } from 'express';
import type { UserRole } from '@prisma/client';
import type { PosPaymentMethod, PosSaleStatus } from '@grand-market/shared';
import { PosService } from './pos.service';

export class PosController {
  constructor(private readonly posService = new PosService()) {}

  public getSession = async (req: Request, res: Response): Promise<void> => {
    const staff = await this.posService.getStaffSessionContext(req.user!.id);
    res.status(200).json({
      success: true,
      data: { staff },
    });
  };

  public lookupProduct = async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as { barcode?: string; productId?: string };
    const product = await this.posService.lookupProduct(query);
    res.status(200).json({
      success: true,
      data: { product },
    });
  };

  public searchProducts = async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as {
      page: number;
      limit: number;
      q?: string;
      category?: string;
      inStock?: boolean;
    };
    const result = await this.posService.searchProducts(query);
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.meta,
    });
  };

  public previewBill = async (req: Request, res: Response): Promise<void> => {
    const preview = await this.posService.previewBill(req.body);
    res.status(200).json({
      success: true,
      data: { preview },
    });
  };

  public listBills = async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as {
      page: number;
      limit: number;
      invoiceNumber?: string;
      status?: PosSaleStatus;
      paymentMethod?: PosPaymentMethod;
      cashierId?: string;
      fromDate?: string;
      toDate?: string;
    };
    const result = await this.posService.listBillingHistory(
      { id: req.user!.id, role: req.user!.role as UserRole },
      query,
    );
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.meta,
    });
  };

  public getBillById = async (req: Request, res: Response): Promise<void> => {
    const bill = await this.posService.getSaleById(
      { id: req.user!.id, role: req.user!.role as UserRole },
      String(req.params.id),
    );
    res.status(200).json({
      success: true,
      data: { bill },
    });
  };
}
