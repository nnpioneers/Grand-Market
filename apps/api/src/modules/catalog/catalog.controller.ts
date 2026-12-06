import type { Request, Response } from 'express';
import {
  CatalogService,
  type AdminProductQueryInput,
  type PublicProductQueryInput,
} from './catalog.service';

export class CatalogController {
  constructor(private readonly catalogService = new CatalogService()) {}

  public listAdminCategories = async (_req: Request, res: Response): Promise<void> => {
    const categories = await this.catalogService.listAdminCategories();
    res.status(200).json({ success: true, data: { categories } });
  };

  public createCategory = async (req: Request, res: Response): Promise<void> => {
    const category = await this.catalogService.createCategory(req.user!.id, req.body, req.ip);
    res.status(201).json({ success: true, data: { category } });
  };

  public updateCategory = async (req: Request, res: Response): Promise<void> => {
    const category = await this.catalogService.updateCategory(
      req.user!.id,
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(200).json({ success: true, data: { category } });
  };

  public deleteCategory = async (req: Request, res: Response): Promise<void> => {
    await this.catalogService.deleteCategory(req.user!.id, String(req.params.id), req.ip);
    res.status(200).json({ success: true, data: { deleted: true } });
  };

  public listAdminProducts = async (req: Request, res: Response): Promise<void> => {
    const result = await this.catalogService.listAdminProducts(
      req.validatedQuery as AdminProductQueryInput,
    );
    res.status(200).json({ success: true, data: result.items, meta: result.meta });
  };

  public getAdminProductById = async (req: Request, res: Response): Promise<void> => {
    const product = await this.catalogService.getAdminProductById(String(req.params.id));
    res.status(200).json({ success: true, data: { product } });
  };

  public createProduct = async (req: Request, res: Response): Promise<void> => {
    const product = await this.catalogService.createProduct(req.user!.id, req.body, req.ip);
    res.status(201).json({ success: true, data: { product } });
  };

  public updateProduct = async (req: Request, res: Response): Promise<void> => {
    const product = await this.catalogService.updateProduct(
      req.user!.id,
      String(req.params.id),
      req.body,
      req.ip,
    );
    res.status(200).json({ success: true, data: { product } });
  };

  public deleteProduct = async (req: Request, res: Response): Promise<void> => {
    await this.catalogService.deleteProduct(req.user!.id, String(req.params.id), req.ip);
    res.status(200).json({ success: true, data: { deleted: true } });
  };

  public listPublicCategories = async (_req: Request, res: Response): Promise<void> => {
    const categories = await this.catalogService.listPublicCategories();
    res.status(200).json({ success: true, data: { categories } });
  };

  public listPublicProducts = async (req: Request, res: Response): Promise<void> => {
    const result = await this.catalogService.listPublicProducts(
      req.validatedQuery as PublicProductQueryInput,
    );
    res.status(200).json({ success: true, data: result.items, meta: result.meta });
  };

  public getPublicProductBySlug = async (req: Request, res: Response): Promise<void> => {
    const product = await this.catalogService.getPublicProductBySlug(String(req.params.slug));
    res.status(200).json({ success: true, data: { product } });
  };
}

