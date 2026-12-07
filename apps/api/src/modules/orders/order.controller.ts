import type { Request, Response } from 'express';
import type { OrderStatus } from '@prisma/client';
import { OrderService } from './order.service';

export class OrderController {
  constructor(private readonly orderService = new OrderService()) {}

  public placeOrder = async (req: Request, res: Response): Promise<void> => {
    const result = await this.orderService.placeOrder(req.user!.id, req.body, req.ip);
    res.status(result.idempotentReplay ? 200 : 201).json({
      success: true,
      data: {
        order: result.order,
        idempotentReplay: result.idempotentReplay,
      },
    });
  };

  public listOrders = async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as {
      page: number;
      limit: number;
      status?: OrderStatus;
    };
    const result = await this.orderService.listCustomerOrders(req.user!.id, query);
    res.status(200).json({
      success: true,
      data: result.items,
      meta: result.meta,
    });
  };

  public getOrderById = async (req: Request, res: Response): Promise<void> => {
    const order = await this.orderService.getCustomerOrderById(req.user!.id, String(req.params.id));
    res.status(200).json({
      success: true,
      data: { order },
    });
  };

  public cancelOrder = async (req: Request, res: Response): Promise<void> => {
    const result = await this.orderService.cancelCustomerOrder(
      req.user!.id,
      String(req.params.id),
      req.body ?? {},
      req.ip,
    );
    res.status(200).json({
      success: true,
      data: {
        order: result.order,
        idempotentReplay: result.idempotentReplay,
      },
    });
  };
}
