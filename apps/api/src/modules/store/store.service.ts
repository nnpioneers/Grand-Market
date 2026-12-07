import { toMoneyString, type StorePublicConfigDto } from '@grand-market/shared';
import { prisma } from '../../config/prisma';

export class StoreService {
  /**
   * Returns public storefront operational settings from StoreSetting (id = 1),
   * excluding internal admin fields such as nearExpiryAlertDays or updatedByUserId.
   */
  public async getPublicConfig(): Promise<StorePublicConfigDto> {
    const setting = await prisma.storeSetting.findUnique({
      where: { id: 1 },
      select: {
        storeNameEn: true,
        storeNameTa: true,
        address: true,
        phone: true,
        currencyCode: true,
        currencySymbol: true,
        deliveryEnabled: true,
        storePickupEnabled: true,
        defaultDeliveryFee: true,
        freeDeliveryThreshold: true,
        isStoreOpen: true,
      },
    });

    if (!setting) {
      return {
        storeNameEn: 'Grand Market',
        storeNameTa: 'கிராண்ட் மார்க்கெட்',
        address: '',
        phone: '',
        currencyCode: 'INR',
        currencySymbol: '₹',
        deliveryEnabled: true,
        storePickupEnabled: true,
        defaultDeliveryFee: '30.00',
        freeDeliveryThreshold: '500.00',
        isStoreOpen: true,
      };
    }

    return {
      storeNameEn: setting.storeNameEn,
      storeNameTa: setting.storeNameTa,
      address: setting.address,
      phone: setting.phone,
      currencyCode: setting.currencyCode,
      currencySymbol: setting.currencySymbol,
      deliveryEnabled: setting.deliveryEnabled,
      storePickupEnabled: setting.storePickupEnabled,
      defaultDeliveryFee: toMoneyString(setting.defaultDeliveryFee.toString()),
      freeDeliveryThreshold: toMoneyString(setting.freeDeliveryThreshold.toString()),
      isStoreOpen: setting.isStoreOpen,
    };
  }
}
