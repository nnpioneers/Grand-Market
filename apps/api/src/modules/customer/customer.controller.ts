import type { Request, Response } from 'express';
import { CustomerService } from './customer.service';

export class CustomerController {
  constructor(private readonly customerService = new CustomerService()) {}

  public getProfile = async (req: Request, res: Response): Promise<void> => {
    const profile = await this.customerService.getProfile(req.user!.id);
    res.status(200).json({ success: true, data: { profile } });
  };

  public updateProfile = async (req: Request, res: Response): Promise<void> => {
    const profile = await this.customerService.updateProfile(req.user!.id, req.body);
    res.status(200).json({ success: true, data: { profile } });
  };

  public listAddresses = async (req: Request, res: Response): Promise<void> => {
    const addresses = await this.customerService.listAddresses(req.user!.id);
    res.status(200).json({ success: true, data: { addresses } });
  };

  public createAddress = async (req: Request, res: Response): Promise<void> => {
    const address = await this.customerService.createAddress(req.user!.id, req.body);
    res.status(201).json({ success: true, data: { address } });
  };

  public updateAddress = async (req: Request, res: Response): Promise<void> => {
    const address = await this.customerService.updateAddress(
      req.user!.id,
      String(req.params.id),
      req.body,
    );
    res.status(200).json({ success: true, data: { address } });
  };

  public setDefaultAddress = async (req: Request, res: Response): Promise<void> => {
    const address = await this.customerService.setDefaultAddress(
      req.user!.id,
      String(req.params.id),
    );
    res.status(200).json({ success: true, data: { address } });
  };

  public deleteAddress = async (req: Request, res: Response): Promise<void> => {
    await this.customerService.deleteAddress(req.user!.id, String(req.params.id));
    res.status(200).json({ success: true, data: { deleted: true } });
  };
}
