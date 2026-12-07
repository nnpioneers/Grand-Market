import type { Request, Response } from 'express';
import type { FulfillmentType } from '@grand-market/shared';
import { CartService } from './cart.service';

export class CartController {
  constructor(private readonly cartService = new CartService()) {}

  public getCart = async (req: Request, res: Response): Promise<void> => {
    const query = req.validatedQuery as { fulfillmentType: FulfillmentType } | undefined;
    const cart = await this.cartService.getCart(req.user!.id, query?.fulfillmentType);
    res.status(200).json({ success: true, data: { cart } });
  };

  public addCartItem = async (req: Request, res: Response): Promise<void> => {
    const cart = await this.cartService.upsertCartItem(req.user!.id, req.body, 'ADD');
    res.status(200).json({ success: true, data: { cart } });
  };

  public setCartItem = async (req: Request, res: Response): Promise<void> => {
    const cart = await this.cartService.upsertCartItem(req.user!.id, req.body, 'SET');
    res.status(200).json({ success: true, data: { cart } });
  };

  public removeCartItem = async (req: Request, res: Response): Promise<void> => {
    const cart = await this.cartService.removeCartItem(req.user!.id, String(req.params.productId));
    res.status(200).json({ success: true, data: { cart } });
  };

  public clearCart = async (req: Request, res: Response): Promise<void> => {
    const cart = await this.cartService.clearCart(req.user!.id);
    res.status(200).json({ success: true, data: { cart } });
  };

  public mergeGuestCart = async (req: Request, res: Response): Promise<void> => {
    const result = await this.cartService.mergeGuestCart(req.user!.id, req.body.items);
    res.status(200).json({ success: true, data: result });
  };
}
