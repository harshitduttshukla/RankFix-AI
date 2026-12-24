/*
 * Grants or removes platform-admin rights (billing management) for an existing account. There are no built-in admin
 * credentials; run this on the server against the right database.
 *
 *   npm run billing:make-admin -- someone@example.com
 *   npm run billing:make-admin -- someone@example.com --revoke
 */
import { prisma } from '../config/database.js';

async function main() {
  const email = process.argv[2]?.toLowerCase();
  const revoke = process.argv.includes('--revoke');
  if (!email || !email.includes('@')) throw new Error('Usage: npm run billing:make-admin -- <email> [--revoke]');
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error(`No account with email ${email}`);
  await prisma.user.update({ where: { id: user.id }, data: { isPlatformAdmin: !revoke } });
  await prisma.billingAuditLog.create({ data: { action: revoke ? 'admin.revoked' : 'admin.granted', entityType: 'User', entityId: user.id } });
  console.log(`${email}: platform admin ${revoke ? 'removed' : 'granted'}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
