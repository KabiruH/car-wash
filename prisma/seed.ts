import "dotenv/config";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import bcrypt from "bcryptjs";

const adapter = new PrismaMariaDb({
  host: process.env.DB_HOST ?? "127.0.0.1",
  port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  connectionLimit: 5,
});
const prisma = new PrismaClient({ adapter });

async function main() {
  // ── First admin ──────────────────────────────────────────
  const adminPhone = process.env.SEED_ADMIN_PHONE ?? "254700000000";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;

  if (!adminPassword) {
    throw new Error(
      "Set SEED_ADMIN_PASSWORD in .env before seeding — no default passwords in this system."
    );
  }

  const admin = await prisma.user.upsert({
    where: { phone: adminPhone },
    update: {},
    create: {
      name: process.env.SEED_ADMIN_NAME ?? "Owner",
      phone: adminPhone,
      passwordHash: await bcrypt.hash(adminPassword, 12),
      role: "ADMIN",
    },
  });
  console.log(`Admin ready: ${admin.name} (${admin.phone})`);

  // ── Settings ─────────────────────────────────────────────
  const settings: Record<string, string> = {
    open_job_window_hours: "6",
    business_name: "Clean Republiq Auto Wash",
    business_phone: "",
    business_location: "Nairobi",
    receipt_prefix: "RCP",
    job_prefix: "CR",
  };

  for (const [key, value] of Object.entries(settings)) {
    await prisma.setting.upsert({
      where: { key },
      update: {},
      create: { key, value },
    });
  }
  console.log(`Settings ready: ${Object.keys(settings).length} keys`);

  // ── Services ─────────────────────────────────────────────
  // Placeholder pricing — replace with the client's real rate card
  const services = [
    { name: "Basic wash", description: "Exterior wash, rinse, dry", price: 500, sortOrder: 1 },
    { name: "Full wash", description: "Exterior, interior wipe-down, tyres", price: 800, sortOrder: 2 },
    { name: "Interior cleaning", description: "Vacuum, seats, dashboard, mats", price: 700, sortOrder: 3 },
    { name: "Vacuuming", description: "Interior vacuum only", price: 300, sortOrder: 4 },
    { name: "Engine wash", description: "Degrease, rinse, dry", price: 1000, sortOrder: 5 },
    { name: "Waxing", description: "Hand wax and buff", price: 1500, sortOrder: 6 },
    { name: "SUV / 4x4 wash", description: "Exterior wash for larger bodies", price: 1200, vehicleCategory: "SUV" as const, sortOrder: 7 },
    { name: "Full detailing", description: "Cut, polish, wax, interior deep clean", price: 3500, sortOrder: 8 },
  ];

  for (const service of services) {
    const existing = await prisma.service.findFirst({
      where: { name: service.name },
    });
    if (!existing) {
      await prisma.service.create({ data: service });
    }
  }
  console.log(`Services ready: ${services.length}`);
}

main()
  .then(() => console.log("Seed complete."))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });