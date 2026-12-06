import 'dotenv/config';
import { PrismaClient, UserRole } from '@prisma/client';
import { hashPassword } from '../src/utils/password';

const prisma = new PrismaClient();

const INITIAL_CATEGORIES = [
  {
    slug: 'kitchen-essentials',
    nameEn: 'Kitchen Essentials',
    nameTa: 'சமையலறைப் பொருட்கள்',
    descriptionEn: 'Rice, pulses, cooking oils, spices, flours, and daily cooking staples.',
    descriptionTa: 'அரிசி, பருப்பு, சமையல் எண்ணெய், மசாலா மற்றும் அன்றாட சமையல் பொருட்கள்.',
    sortOrder: 1,
  },
  {
    slug: 'cleaning-hygiene',
    nameEn: 'Cleaning & Hygiene',
    nameTa: 'சுத்தப்படுத்தும் பொருட்கள்',
    descriptionEn: 'Detergents, dishwash liquids, floor cleaners, and personal hygiene.',
    descriptionTa: 'சலவை தூள், பாத்திரம் கழுவும் திரவம், தரை சுத்திகரிப்பான் மற்றும் சுகாதாரப் பொருட்கள்.',
    sortOrder: 2,
  },
  {
    slug: 'snacks-savouries',
    nameEn: 'Snacks & Savouries',
    nameTa: 'நொறுக்குத் தீனிகள்',
    descriptionEn: 'Traditional savouries, chips, mixtures, nuts, and evening snacks.',
    descriptionTa: 'முறுக்கு, சிப்ஸ், மிக்சர், பருப்பு வகைகள் மற்றும் மாலை சிற்றுண்டிகள்.',
    sortOrder: 3,
  },
  {
    slug: 'biscuits-bakery',
    nameEn: 'Biscuits & Bakery',
    nameTa: 'பிஸ்கட் & பேக்கரி',
    descriptionEn: 'Cream biscuits, tea-time rusks, cookies, and fresh breads.',
    descriptionTa: 'கிரீம் பிஸ்கட், ரஸ்க், குக்கீஸ் மற்றும் புதிய ரொட்டி வகைகள்.',
    sortOrder: 4,
  },
  {
    slug: 'milk-dairy',
    nameEn: 'Milk & Dairy',
    nameTa: 'பால் & பால் பொருட்கள்',
    descriptionEn: 'Fresh milk, curd, paneer, butter, ghee, and dairy beverages.',
    descriptionTa: 'பால், தயிர், பன்னீர், வெண்ணெய், நெய் மற்றும் பால் பானங்கள்.',
    sortOrder: 5,
  },
  {
    slug: 'household-items',
    nameEn: 'Household Items',
    nameTa: 'வீட்டு உபயோகப் பொருட்கள்',
    descriptionEn: 'Everyday home supplies, storage bags, batteries, and utility goods.',
    descriptionTa: 'தினசரி வீட்டுத் தேவைகள், சேமிப்பு பைகள் மற்றும் பயன்பாட்டு பொருட்கள்.',
    sortOrder: 6,
  },
];

const INITIAL_EXPENSE_CATEGORIES = [
  'Inventory & Supplier Purchase',
  'Store Rent',
  'Electricity & Utilities',
  'Staff Salaries',
  'Packaging & Delivery',
  'Maintenance & Repairs',
];

async function main() {
  await prisma.storeSetting.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      storeNameEn: 'Grand Market',
      storeNameTa: 'கிராண்ட் மார்க்கெட்',
      currencyCode: 'INR',
      currencySymbol: '₹',
      deliveryEnabled: true,
      storePickupEnabled: true,
      defaultDeliveryFee: '30.00',
      freeDeliveryThreshold: '500.00',
      nearExpiryAlertDays: 15,
      receiptHeader: 'Thank you for shopping at Grand Market!',
      receiptFooter: 'Visit again! Prices inclusive/exclusive of GST as billed.',
      isStoreOpen: true,
    },
  });

  for (const cat of INITIAL_CATEGORIES) {
    await prisma.category.upsert({
      where: { slug: cat.slug },
      update: {
        nameEn: cat.nameEn,
        nameTa: cat.nameTa,
        descriptionEn: cat.descriptionEn,
        descriptionTa: cat.descriptionTa,
        sortOrder: cat.sortOrder,
      },
      create: cat,
    });
  }

  for (const name of INITIAL_EXPENSE_CATEGORIES) {
    await prisma.expenseCategory.upsert({
      where: { name },
      update: {},
      create: { name },
    });
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD?.trim();
  if (
    adminEmail &&
    adminPassword &&
    adminPassword.length >= 8 &&
    !adminPassword.startsWith('CHANGE_ME')
  ) {
    const existingAdmin = await prisma.user.findUnique({
      where: { email: adminEmail },
      select: { id: true },
    });

    if (!existingAdmin) {
      const passwordHash = await hashPassword(adminPassword);
      await prisma.user.create({
        data: {
          email: adminEmail,
          fullName: 'Grand Market Administrator',
          passwordHash,
          role: UserRole.ADMIN,
          isActive: true,
          emailVerifiedAt: new Date(),
          employeeProfile: {
            create: {
              employeeCode: 'ADMIN-001',
              designation: 'Store Administrator',
            },
          },
        },
      });
      console.log(`Seeded initial ADMIN account: ${adminEmail}`);
    } else {
      console.log(`Initial ADMIN account already present: ${adminEmail}`);
    }
  } else {
    console.log('Skipped initial ADMIN seed (SEED_ADMIN_PASSWORD not configured).');
  }

  console.log('Seeded StoreSetting, 6 bilingual Categories, and 6 ExpenseCategories.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
