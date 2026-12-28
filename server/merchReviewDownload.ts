import type { Application, Request } from 'express';
import { ObjectStorageService, objectStorageClient } from './replit_integrations/object_storage/objectStorage';

// The generic object download route explicitly reserves server-snapshots.
const allowed = /^(?:merch-verifiche-\d{4}-\d{2}-\d{2}\.(?:xlsx|csv)|merch-omaggi-\d{4}-\d{2}-\d{2}\.csv)$/;
export function privateReviewFile(filename: string) {
  if (!allowed.test(filename)) throw new Error('Invalid report name');
  const service = new ObjectStorageService();
  const dir = service.getPrivateObjectDir().replace(/\/+$/, '');
  const [bucket, ...prefix] = dir.split('/').filter(Boolean);
  if (
    !dir.startsWith('/') ||
    !prefix.length ||
    service.getPublicObjectSearchPaths().some((path) => `${dir}/`.startsWith(`${path.replace(/\/+$/, '')}/`))
  )
    throw new Error('Private storage required');
  return objectStorageClient
    .bucket(bucket)
    .file(`${prefix.join('/')}/server-snapshots/dev-merch-review/${filename}`);
}

interface Access {
  owner: string;
  authenticate: (req: Request) => { email?: string; role?: string; userId?: number } | null;
  lookup: (
    email: string,
  ) => Promise<
    { id: number; status: string; is_external?: boolean; expires_at?: string | Date | null } | null | undefined
  >;
}
export function registerMerchReviewDownload(app: Application, access: Access) {
  if (process.env.NODE_ENV === 'production' || process.env.REPLIT_DEPLOYMENT === '1') return;
  app.get('/api/dev/merch-review/:filename', async (req, res) => {
    res.set({ 'Cache-Control': 'private, no-store', Vary: 'Cookie', 'X-Content-Type-Options': 'nosniff' });
    const session = access.authenticate(req);
    if (!session) return void res.sendStatus(401);
    if (session.role !== 'admin' || session.email?.toLowerCase() !== access.owner.toLowerCase())
      return void res.sendStatus(403);
    const filename = req.params.filename;
    if (!allowed.test(filename)) return void res.sendStatus(404);
    try {
      const user = await access.lookup(access.owner);
      if (
        !user ||
        user.status !== 'active' ||
        user.is_external ||
        (session.userId != null && user.id !== session.userId) ||
        (user.expires_at && !(new Date(user.expires_at).getTime() > Date.now()))
      )
        return void res.sendStatus(403);
      const [body] = await privateReviewFile(filename).download();
      res.attachment(filename).send(body);
    } catch (error) {
      res.sendStatus((error as { code?: number }).code === 404 ? 404 : 503);
    }
  });
}
