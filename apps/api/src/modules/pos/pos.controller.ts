import type { Request, Response } from 'express';
import type {
  PosHeldBillStatus,
  PosPaymentMethod,
  PosReturnDisposition,
  PosSaleStatus,
  PosShiftStatus,
  UserRole,
} from '@grand-market/shared';
import { PosHeldService } from './pos.held.service';
import { PosReturnService } from './pos.return.service';
import { PosService } from './pos.service';
import { PosShiftService } from './pos.shift.service';

export class PosController {
  constructor(
    private readonly posService = new PosService(),
    private readonly posShiftService = new PosShiftService(),
    private readonly posHeldService = new PosHeldService(),
    private readonly posReturnService = new PosReturnService(),
  ) {}

  private getActor(req: Request): { id: string; role: UserRole } {
    return {
      id: req.user!.id,
      role: req.user!.role as UserRole,
    };
  }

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

  public createBill = async (req: Request, res: Response): Promise<void> => {
    const result = await this.posService.createPosBill(this.getActor(req), req.body, req.ip);
    res.status(result.isIdempotentReplay ? 200 : 201).json({
      success: true,
      data: result,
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
      shiftId?: string;
      fromDate?: string;
      toDate?: string;
    };
    const result = await this.posService.listBillingHistory(this.getActor(req), query);
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.meta,
    });
  };

  public getBillById = async (req: Request, res: Response): Promise<void> => {
    const bill = await this.posService.getSaleById(this.getActor(req), String(req.params.id));
    res.status(200).json({
      success: true,
      data: { bill },
    });
  };

  public getBillReceipt = async (req: Request, res: Response): Promise<void> => {
    const receipt = await this.posService.getBillReceipt(this.getActor(req), String(req.params.id));
    res.status(200).json({
      success: true,
      data: { receipt },
    });
  };

  public reprintBillReceipt = async (req: Request, res: Response): Promise<void> => {
    const receipt = await this.posService.reprintBillReceipt(
      this.getActor(req),
      String(req.params.id),
      req.ip,
    );
    res.status(200).json({
      success: true,
      data: { receipt },
    });
  };

  public openShift = async (req: Request, res: Response): Promise<void> => {
    const shift = await this.posShiftService.openShift(this.getActor(req), req.body, req.ip);
    res.status(201).json({
      success: true,
      data: { shift },
    });
  };

  public getActiveShift = async (req: Request, res: Response): Promise<void> => {
    const shift = await this.posShiftService.getActiveShift(req.user!.id);
    res.status(200).json({
      success: true,
      data: { shift },
    });
  };

  public listShifts = async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as {
      page: number;
      limit: number;
      status?: PosShiftStatus;
      cashierId?: string;
      fromDate?: string;
      toDate?: string;
    };
    const result = await this.posShiftService.listShifts(this.getActor(req), query);
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.meta,
    });
  };

  public getShiftById = async (req: Request, res: Response): Promise<void> => {
    const shift = await this.posShiftService.getShiftById(
      this.getActor(req),
      String(req.params.id),
    );
    res.status(200).json({
      success: true,
      data: { shift },
    });
  };

  public recordCashMovement = async (req: Request, res: Response): Promise<void> => {
    const result = await this.posShiftService.recordCashMovement(
      this.getActor(req),
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(201).json({
      success: true,
      data: result,
    });
  };

  public closeShift = async (req: Request, res: Response): Promise<void> => {
    const shift = await this.posShiftService.closeShift(
      this.getActor(req),
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(200).json({
      success: true,
      data: { shift },
    });
  };

  public listHeldBills = async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as {
      page: number;
      limit: number;
      status?: PosHeldBillStatus;
      shiftId?: string;
    };
    const result = await this.posHeldService.listHeldBills(this.getActor(req), query);
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.meta,
    });
  };

  public saveHeldBill = async (req: Request, res: Response): Promise<void> => {
    const heldBill = await this.posHeldService.saveHeldBill(this.getActor(req), req.body, req.ip);
    res.status(201).json({
      success: true,
      data: { heldBill },
    });
  };

  public getHeldBillById = async (req: Request, res: Response): Promise<void> => {
    const heldBill = await this.posHeldService.getHeldBill(
      this.getActor(req),
      String(req.params.id),
    );
    res.status(200).json({
      success: true,
      data: { heldBill },
    });
  };

  public updateHeldBill = async (req: Request, res: Response): Promise<void> => {
    const heldBill = await this.posHeldService.updateHeldBill(
      this.getActor(req),
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(200).json({
      success: true,
      data: { heldBill },
    });
  };

  public resumeHeldBill = async (req: Request, res: Response): Promise<void> => {
    const result = await this.posHeldService.resumeHeldBill(
      this.getActor(req),
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(200).json({
      success: true,
      data: result,
    });
  };

  public cancelHeldBill = async (req: Request, res: Response): Promise<void> => {
    const heldBill = await this.posHeldService.cancelHeldBill(
      this.getActor(req),
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(200).json({
      success: true,
      data: { heldBill },
    });
  };

  public lookupSaleForReturn = async (req: Request, res: Response): Promise<void> => {
    const invoiceNumber = String(req.query.invoiceNumber ?? '');
    const eligibility = await this.posReturnService.lookupSaleForReturn(
      this.getActor(req),
      invoiceNumber,
    );
    res.status(200).json({
      success: true,
      data: { eligibility },
    });
  };

  public getBillReturnEligibility = async (req: Request, res: Response): Promise<void> => {
    const eligibility = await this.posReturnService.getBillReturnEligibility(
      this.getActor(req),
      String(req.params.id),
    );
    res.status(200).json({
      success: true,
      data: { eligibility },
    });
  };

  public previewReturn = async (req: Request, res: Response): Promise<void> => {
    const preview = await this.posReturnService.previewReturn(
      this.getActor(req),
      String(req.params.id),
      req.body,
    );
    res.status(200).json({
      success: true,
      data: { preview },
    });
  };

  public createReturn = async (req: Request, res: Response): Promise<void> => {
    const result = await this.posReturnService.createReturn(
      this.getActor(req),
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(result.isIdempotentReplay ? 200 : 201).json({
      success: true,
      data: result,
    });
  };

  public listReturns = async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as {
      page: number;
      limit: number;
      returnNumber?: string;
      invoiceNumber?: string;
      cashierId?: string;
      disposition?: PosReturnDisposition;
      fromDate?: string;
      toDate?: string;
    };
    const result = await this.posReturnService.listReturns(this.getActor(req), query);
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.meta,
    });
  };

  public getReturnById = async (req: Request, res: Response): Promise<void> => {
    const posReturn = await this.posReturnService.getReturnById(
      this.getActor(req),
      String(req.params.id),
    );
    res.status(200).json({
      success: true,
      data: { posReturn },
    });
  };

  public getRefundById = async (req: Request, res: Response): Promise<void> => {
    const refund = await this.posReturnService.getRefundById(
      this.getActor(req),
      String(req.params.id),
    );
    res.status(200).json({
      success: true,
      data: { refund },
    });
  };

  public voidBill = async (req: Request, res: Response): Promise<void> => {
    const result = await this.posReturnService.voidBill(
      this.getActor(req),
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(200).json({
      success: true,
      data: result,
    });
  };
}
