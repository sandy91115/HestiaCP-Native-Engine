import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const existingServer = await prisma.server.findUnique({
    where: { slug: 'local-primary' },
  });

  if (!existingServer) {
    await prisma.server.create({
      data: {
        slug: 'local-primary',
        name: 'Primary HestiaCP VPS',
        hostname: 'localhost',
        connectorType: 'local-unix',
        status: 'ONLINE',
      },
    });
    console.log('[seed] Created default server "local-primary"');
  } else {
    console.log('[seed] Default server already exists');
  }
}

main()
  .catch((err) => {
    console.error('[seed] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
