import type { Request, Response } from 'express';
import { AdminService } from './admin.service';

export class AdminController {
  constructor(private readonly adminService = new AdminService()) {}

  public getOverview = async (_req: Request, res: Response): Promise<void> => {
    const overview = await this.adminService.getOverview();
    res.status(200).json({ success: true, data: { overview } });
  };

  public listEmployees = async (_req: Request, res: Response): Promise<void> => {
    const employees = await this.adminService.listEmployees();
    res.status(200).json({ success: true, data: { employees } });
  };

  public createEmployee = async (req: Request, res: Response): Promise<void> => {
    const employee = await this.adminService.createEmployee(req.user!.id, req.body, req.ip);
    res.status(201).json({ success: true, data: { employee } });
  };

  public updateEmployeeStatus = async (req: Request, res: Response): Promise<void> => {
    const employee = await this.adminService.updateEmployeeStatus(
      req.user!.id,
      String(req.params.id),
      req.body.isActive,
      req.ip,
    );
    res.status(200).json({ success: true, data: { employee } });
  };
}
